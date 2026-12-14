package com.authsys.sdk;

import com.fasterxml.jackson.core.type.TypeReference;
import java.util.List;
import java.util.Map;

record Operation<T>(String method, String template, TypeReference<T> result, List<String> query) {
    Operation(String method, String template, TypeReference<T> result, String... query) {
        this(method, template, result, List.of(query));
    }

    String path(Map<String, String> params, String... ids) {
        for (String id : ids) Checks.id(id);
        String path = template.formatted((Object[]) ids);
        if (params.isEmpty()) return path;
        if (!query.containsAll(params.keySet())) throw AuthError.validation("Unknown query parameter");
        return path + "?" + Transport.form(params);
    }
}
