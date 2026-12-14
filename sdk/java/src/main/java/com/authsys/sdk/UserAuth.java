package com.authsys.sdk;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jwt.SignedJWT;
import com.nimbusds.oauth2.sdk.id.ClientID;
import com.nimbusds.oauth2.sdk.id.Issuer;
import com.nimbusds.oauth2.sdk.pkce.*;
import com.nimbusds.oauth2.sdk.token.BearerAccessToken;
import com.nimbusds.openid.connect.sdk.Nonce;
import com.nimbusds.openid.connect.sdk.validators.AccessTokenValidator;
import com.nimbusds.openid.connect.sdk.validators.IDTokenValidator;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import static com.authsys.sdk.AuthError.*;
import static com.authsys.sdk.Checks.required;

/** Keep challenges and access tokens on the server. The application owns one-time challenge storage. */
public final class UserAuth {
    public enum Channel { DEFAULT, WECOM_WORKBENCH, WECOM_BIND }

    public record LoginChallenge(String authorizationUrl, String redirectUri, String state,
                                 String nonce, String verifier, long expiresAt) {
        @Override public String toString() { return "LoginChallenge[redacted]"; }
    }

    public record WorkbenchChallenge(String authorizationUrl, String state, String nonce, long expiresAt) {
        @Override public String toString() { return "WorkbenchChallenge[redacted]"; }
    }

    public record UserSession(String sub, String accessToken, long expiresAt, Map<String, Object> profile) {
        @Override public String toString() { return "UserSession[redacted]"; }
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private final Transport transport;
    private final AuthClient.Wecom wecom;
    private final String issuer;
    private boolean discovered;
    private boolean requireIssuer;

    UserAuth(Transport transport, AuthClient.Wecom wecom) {
        this.transport = transport;
        this.wecom = wecom;
        issuer = transport.origin + "/oidc";
    }

    private static String random() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private synchronized void discover() {
        if (discovered) return;
        var metadata = transport.get("/oidc/.well-known/openid-configuration", null);
        Map.of("issuer", "", "token_endpoint", "/token", "authorization_endpoint", "/auth",
               "userinfo_endpoint", "/me", "jwks_uri", "/jwks", "revocation_endpoint", "/token/revocation")
            .forEach((name, suffix) -> {
                if (!(issuer + suffix).equals(metadata.path(name).textValue())) throw protocol(200);
            });
        requireIssuer = metadata.path("authorization_response_iss_parameter_supported").asBoolean(false);
        discovered = true;
    }

    public LoginChallenge begin(String redirectUri) { return begin(redirectUri, Channel.DEFAULT); }

    public LoginChallenge begin(String redirectUri, Channel channel) {
        URI callback = Checks.url(redirectUri, transport.allowLocal, false);
        if (channel == null || !Collections.disjoint(query(callback).keySet(), Set.of("code", "state", "iss", "error")))
            throw validation("Invalid login channel or redirect URI");
        discover();
        var verifier = new CodeVerifier();
        String state = random(), nonce = random();
        var fields = new LinkedHashMap<String, String>();
        fields.put("client_id", transport.clientId);
        fields.put("redirect_uri", redirectUri);
        fields.put("response_type", "code");
        fields.put("scope", "openid profile");
        fields.put("state", state);
        fields.put("nonce", nonce);
        fields.put("code_challenge_method", "S256");
        fields.put("code_challenge", CodeChallenge.compute(CodeChallengeMethod.S256, verifier).getValue());
        if (channel != Channel.DEFAULT) fields.put("prompt", "login");
        if (channel == Channel.WECOM_WORKBENCH) fields.put("authsys_workbench", "1");
        if (channel == Channel.WECOM_BIND) fields.put("authsys_bind", "wecom");
        return new LoginChallenge(issuer + "/auth?" + Transport.form(fields), redirectUri, state, nonce,
            verifier.getValue(), System.currentTimeMillis() + 600_000);
    }

    private static Map<String, String> query(URI uri) {
        var fields = new HashMap<String, String>();
        if (uri.getRawQuery() == null) return fields;
        for (String pair : uri.getRawQuery().split("&")) {
            String[] parts = pair.split("=", 2);
            String name = URLDecoder.decode(parts[0], StandardCharsets.UTF_8);
            String value = parts.length == 1 ? "" : URLDecoder.decode(parts[1], StandardCharsets.UTF_8);
            if (fields.put(name, value) != null) throw validation("Duplicate callback parameter");
        }
        return fields;
    }

