package com.authsys.sdk;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import static com.authsys.sdk.AuthError.validation;

/** Setters preserve explicit nulls. Unset properties are omitted from the JSON. */
public abstract sealed class PersonFields<T extends PersonFields<T>> permits PersonInput, PersonPatch {
    private final Map<String, Object> values = new LinkedHashMap<>();

    abstract T self();

    final T put(String key, Object value) {
        values.put(key, value);
        return self();
    }

    public T name(String value) { return put("name", value); }
    public T email(String value) { return put("email", value); }
    public T mobile(String value) { return put("mobile", value); }
    public T idCard(String value) { return put("idCard", value); }
    public T expectedFields(String version) { return put("expectedFields", Checks.required(version)); }

    final T extras(Map<String, ?> fields, String version) {
        if (fields == null) throw validation("Expected dynamic fields");
        var copy = new LinkedHashMap<String, Object>();
        fields.forEach((key, value) -> {
            if (key == null || !(value == null || value instanceof String || value instanceof Boolean
                || value instanceof Number n && Double.isFinite(n.doubleValue())
                || value instanceof List<?> list && list.stream().allMatch(String.class::isInstance)))
                throw validation("Invalid dynamic field");
            copy.put(key, value instanceof List<?> list ? List.copyOf(list) : value);
        });
        return expectedFields(version).put("extraFields", copy);
    }

    final Map<String, Object> body() { return new LinkedHashMap<>(values); }
}
