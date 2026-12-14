package com.authsys.sdk;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Collections;
import java.util.Map;

/** has(field) distinguishes a missing grant from an explicitly null value. */
public final class PersonProjection {
    private final Map<String, Object> fields;

    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    PersonProjection(Map<String, Object> fields) {
        this.fields = Collections.unmodifiableMap(fields);
        if (!Checks.isId(personId()) || revision() == null || fieldRevision() == null)
            throw new IllegalArgumentException("Invalid person projection");
        for (String key : new String[]{"name", "mobile", "idCard", "email"}) {
            if (fields.get(key) != null && !(fields.get(key) instanceof String))
                throw new IllegalArgumentException("Invalid person field");
        }
        if (has("extraFields") && !(fields.get("extraFields") instanceof Map))
            throw new IllegalArgumentException("Invalid dynamic fields");
    }

    public boolean has(String field) { return fields.containsKey(field); }
    public String personId() { return (String) fields.get("personId"); }
    public String revision() { return (String) fields.get("revision"); }
    public String fieldRevision() { return (String) fields.get("fieldRevision"); }
    public String name() { return (String) fields.get("name"); }
    public String mobile() { return (String) fields.get("mobile"); }
    public String idCard() { return (String) fields.get("idCard"); }
    public String email() { return (String) fields.get("email"); }
    @SuppressWarnings("unchecked")
    public Map<String, Object> extraFields() {
        return (Map<String, Object>) fields.getOrDefault("extraFields", Map.of());
    }
    @JsonValue public Map<String, Object> fields() { return fields; }
}