    public UserSession complete(String currentUrl, LoginChallenge challenge) {
        if (challenge == null || challenge.expiresAt() <= System.currentTimeMillis()) throw validation("Expired login challenge");
        URI current = Checks.url(currentUrl, transport.allowLocal, false);
        URI expected = Checks.url(challenge.redirectUri(), transport.allowLocal, false);
        var params = query(current);
        if (!current.getScheme().equalsIgnoreCase(expected.getScheme())
                || !current.getRawAuthority().equalsIgnoreCase(expected.getRawAuthority())
                || !current.getRawPath().equals(expected.getRawPath())
                || !params.entrySet().containsAll(query(expected).entrySet())
                || !required(challenge.state()).equals(params.get("state"))
                || params.containsKey("id_token") || params.containsKey("access_token"))
            throw validation("Invalid login callback");
        discover();
        if ((requireIssuer || params.containsKey("iss")) && !issuer.equals(params.get("iss")))
            throw validation("Unexpected authorization response issuer");
        if (params.containsKey("error")) throw oauth(null, params.get("error"), params.get("error_description"));
        return exchange("authorization_code", Map.of("code", required(params.get("code")),
            "redirect_uri", challenge.redirectUri(), "code_verifier", required(challenge.verifier())), challenge.nonce());
    }

    public UserSession mini(MiniLoginInput input) {
        if (input == null) throw validation("Mini login input required");
        return exchange("urn:authsys:grant-type:wechat-mini-code", input.params(), random());
    }

    public WorkbenchChallenge beginWorkbench(String redirectUri) {
        String nonce = random();
        var response = wecom.startWorkbench(redirectUri, nonce);
        if (response.expiresIn() <= 0 || response.state().isBlank()) throw protocol(200);
        return new WorkbenchChallenge(response.authorizationUrl(), response.state(), nonce,
            System.currentTimeMillis() + response.expiresIn() * 1000L);
    }

    public UserSession completeWorkbench(String code, String state, WorkbenchChallenge challenge) {
        if (challenge == null || challenge.expiresAt() <= System.currentTimeMillis()
                || !required(state).equals(challenge.state())) throw validation("Invalid workbench challenge");
        return exchange("urn:authsys:grant-type:wecom-workbench-code",
            Map.of("wecom_code", required(code), "wecom_state", state), challenge.nonce());
    }

    private UserSession exchange(String grant, Map<String, String> params, String nonce) {
        var form = new LinkedHashMap<>(params);
        form.put("grant_type", grant);
        required(nonce);
        if (!grant.equals("authorization_code")) form.put("nonce", nonce);
        discover();
        JsonNode tokens = transport.post("/oidc/token", form);
        var access = Transport.Access.parse(tokens);
        long expiresAt = System.currentTimeMillis() + (long) (Math.min(600, access.seconds()) * 1000);
        String subject = verify(tokens.path("id_token").textValue(), nonce, access.token());
        if (form.containsKey("expected_sub") && !subject.equals(form.get("expected_sub"))) throw protocol(200);
        return new UserSession(subject, access.token(), expiresAt, userInfo(subject, access.token()));
    }

    private String verify(String idToken, String nonce, String accessToken) {
        if (idToken == null) throw protocol(200);
        var jwks = transport.get("/oidc/jwks", null);
        try {
            var jwt = SignedJWT.parse(idToken);
            var validator = new IDTokenValidator(new Issuer(issuer), new ClientID(transport.clientId),
                JWSAlgorithm.RS256, JWKSet.parse(jwks.toString()));
            validator.setMaxClockSkew(0);
            var claims = validator.validate(jwt, new Nonce(nonce));
            if (claims.getAccessTokenHash() != null)
                AccessTokenValidator.validate(new BearerAccessToken(accessToken), JWSAlgorithm.RS256, claims.getAccessTokenHash());
            String sub = claims.getSubject().getValue();
            if (!Checks.isId(sub) || !new Nonce(nonce).equals(claims.getNonce())) throw protocol(200);
            return sub;
        } catch (Exception e) {
            throw new AuthError(Kind.OAUTH, "Invalid ID token");
        }
    }

    private Map<String, Object> userInfo(String sub, String token) {
        var data = transport.get("/oidc/me", token);
        if (!Checks.isId(sub) || !sub.equals(data.path("sub").textValue())) throw protocol(200);
        return Collections.unmodifiableMap(Transport.JSON.convertValue(data, new TypeReference<Map<String, Object>>() {}));
    }

    public Map<String, Object> profile(UserSession user) {
        if (user == null || user.expiresAt() <= System.currentTimeMillis())
            throw new AuthError(Kind.VALIDATION, "User session expired", 401, null, null);
        discover();
        return userInfo(user.sub(), required(user.accessToken()));
    }

    public void revoke(UserSession user) {
        if (user == null) throw validation("User session required");
        discover();
        transport.post("/oidc/token/revocation", Map.of("token", required(user.accessToken()), "token_type_hint", "access_token"));
    }
}
