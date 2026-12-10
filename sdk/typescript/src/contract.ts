// Generated from apps/server/src/http/openapi.ts. Do not edit.
export type PersonMatch = { "personId": string; "result": "created" | "matched" }
export type PersonProjection = { "personId": string; "revision": string; "fieldRevision": string; "name"?: string | null; "mobile"?: string | null; "idCard"?: string | null; "email"?: string | null; "extraFields"?: Record<string, string | number | boolean | Array<string> | null> }
export type PersonPatch = { "name"?: string | null; "mobile"?: string | null; "idCard"?: string | null; "email"?: string | null; "extraFields"?: Record<string, string | number | boolean | Array<string> | null>; "expectedRevision"?: string; "expectedFields"?: string } & ({ "extraFields"?: never } | { "extraFields": Record<string, string | number | boolean | Array<string> | null>; "expectedFields": string; "expectedRevision": string })
export type AppField = { "id": string; "code": string; "builtIn": boolean; "name": string; "type": "text" | "number" | "date" | "datetime" | "single_select" | "multi_select" | "boolean"; "required": boolean; "uniqueEnabled": boolean; "enabled": boolean; "options": Array<{ "code": string; "name": string }> | null; "sort": number; "createdAt"?: string; "updatedAt"?: string; "canRead": boolean; "canWrite": boolean; "fieldRevision": string }
export type Organization = { "id": string; "parentId": string | null; "name": string; "createdAt": string; "updatedAt": string }
export type Ok = { "ok": true }
export type IdentityType = { "id": string; "code": string; "name": string; "enabled": boolean; "createdAt": string; "updatedAt": string }
export type Identity = { "identityTypeId": string; "code": string; "name": string; "enabled": boolean; "organizationId": string; "organizationName": string }
export type RelationType = { "id": string; "code": string; "forwardName": string; "reverseName": string; "enabled": boolean; "createdAt": string; "updatedAt": string }
export type Relation = { "relationId": string; "relationTypeId": string; "code": string; "enabled": boolean; "relatedPersonId": string; "direction": "in" | "out"; "relationName": string }
export type RelationInput = { "relationTypeId": string; "relatedPersonId": string; "direction": "in" | "out" }
export type RelationMatch = { "relationId": string; "result": "created" | "matched" }

export interface Operations {
  app_person_create: { args: { body: { "name"?: string | null; "mobile"?: string | null; "idCard"?: string | null; "email"?: string | null; "extraFields"?: Record<string, string | number | boolean | Array<string> | null>; "expectedFields"?: string; "password"?: string } & ({ "extraFields"?: never } | { "extraFields": Record<string, string | number | boolean | Array<string> | null>; "expectedFields": string }) }; result: PersonMatch }
  app_person_list: { args: { query?: { "page"?: number; "pageSize"?: number } }; result: { "items": Array<PersonProjection> } }
  app_person_read: { args: { params: { "id": string } }; result: PersonProjection }
  app_person_update: { args: { params: { "id": string }; body: PersonPatch }; result: PersonProjection }
  app_person_field_read: { args: {  }; result: Array<AppField> }
  app_organization_list: { args: {  }; result: Array<Organization> }
  app_organization_read: { args: { params: { "id": string } }; result: Organization }
  app_membership_read: { args: { params: { "id": string } }; result: Array<string> }
  app_membership_add: { args: { params: { "id": string; "org": string } }; result: Ok }
  app_membership_remove: { args: { params: { "id": string; "org": string } }; result: Ok }
  app_identity_type_read: { args: {  }; result: Array<IdentityType> }
  app_identity_read: { args: { params: { "id": string } }; result: Array<Identity> }
  app_identity_add: { args: { params: { "id": string; "type": string; "org": string } }; result: Ok }
  app_identity_remove: { args: { params: { "id": string; "type": string; "org": string } }; result: Ok }
  app_relation_type_read: { args: {  }; result: Array<RelationType> }
  app_relation_read: { args: { params: { "id": string }; query?: { "page"?: number; "pageSize"?: number; "relationTypeId"?: string; "organizationId"?: string; "direction"?: "in" | "out" } }; result: Array<Relation> }
  app_relation_create: { args: { params: { "id": string }; body: RelationInput }; result: RelationMatch }
  app_relation_remove: { args: { params: { "id": string; "relation": string } }; result: Ok }
  wecom_workbench_start: { args: { body: { "redirectUri": string; "nonce": string } }; result: { "authorizationUrl": string; "state": string; "expiresIn": number } }
}

export const routes = {
  "app_person_create": {
    "method": "POST",
    "path": "/api/v1/persons",
    "params": [],
    "query": []
  },
  "app_person_list": {
    "method": "GET",
    "path": "/api/v1/persons",
    "params": [],
    "query": [
      "page",
      "pageSize"
    ]
  },
  "app_person_read": {
    "method": "GET",
    "path": "/api/v1/persons/{id}",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_person_update": {
    "method": "PATCH",
    "path": "/api/v1/persons/{id}",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_person_field_read": {
    "method": "GET",
    "path": "/api/v1/person-fields",
    "params": [],
    "query": []
  },
  "app_organization_list": {
    "method": "GET",
    "path": "/api/v1/organizations",
    "params": [],
    "query": []
  },
  "app_organization_read": {
    "method": "GET",
    "path": "/api/v1/organizations/{id}",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_membership_read": {
    "method": "GET",
    "path": "/api/v1/persons/{id}/organizations",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_membership_add": {
    "method": "PUT",
    "path": "/api/v1/persons/{id}/organizations/{org}",
    "params": [
      "id",
      "org"
    ],
    "query": []
  },
  "app_membership_remove": {
    "method": "DELETE",
    "path": "/api/v1/persons/{id}/organizations/{org}",
    "params": [
      "id",
      "org"
    ],
    "query": []
  },
  "app_identity_type_read": {
    "method": "GET",
    "path": "/api/v1/identity-types",
    "params": [],
    "query": []
  },
  "app_identity_read": {
    "method": "GET",
    "path": "/api/v1/persons/{id}/identities",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_identity_add": {
    "method": "PUT",
    "path": "/api/v1/persons/{id}/identities/{type}/{org}",
    "params": [
      "id",
      "type",
      "org"
    ],
    "query": []
  },
  "app_identity_remove": {
    "method": "DELETE",
    "path": "/api/v1/persons/{id}/identities/{type}/{org}",
    "params": [
      "id",
      "type",
      "org"
    ],
    "query": []
  },
  "app_relation_type_read": {
    "method": "GET",
    "path": "/api/v1/relation-types",
    "params": [],
    "query": []
  },
  "app_relation_read": {
    "method": "GET",
    "path": "/api/v1/persons/{id}/relations",
    "params": [
      "id"
    ],
    "query": [
      "page",
      "pageSize",
      "relationTypeId",
      "organizationId",
      "direction"
    ]
  },
  "app_relation_create": {
    "method": "POST",
    "path": "/api/v1/persons/{id}/relations",
    "params": [
      "id"
    ],
    "query": []
  },
  "app_relation_remove": {
    "method": "DELETE",
    "path": "/api/v1/persons/{id}/relations/{relation}",
    "params": [
      "id",
      "relation"
    ],
    "query": []
  },
  "wecom_workbench_start": {
    "method": "POST",
    "path": "/api/v1/auth/wecom/workbench/start",
    "params": [],
    "query": []
  }
} as const
