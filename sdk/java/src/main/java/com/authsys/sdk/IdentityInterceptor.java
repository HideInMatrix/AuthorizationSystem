package com.authsys.sdk;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import com.authsys.sdk.UserAuth.UserSession;

/** Call from a server filter or controller interceptor before business authorization. */
public final class IdentityInterceptor {
    private final UserAuth auth;
    private final boolean allowAll;

    public IdentityInterceptor(UserAuth auth) { this(auth, false); }

    public IdentityInterceptor(UserAuth auth, boolean allowAll) {
        this.auth = Objects.requireNonNull(auth);
        this.allowAll = allowAll;
    }

    /** Loads fresh UserInfo using the backend session and never mutates shared session state. */
    public IdentityContext intercept(UserSession session, String method, Map<String, ? extends List<String>> headers) {
        if (session == null) throw IdentityContext.denied(401);
        return IdentityContext.resolve(auth.profile(session), method, headers, allowAll);
    }
}
