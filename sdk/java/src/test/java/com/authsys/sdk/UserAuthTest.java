package com.authsys.sdk;

import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

class UserAuthTest {
    private static final String CALLBACK = "https://business.example.test/cb?app=java";
    private static RSAKey key, other;
    private HttpServer server;
    private String issuer;
    private UserAuth user;
    private volatile String mode = "";
    private volatile String nonce;
    private volatile Map<String,String> form;
    private volatile int infoCalls;

    @BeforeAll static void keys() throws JOSEException {
        key = new RSAKeyGenerator(2048).keyID("test").generate();
        other = new RSAKeyGenerator(2048).keyID("test").generate();
    }

    @BeforeEach void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/oidc/", this::handle);
        server.start();
        String origin = "http://127.0.0.1:" + server.getAddress().getPort();
        issuer = origin + "/oidc";
        user = new AuthClient(origin,"123","test-secret",5000,true).user();
    }

    @AfterEach void stop() { server.stop(0); }

    private static Map<String,String> decode(String text) {
        var fields = new HashMap<String,String>();
        for (String pair : text.split("&")) {
            String[] parts = pair.split("=", 2);
            fields.put(parts[0], URLDecoder.decode(parts[1], UTF_8));
        }
        return fields;
    }

    private void handle(HttpExchange request) throws IOException {
        try (request) {
            String result;
            int status = 200;
            switch (request.getRequestURI().getPath()) {
                case "/oidc/.well-known/openid-configuration" -> result = Transport.json(Map.of(
                    "issuer",issuer, "authorization_endpoint",issuer+"/auth", "token_endpoint",issuer+"/token",
                    "revocation_endpoint",issuer+"/token/revocation", "userinfo_endpoint",issuer+"/me",
                    "authorization_response_iss_parameter_supported",true,
                    "jwks_uri",mode.equals("endpoint") ? "https://elsewhere.test/keys" : issuer+"/jwks"));
                case "/oidc/jwks" -> result = new JWKSet(key.toPublicJWK()).toString();
                case "/oidc/token" -> {
                    form = decode(new String(request.getRequestBody().readAllBytes(), UTF_8));
                    if (mode.equals("error")) {
                        status = 400;
                        result = Transport.json(Map.of("error","invalid_grant","error_description","private detail"));
                    } else {
                        var now = Instant.now();
                        var claims = new JWTClaimsSet.Builder().issuer(mode.equals("issuer") ? "invalid" : issuer)
                            .subject("456").audience(mode.equals("audience") ? "789" : "123")
                            .issueTime(Date.from(now.minusSeconds(120)))
                            .expirationTime(Date.from(now.plusSeconds(mode.equals("expiry") ? -10 : 300)))
                            .claim("nonce", mode.equals("nonce") ? "wrong" : form.getOrDefault("nonce",nonce));
                        if (mode.equals("hash")) claims.claim("at_hash","invalid");
                        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("test").build(), claims.build());
                        try { jwt.sign(new RSASSASigner(mode.equals("signature") ? other : key)); }
                        catch (JOSEException e) { throw new IOException(e); }
                        result = Transport.json(Map.of("access_token","private-token","token_type","Bearer",
                            "expires_in",3600, "id_token",jwt.serialize()));
                    }
                }
                case "/oidc/me" -> {
                    infoCalls++;
                    result = Transport.json(Map.of("sub",mode.equals("subject") ? "999" : "456"));
                }
                case "/oidc/token/revocation" -> {
                    form = decode(new String(request.getRequestBody().readAllBytes(),UTF_8));
                    result = "";
                }
                default -> throw new IOException("Unexpected request");
            }
            byte[] bytes = result.getBytes(UTF_8);
            request.sendResponseHeaders(status,bytes.length);
            request.getResponseBody().write(bytes);
        }
    }

    @Test void browserFlow() throws Exception {
        var challenge = user.begin(CALLBACK, UserAuth.Channel.WECOM_WORKBENCH);
        nonce = challenge.nonce();
        var query = decode(URI.create(challenge.authorizationUrl()).getRawQuery());
        assertEquals("1",query.get("authsys_workbench"));
        assertEquals("wecom",decode(URI.create(user.begin(CALLBACK,UserAuth.Channel.WECOM_BIND)
            .authorizationUrl()).getRawQuery()).get("authsys_bind"));
        var digest = MessageDigest.getInstance("SHA-256").digest(challenge.verifier().getBytes(UTF_8));
        assertEquals(Base64.getUrlEncoder().withoutPadding().encodeToString(digest),query.get("code_challenge"));
        String callback = CALLBACK + "&code=abc&state=" + challenge.state() + "&iss=" + URLEncoder.encode(issuer,UTF_8);
        for (String bad : List.of(callback+"&state=duplicate", callback.replace("java","other"),
            callback.replace("business.","other."),callback.replace("/cb?", "/wrong?"), callback+"&code=abc",
            callback.replace("iss=", "other="), callback.replace(challenge.state(),"invalid")))
            assertThrows(AuthError.class, () -> user.complete(bad,challenge));
        assertNull(form);
        var session = user.complete(callback,challenge);
        assertEquals("456",session.sub());
        assertEquals("authorization_code",form.get("grant_type"));
        assertEquals(challenge.verifier(),form.get("code_verifier"));
        assertEquals(CALLBACK,form.get("redirect_uri"));
        assertFalse(form.containsKey("nonce"));
        assertTrue(session.expiresAt() <= System.currentTimeMillis()+600_000);
        assertFalse(session.toString().contains("private-token"));
        assertFalse(challenge.toString().contains(challenge.verifier()));
        user.revoke(session);
        assertEquals("private-token",form.get("token"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"issuer","audience","nonce","signature","expiry","hash","subject"})
    void rejectsInvalidTokens(String failure) {
        mode = failure;
        var error = assertThrows(AuthError.class, () -> user.mini(MiniLoginInput.login("test")));
        assertEquals(failure.equals("subject") ? AuthError.Kind.PROTOCOL : AuthError.Kind.OAUTH, error.kind());
        assertEquals(failure.equals("subject") ? 1 : 0, infoCalls);
    }

    @Test void rejectsEndpointChangeAndRedactsErrors() {
        mode = "endpoint";
        assertThrows(AuthError.class, () -> user.mini(MiniLoginInput.login("x")));
        assertNull(form);
        mode = "error";
        var error = assertThrows(AuthError.class, () -> user.mini(MiniLoginInput.bind("x","name","secret")));
        assertEquals("invalid_grant",error.reason());
        assertFalse(error.toString().contains("private"));
        assertEquals("name",form.get("bind_username"));
        assertThrows(AuthError.class, () -> MiniLoginInput.bind("x","name","pwd").expectedSub("123"));
    }
}
