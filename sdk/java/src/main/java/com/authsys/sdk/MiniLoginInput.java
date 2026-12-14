package com.authsys.sdk;

import java.util.LinkedHashMap;
import java.util.Map;
import static com.authsys.sdk.AuthError.validation;
import static com.authsys.sdk.Checks.required;

/** Each exchange requires a fresh wx.login code. */
public final class MiniLoginInput {
    private final Map<String, String> params = new LinkedHashMap<>();

    private MiniLoginInput(String code) { params.put("wechat_code", code(code)); }

    private static String code(String value) {
        if (required(value).length() > 512) throw validation("Invalid WeChat code");
        return value;
    }

    public static MiniLoginInput login(String code) { return new MiniLoginInput(code); }

    public static MiniLoginInput register(String code, PersonInput input, String newPassword) {
        if (input == null || input.body().containsKey("password"))
            throw validation("Pass newPassword separately from the registration profile");
        var request = login(code);
        request.params.put("registration", Transport.json(input.body()));
        request.params.put("new_password", required(newPassword));
        return request;
    }

    public static MiniLoginInput bind(String code, String username, String password) {
        var request = login(code);
        request.params.put("bind_username", required(username));
        request.params.put("bind_password", required(password));
        return request;
    }

    public MiniLoginInput phoneCode(String value) {
        params.put("phone_code", code(value));
        return this;
    }

    /** Take the subject from the verified business session, never from the frontend. */
    public MiniLoginInput expectedSub(String subject) {
        if (params.containsKey("registration") || params.containsKey("bind_username"))
            throw validation("expectedSub is only valid for login");
        params.put("expected_sub", Checks.id(subject));
        return this;
    }

    Map<String, String> params() { return new LinkedHashMap<>(params); }
}
