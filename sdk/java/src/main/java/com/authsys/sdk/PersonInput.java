package com.authsys.sdk;

import java.util.Map;

public final class PersonInput extends PersonFields<PersonInput> {
    @Override PersonInput self() { return this; }

    public PersonInput password(String password) { return put("password", Checks.required(password)); }

    public PersonInput extraFields(Map<String, ?> values, String fieldRevision) {
        return extras(values, fieldRevision);
    }
}
