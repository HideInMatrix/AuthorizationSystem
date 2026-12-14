package com.authsys.sdk;

import java.net.URI;
import java.util.Set;
import static com.authsys.sdk.AuthError.*;

final class Checks {
    private Checks() {}

    static boolean isId(String value) {
        return value != null && value.matches("[1-9][0-9]{0,18}")
            && (value.length() < 19 || value.compareTo("9223372036854775807") <= 0);
    }

    static String id(String value) {
        if (!isId(value)) throw validation("ID must be a positive BIGINT decimal string");
        return value;
    }

    static String required(String value) {
        if (value == null || value.isBlank()) throw validation("Required value is missing");
        return value;
    }

    static URI url(String value, boolean allowLocal, boolean origin) {
        URI uri;
        try {
            uri = URI.create(value);
            boolean secure = "https".equalsIgnoreCase(uri.getScheme());
            boolean loopback = allowLocal && "http".equalsIgnoreCase(uri.getScheme())
                && Set.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost());
            if (uri.getHost() != null && (secure || loopback) && uri.getRawUserInfo() == null
                    && uri.getRawFragment() == null && uri.getPort() <= 65535 && uri.getPort() != 0
                    && !uri.getRawAuthority().endsWith(":")
                    && (!origin || (uri.getRawQuery() == null && Set.of("", "/").contains(uri.getRawPath())))) {
                return uri;
            }
        } catch (IllegalArgumentException | NullPointerException ignored) {
            // A rejected URL may contain credentials.
        }
        if (origin) throw new AuthError(Kind.CONFIGURATION, "Expected an HTTPS origin (HTTP loopback is opt-in)");
        throw validation("Invalid callback URL");
    }
}
