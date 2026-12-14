package com.authsys.sdk;

import java.util.Map;

public final class PersonPatch extends PersonFields<PersonPatch> {
    @Override PersonPatch self() { return this; }

    public PersonPatch expectedRevision(String version) { return put("expectedRevision", Checks.required(version)); }

    public PersonPatch extraFields(Map<String, ?> values, String revision, String fieldRevision) {
        return expectedRevision(revision).extras(values, fieldRevision);
    }
}
