package com.authsys.sdk;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class IdentityContextTest {
    private static Map<String,String> role(String org, String code) {
        return Map.of("organizationId", org, "organizationName", "School", "name", code, "code", code);
    }
    private static Map<String,List<String>> headers(String org, String code) {
        return Map.of("x-organization-id", List.of(org), "X-Identity-Code", List.of(code));
    }
    private final Map<String,Object> profile = Map.of("sub", "1", "identities",
        List.of(role("2","teacher"), role("2","parent"), role("3","parent")));

    @Test void specificAndAggregate() {
        var teacher = IdentityContext.resolve(profile, "POST", headers("2","teacher"), false);
        assertEquals("1", teacher.sub());
        assertEquals(1, teacher.identities().size());
        assertEquals("teacher", teacher.identities().get(0).code());
        var all = IdentityContext.resolve(profile, "GET", headers("2","all"), true);
        assertEquals(2, all.identities().size());
        assertEquals(IdentityContext.identitiesForOrganization(profile,"2"), all.identities());
        assertEquals("parent", IdentityContext.resolve(Map.of("sub","1","identities",List.of(role("3","parent"))),
            "GET", Map.of(), false).identityCode());
    }

    @Test void rejectAmbiguousUntrustedOrUnavailableSelections() {
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", Map.of(), false));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", headers("3","teacher"), false));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", headers("3","all"), false));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "POST", headers("3","all"), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", headers("4","all"), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", headers("02","parent"), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", Map.of(
            "X-Organization-Id", List.of("2"), "X-Identity-Code", List.of("parent","teacher")), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(profile, "GET", Map.of("X-Organization-Id",List.of("2")), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(Map.of("sub","1"), "GET", headers("2","parent"), true));
        assertThrows(AuthError.class, () -> IdentityContext.resolve(Map.of("sub","1","identities",List.of(role("2","all"))),
            "GET", headers("2","all"), true));
    }
}
