package com.authsys.sdk;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import static com.authsys.sdk.AuthError.*;
import static com.authsys.sdk.Models.*;
import static com.authsys.sdk.Operations.*;

/** Reuse one instance per confidential application. All resource methods are synchronous. */
public final class AuthClient {
    private final Transport transport;
    private final Persons persons = new Persons();
    private final Organizations organizations = new Organizations();
    private final Identities identities = new Identities();
    private final Relations relations = new Relations();
    private final Wecom wecom = new Wecom();
    private final UserAuth user;

    public AuthClient(String baseUrl, String clientId, String clientSecret) {
        this(baseUrl, clientId, clientSecret, 15000, false);
    }

    public AuthClient(String baseUrl, String clientId, String clientSecret, int timeoutMs, boolean allowInsecureLocalhost) {
        transport = new Transport(baseUrl, clientId, clientSecret, timeoutMs, allowInsecureLocalhost);
        user = new UserAuth(transport, wecom);
    }

    public Persons persons() { return persons; }
    public Organizations organizations() { return organizations; }
    public Identities identities() { return identities; }
    public Relations relations() { return relations; }
    public Wecom wecom() { return wecom; }
    public UserAuth user() { return user; }

    private record Token(String value, long refreshAt) {}
    private final Object tokenLock = new Object();
    private Token cached;
    private CompletableFuture<Token> pending;

    private Token token() {
        CompletableFuture<Token> flight;
        boolean owner;
        synchronized (tokenLock) {
            if (cached != null && cached.refreshAt() - System.nanoTime() > 0) return cached;
            owner = pending == null;
            if (owner) pending = new CompletableFuture<>();
            flight = pending;
        }
        if (owner) {
            try {
                long start = System.nanoTime();
                var access = Transport.Access.parse(transport.post("/oidc/token", Map.of("grant_type", "client_credentials")));
                double ttl = access.seconds() * 1e9;
                long refresh = start + (long) (ttl - Math.min(30e9, ttl / 10));
                if (refresh - System.nanoTime() <= 0) throw protocol(200);
                var token = new Token(access.token(), refresh);
                synchronized (tokenLock) {
                    cached = token;
                    pending = null;
                }
                flight.complete(token);
            } catch (RuntimeException e) {
                synchronized (tokenLock) { pending = null; }
                flight.completeExceptionally(e);
            }
        }
        try { return flight.get(); }
        catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AuthError(Kind.NETWORK, "Token request interrupted");
        } catch (ExecutionException e) {
            if (e.getCause() instanceof AuthError error) throw error;
            throw protocol(null);
        }
    }

    private <T> T execute(Operation<T> op, Map<String, String> query, Object body, String... ids) {
        String path = op.path(query, ids);
        String json = body == null ? null : Transport.json(body);
        for (int attempt = 0; ; attempt++) {
            Token token = token();
            try { return transport.business(op.method(), path, json, token.value(), op.result()); }
            catch (AuthError error) {
                if (!Integer.valueOf(401).equals(error.code())) throw error;
                synchronized (tokenLock) {
                    if (cached == token) cached = null;
                }
                if (!op.method().equals("GET") || attempt > 0) throw error;
            }
        }
    }

    private <T> T call(Operation<T> op, String... ids) { return execute(op, Map.of(), null, ids); }

    private static Map<String, String> page(Integer page, Integer size) {
        if (page != null && (page < 1 || page > 1_000_000) || size != null && (size < 1 || size > 100))
            throw validation("Invalid pagination");
        var query = new LinkedHashMap<String, String>();
        if (page != null) query.put("page", page.toString());
        if (size != null) query.put("pageSize", size.toString());
        return query;
    }

    public final class Persons {
        private Persons() {}
        public PersonPage list() { return call(APP_PERSON_LIST); }
        public PersonPage list(Integer page, Integer pageSize) {
            return execute(APP_PERSON_LIST, page(page, pageSize), null);
        }
        public PersonProjection get(String id) { return call(APP_PERSON_READ, id); }
        public PersonMatch createOrMatch(PersonInput input) {
            if (input == null) throw validation("Person input required");
            return execute(APP_PERSON_CREATE, Map.of(), input.body());
        }
        public PersonProjection update(String id, PersonPatch patch) {
            if (patch == null) throw validation("Person patch required");
            return execute(APP_PERSON_UPDATE, Map.of(), patch.body(), id);
        }
        public List<AppField> fields() { return call(APP_PERSON_FIELD_READ); }
    }

    public final class Organizations {
        private Organizations() {}
        public List<Organization> list() { return call(APP_ORGANIZATION_LIST); }
        public Organization get(String id) { return call(APP_ORGANIZATION_READ, id); }
        public List<String> memberships(String id) { return call(APP_MEMBERSHIP_READ, id); }
        public Ok bind(String id, String org) { return call(APP_MEMBERSHIP_ADD, id, org); }
        public Ok unbind(String id, String org) { return call(APP_MEMBERSHIP_REMOVE, id, org); }
    }

    public final class Identities {
        private Identities() {}
        public List<IdentityType> types() { return call(APP_IDENTITY_TYPE_READ); }
        public List<Identity> list(String id) { return call(APP_IDENTITY_READ, id); }
        public Ok bind(String id, String type, String org) { return call(APP_IDENTITY_ADD, id, type, org); }
        public Ok unbind(String id, String type, String org) { return call(APP_IDENTITY_REMOVE, id, type, org); }
    }

    public record RelationQuery(Integer page, Integer pageSize, String relationTypeId,
                                String organizationId, Direction direction) {}

    public final class Relations {
        private Relations() {}
        public List<RelationType> types() { return call(APP_RELATION_TYPE_READ); }
        public List<Relation> list(String id) { return call(APP_RELATION_READ, id); }
        public List<Relation> list(String id, RelationQuery filter) {
            if (filter == null) throw validation("Relation query required");
            var query = page(filter.page(), filter.pageSize());
            if (filter.relationTypeId() != null) query.put("relationTypeId", Checks.id(filter.relationTypeId()));
            if (filter.organizationId() != null) query.put("organizationId", Checks.id(filter.organizationId()));
            if (filter.direction() != null) query.put("direction", filter.direction().name().toLowerCase(Locale.ROOT));
            return execute(APP_RELATION_READ, query, null, id);
        }
        public RelationMatch create(String id, RelationInput input) {
            if (input == null) throw validation("Relation input required");
            Checks.id(input.relatedPersonId());
            Checks.id(input.relationTypeId());
            return execute(APP_RELATION_CREATE, Map.of(), input, id);
        }
        public Ok remove(String id, String relation) { return call(APP_RELATION_REMOVE, id, relation); }
    }

    public final class Wecom {
        private Wecom() {}
        public WorkbenchStart startWorkbench(String redirectUri, String nonce) {
            Checks.url(redirectUri, transport.allowLocal, false);
            if (nonce == null || !nonce.matches("[A-Za-z0-9_-]{16,128}")) throw validation("Invalid workbench nonce");
            return execute(WECOM_WORKBENCH_START, Map.of(), Map.of("redirectUri", redirectUri, "nonce", nonce));
        }
    }
}
