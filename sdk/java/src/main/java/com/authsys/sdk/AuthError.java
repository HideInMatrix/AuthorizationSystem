package com.authsys.sdk;

import java.util.Set;

/** Public errors never contain request bodies, token endpoint descriptions or transport exceptions. */
public final class AuthError extends RuntimeException {
    public enum Kind { CONFIGURATION, VALIDATION, NETWORK, TIMEOUT, OAUTH, HTTP, PROTOCOL, BUSINESS }

    private static final Set<String> REASONS = Set.of("registration_required", "account_binding_required",
        "identity_conflict", "binding_credentials_invalid", "login_identifier_required",
        "registration_fields_changed", "identity_not_bound");
    private static final Set<String> ERRORS = Set.of("invalid_client", "unauthorized_client", "invalid_grant",
        "access_denied", "invalid_request", "unsupported_grant_type", "invalid_token");

    private final Kind kind;
    private final Integer code;
    private final Integer httpStatus;
    private final String reason;

    AuthError(Kind kind, String message, Integer code, Integer httpStatus, String reason) {
        super(message);
        this.kind = kind;
        this.code = code;
        this.httpStatus = httpStatus;
        this.reason = reason;
    }

    AuthError(Kind kind, String message) { this(kind, message, null, null, null); }

    public Kind kind() { return kind; }
    public Integer code() { return code; }
    public Integer httpStatus() { return httpStatus; }
    public String reason() { return reason; }

    static AuthError oauth(Integer status, String error, String description) {
        String reason = description != null && REASONS.contains(description) ? description
            : error != null && ERRORS.contains(error) ? error : null;
        Integer code = switch (String.valueOf(reason)) {
            case "access_denied" -> 403;
            case "invalid_client", "invalid_token" -> 401;
            default -> status;
        };
        return new AuthError(Kind.OAUTH, "Authentication failed", code, status, reason);
    }

    static AuthError protocol(Integer status) {
        return new AuthError(Kind.PROTOCOL, "Invalid authorization center response", null, status, null);
    }

    static AuthError validation(String message) { return new AuthError(Kind.VALIDATION, message); }
}
