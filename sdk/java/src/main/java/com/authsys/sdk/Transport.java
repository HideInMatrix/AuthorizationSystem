package com.authsys.sdk;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.cfg.CoercionAction;
import com.fasterxml.jackson.databind.cfg.CoercionInputShape;
import com.fasterxml.jackson.databind.json.JsonMapper;
import okhttp3.*;
import okio.BufferedSink;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.URLEncoder;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static com.authsys.sdk.AuthError.*;
import static java.nio.charset.StandardCharsets.UTF_8;

final class Transport {
    static final ObjectMapper JSON = JsonMapper.builder()
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
        .withCoercionConfig(String.class, config -> config
            .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))
        .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES, DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS,
                DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY)
        .build();

    private final OkHttpClient http;
    private final String basic;
    final String origin;
    final String clientId;
    final boolean allowLocal;

    Transport(String baseUrl, String clientId, String secret, int timeoutMs, boolean allowLocal) {
        var uri = Checks.url(baseUrl, allowLocal, true);
        origin = uri.getScheme().toLowerCase(Locale.ROOT) + "://" + uri.getRawAuthority();
        this.clientId = Checks.id(clientId);
        this.allowLocal = allowLocal;
        if (secret == null || secret.isBlank()) throw new AuthError(Kind.CONFIGURATION, "Client secret is required");
        if (timeoutMs < 1 || timeoutMs > 120000) throw new AuthError(Kind.CONFIGURATION, "Invalid timeoutMs");
        basic = Credentials.basic(encode(clientId), encode(secret), UTF_8);
        http = new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .callTimeout(timeoutMs, TimeUnit.MILLISECONDS).connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .readTimeout(timeoutMs, TimeUnit.MILLISECONDS).writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .build();
    }

    private static String encode(String value) { return URLEncoder.encode(value, UTF_8); }

    static String form(Map<String, String> fields) {
        var pairs = new StringJoiner("&");
        fields.forEach((k, v) -> pairs.add(encode(k) + "=" + encode(v)));
        return pairs.toString();
    }

    static String json(Object value) {
        try { return JSON.writeValueAsString(value); }
        catch (JsonProcessingException e) { throw validation("Cannot serialize request"); }
    }

    // Even a bodyless PUT/DELETE is one-shot. In particular, do not replay a write on a 503 Retry-After.
    private static RequestBody body(String type, String text) {
        byte[] bytes = text.getBytes(UTF_8);
        return new RequestBody() {
            @Override public boolean isOneShot() { return true; }
            @Override public MediaType contentType() { return MediaType.get(type); }
            @Override public long contentLength() { return bytes.length; }
            @Override public void writeTo(BufferedSink sink) throws IOException { sink.write(bytes); }
        };
    }

    private record Reply(int status, JsonNode data) {
        boolean success() { return status >= 200 && status < 300; }
        JsonNode oauth() {
            if (!success() || data.has("error"))
                throw AuthError.oauth(status, data.path("error").textValue(), data.path("error_description").textValue());
            if (!data.isObject()) throw protocol(status);
            return data;
        }
    }

    private Reply send(String path, String method, String auth, RequestBody body) {
        var builder = new Request.Builder().url(origin + path).method(method, body)
            .header("Accept", "application/json").header("Cache-Control", "no-store");
        if (auth != null) builder.header("Authorization", auth);
        try (Response response = http.newCall(builder.build()).execute()) {
            int status = response.code();
            if (status >= 300 && status < 400) throw new AuthError(Kind.NETWORK, "Unexpected redirect");
            byte[] contents = response.body().bytes();
            if (contents.length == 0 && path.equals("/oidc/token/revocation"))
                return new Reply(status, JSON.createObjectNode());
            try {
                return new Reply(status, JSON.readTree(contents));
            } catch (JsonProcessingException e) {
                if (response.isSuccessful()) throw protocol(status);
                throw new AuthError(Kind.HTTP, "Authorization center HTTP error", status, status, null);
            }
        } catch (InterruptedIOException e) {
            throw new AuthError(Kind.TIMEOUT, "Authorization center request timed out");
        } catch (IOException e) {
            throw new AuthError(Kind.NETWORK, "Authorization center connection failed");
        }
    }

    JsonNode get(String path, String token) {
        return send(path, "GET", token == null ? null : bearer(token), null).oauth();
    }

    JsonNode post(String path, Map<String, String> fields) {
        return send(path, "POST", basic, body("application/x-www-form-urlencoded", form(fields))).oauth();
    }

    private static String bearer(String value) {
        if (value == null || !value.matches("[!-~]+")) throw protocol(null);
        return "Bearer " + value;
    }

    record Access(String token, double seconds) {
        static Access parse(JsonNode data) {
            String value = data.path("access_token").textValue();
            bearer(value);
            JsonNode ttl = data.path("expires_in");
            if (!"Bearer".equalsIgnoreCase(data.path("token_type").textValue()) || !ttl.isNumber()
                    || !Double.isFinite(ttl.doubleValue()) || ttl.doubleValue() <= 0) throw protocol(200);
            return new Access(value, ttl.doubleValue());
        }
    }

    <T> T business(String method, String path, String json, String token, TypeReference<T> type) {
        RequestBody payload = method.equals("GET") ? null : body("application/json", json == null ? "" : json);
        Reply reply = send(path, method, bearer(token), payload);
        int status = reply.status();
        JsonNode vo = reply.data();
        if (vo.path("code").isInt() && vo.path("msg").isTextual() && vo.has("data")) {
            int code = vo.get("code").intValue();
            JsonNode data = vo.get("data");
            if (code == 0 && reply.success() && !data.isNull()) {
                try { return JSON.convertValue(data, type); }
                catch (IllegalArgumentException e) { throw protocol(status); }
            }
            if (code >= 400 && code <= 599 && data.isNull())
                throw new AuthError(Kind.BUSINESS, vo.get("msg").textValue(), code, status, null);
        }
        if (!reply.success()) throw new AuthError(Kind.HTTP, "Authorization center HTTP error", status, status, null);
        throw protocol(status);
    }
}
