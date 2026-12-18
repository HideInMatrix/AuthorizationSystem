package com.authsys.sdk;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import static com.authsys.sdk.AuthError.Kind.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

class AuthClientTest {
    private static final String SECRET = "secret:+ /中文";
    private static final String ID = "9223372036854775807";
    private final AtomicInteger issued = new AtomicInteger();
    private final List<String> requests = new CopyOnWriteArrayList<>();
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private HttpServer server;
    private String origin;
    private AuthClient sdk;
    private volatile String mode = "";
    private volatile double ttl = 600;

    @BeforeEach void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::respond);
        server.setExecutor(pool);
        server.start();
        origin = "http://127.0.0.1:" + server.getAddress().getPort();
        sdk = new AuthClient(origin, "123", SECRET, 5000, true);
    }

    @AfterEach void close() { server.stop(0); pool.shutdownNow(); }

    private void respond(HttpExchange exchange) throws IOException {
        try (exchange) {
            String url = exchange.getRequestURI().toString();
            String auth = exchange.getRequestHeaders().getFirst("Authorization");
            String body = new String(exchange.getRequestBody().readAllBytes(), UTF_8);
            int status = 200;
            String result;
            if (url.equals("/oidc/token")) {
                int n = issued.incrementAndGet();
                String basic = new String(Base64.getDecoder().decode(auth.substring(6)), UTF_8);
                if (!basic.equals("123:secret%3A%2B+%2F%E4%B8%AD%E6%96%87") || !body.equals("grant_type=client_credentials"))
                    throw new IOException("Invalid credentials encoding");
                if (mode.equals("reject")) {
                    status = 401;
                    result = Transport.json(Map.of("error","invalid_client","error_description", SECRET));
                } else {
                    result = Transport.json(Map.of("access_token", "token-" + n, "token_type", "Bearer", "expires_in", ttl));
                }
            } else {
                requests.add(exchange.getRequestMethod() + " " + url + " " + body);
                var data = new HashMap<String, String>();
                data.put("personId", ID);
                data.put("fieldRevision", "f");
                data.put("revision", "r");
                data.put("mobile", null);
                result = Transport.json(Map.of("code", 0, "msg", "OK", "data", data));
                switch (mode) {
                    case "expired" -> {
                        if ("Bearer token-1".equals(auth)) result = error(401);
                    }
                    case "401", "403", "409" -> result = error(Integer.parseInt(mode));
                    case "http" -> { status = 401; result = "unauthorized"; }
                    case "busy" -> { status = 503; exchange.getResponseHeaders().add("Retry-After","0"); result = "{}"; }
                    case "bad" -> result = "not JSON";
                    case "numericId" -> result = "{\"code\":0,\"msg\":\"OK\",\"data\":[123]}";
                    case "redirect" -> { status = 302; exchange.getResponseHeaders().add("Location","/unexpected"); }
                    case "query" -> result = "{\"code\":0,\"msg\":\"OK\",\"data\":[]}";
                }
            }
            byte[] bytes = result.getBytes(UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            if (mode.equals("slow") && !url.equals("/oidc/token")) {
                exchange.getResponseBody().write(bytes, 0, 1);
                exchange.getResponseBody().flush();
                try { Thread.sleep(1500); } catch (InterruptedException ignored) { return; }
                exchange.getResponseBody().write(bytes, 1, bytes.length - 1);
            } else exchange.getResponseBody().write(bytes);
        }
    }

    private static String error(int code) { return "{\"msg\":\"拒绝\",\"data\":null,\"code\":" + code + "}"; }

    @Test void checksInputsBeforeAnyRequest() {
        for (String base : List.of("http://remote.test","https://a:b@remote.test","https://remote.test/api","https://remote.test?q=1"))
            assertThrows(AuthError.class, () -> new AuthClient(base, "1", SECRET, 100, true));
        assertThrows(AuthError.class, () -> new AuthClient(origin,"1",SECRET));
        for (String id : List.of("0", "001", "9223372036854775808", "3/4"))
            assertThrows(AuthError.class, () -> sdk.persons().get(id));
        assertThrows(AuthError.class, () -> sdk.persons().list(1,101));
        assertThrows(AuthError.class, () -> new PersonInput().extraFields(Map.of(), ""));
        assertThrows(AuthError.class, () -> new PersonPatch().extraFields(Map.of(), null,"v"));
        assertThrows(AuthError.class, () -> new PersonPatch().extraFields(Map.of("x", Double.NaN), "r","v"));
        assertEquals(0, issued.get());
    }

    @Test void preservesNullsAndQuery() {
        var person = sdk.persons().update(ID, new PersonPatch().mobile(null).extraFields(Map.of("flag", true), "r", "f"));
        assertTrue(person.has("mobile"));
        assertNull(person.mobile());
        assertFalse(person.has("email"));
        assertEquals("PATCH /api/v1/persons/" + ID + " {\"mobile\":null,\"expectedRevision\":\"r\",\"expectedFields\":\"f\",\"extraFields\":{\"flag\":true}}", requests.get(0));
        mode = "query";
        sdk.relations().list(ID, new AuthClient.RelationQuery(2, 40, "4", "9", Models.Direction.IN));
        assertEquals("GET /api/v1/persons/" + ID + "/relations?page=2&pageSize=40&relationTypeId=4&organizationId=9&direction=in ", requests.get(1));
    }

    private void concurrentReads() throws Exception {
        var tasks = new ArrayList<Future<PersonProjection>>();
        for (int i=0; i<30; i++) tasks.add(pool.submit(() -> sdk.persons().get(ID)));
        for (var task : tasks) assertEquals(ID, task.get(10, TimeUnit.SECONDS).personId());
    }

    @Test void coalescesTokenAndRefresh() throws Exception {
        concurrentReads();
        assertEquals(1, issued.get());
        mode = "expired";
        concurrentReads();
        assertEquals(2, issued.get());
        mode = "http";
        int count = requests.size();
        assertEquals(401, assertThrows(AuthError.class, () -> sdk.persons().get(ID)).code());
        assertEquals(count + 2, requests.size());
    }

    @Test void noReplayOfWritesOrBusinessDenials() {
        for (String state : List.of("401", "403", "409", "busy")) {
            mode = state;
            int before = requests.size();
            var e = assertThrows(AuthError.class, () -> sdk.identities().unbind(ID, "3", "2"));
            assertEquals(before + 1, requests.size());
            if (!state.equals("busy")) {
                assertEquals(BUSINESS, e.kind());
                assertEquals(200, e.httpStatus());
                assertEquals(Integer.valueOf(state), e.code());
                assertEquals("拒绝", e.getMessage());
            } else assertEquals(503, e.code());
        }
        assertEquals(2, issued.get());
    }

    @Test void recoversFromRejectionAndRefreshesOnExpiry() throws Exception {
        mode = "reject";
        var e = assertThrows(AuthError.class, () -> sdk.persons().get(ID));
        assertEquals(OAUTH, e.kind());
        assertEquals("invalid_client", e.reason());
        assertFalse(e.toString().contains(SECRET));
        mode = "";
        ttl = 0.3;
        sdk.persons().get(ID);
        Thread.sleep(320);
        sdk.persons().get(ID);
        assertEquals(3, issued.get());
    }

    @Test void rejectsRedirectMalformedJsonAndSlowBody() {
        var client = new AuthClient(origin, "123", SECRET, 500, true);
        mode = "redirect";
        assertEquals(NETWORK, assertThrows(AuthError.class, () -> client.persons().get(ID)).kind());
        assertEquals(1, requests.size());
        mode = "bad";
        assertEquals(PROTOCOL, assertThrows(AuthError.class, () -> client.persons().get(ID)).kind());
        mode = "numericId";
        assertEquals(PROTOCOL, assertThrows(AuthError.class, () -> client.organizations().memberships(ID)).kind());
        mode = "slow";
        assertEquals(TIMEOUT, assertThrows(AuthError.class, () -> client.persons().get(ID)).kind());
    }
}
