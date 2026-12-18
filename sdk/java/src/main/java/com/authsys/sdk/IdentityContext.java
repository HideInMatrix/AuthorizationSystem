package com.authsys.sdk;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;

/** Request-scoped selection from a verified UserInfo response. */
public record IdentityContext(String sub, String organizationId, String identityCode, List<NodeIdentity> identities) {
    public record NodeIdentity(String organizationId, String organizationName, String code, String name) {}

    public IdentityContext {
        identities = List.copyOf(identities);
    }

    static AuthError denied(int status) {
        String message = switch (status) {
            case 400 -> "Invalid identity selection";
            case 401 -> "User session required";
            default -> "Identity unavailable";
        };
        return new AuthError(AuthError.Kind.VALIDATION, message, status, null, null);
    }

    private static boolean validCode(String value) {
        return value != null && value.matches("[A-Za-z][A-Za-z0-9_]{0,63}");
    }

    private static List<NodeIdentity> active(Map<String, Object> profile) {
        if (profile == null || !(profile.get("sub") instanceof String sub) || !Checks.isId(sub)
            || !(profile.get("identities") instanceof List<?> items)) throw denied(403);
        var result = new ArrayList<NodeIdentity>();
        var seen = new HashSet<String>();
        for (Object item : items) {
            if (!(item instanceof Map<?, ?> row)
                || !(row.get("organizationId") instanceof String org) || !Checks.isId(org)
                || !(row.get("organizationName") instanceof String orgName)
                || !(row.get("name") instanceof String name)
                || !(row.get("code") instanceof String code) || !validCode(code) || code.equals("all")
                || (row.containsKey("enabled") && !Boolean.TRUE.equals(row.get("enabled")))
                || !seen.add(org + ":" + code)) throw denied(403);
            result.add(new NodeIdentity(org, orgName, code, name));
        }
        return result;
    }

    public static List<NodeIdentity> identitiesForOrganization(Map<String, Object> profile, String organizationId) {
        if (!Checks.isId(organizationId)) throw denied(400);
        return active(profile).stream().filter(i -> i.organizationId().equals(organizationId)).toList();
    }

    private static String header(Map<String, ? extends List<String>> headers, String key) {
        String value = null;
        for (var entry : headers.entrySet()) {
            if (!key.equalsIgnoreCase(entry.getKey())) continue;
            var values = entry.getValue();
            if (value != null || values == null || values.size() != 1 || values.get(0) == null) throw denied(400);
            value = values.get(0);
        }
        return value;
    }

    /** Pass the full header lists, preserving repeated values. Only explicit GET aggregation may select all. */
    public static IdentityContext resolve(Map<String, Object> profile, String method,
                                          Map<String, ? extends List<String>> headers, boolean allowAll) {
        var available = active(profile);
        if (available.isEmpty()) throw denied(403);
        String org = header(headers, "X-Organization-Id");
        String code = header(headers, "X-Identity-Code");
        if (org == null && code == null && available.size() == 1) {
            var only = available.get(0);
            return new IdentityContext((String) profile.get("sub"), only.organizationId(), only.code(), available);
        }
        if (!Checks.isId(org) || !validCode(code)) throw denied(400);
        if (code.equals("all") && !(allowAll && "GET".equals(method))) throw denied(403);
        var selected = available.stream().filter(i -> org.equals(i.organizationId())
            && (code.equals("all") || code.equals(i.code()))).toList();
        if (selected.isEmpty()) throw denied(403);
        return new IdentityContext((String) profile.get("sub"), org, code, selected);
    }
}
