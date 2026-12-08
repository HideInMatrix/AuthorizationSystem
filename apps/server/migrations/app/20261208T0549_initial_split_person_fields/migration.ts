#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9b75cf67a224668cee152b0aed2a0f0fa42194c754953d91b5aaf315061fb374/contract';
import endContract from '../../snapshots/9b75cf67a224668cee152b0aed2a0f0fa42194c754953d91b5aaf315061fb374/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'administrator',
        columns: [
          col('account_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('capabilities', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['account_id']),
          checkExpression('administrator_kind_afb76620', sql`kind IN ('super', 'normal')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'administrator_org',
        columns: [
          col('account_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('organization_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['account_id', 'organization_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application',
        columns: [
          col('access_policy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('auth_config', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('registration_policy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('application_status_0f9c3c05', sql`status IN ('active', 'disabled')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_api_grant',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('operation_code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['app_id', 'operation_code'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_auth_provider',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('provider_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['app_id', 'provider_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_auto_grant',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['app_id', 'person_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_field_grant',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('can_read', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('can_write', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('field_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['app_id', 'field_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_org_grant',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('organization_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['app_id', 'organization_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'application_person_grant',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('decision', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['app_id', 'person_id']),
          checkExpression(
            'application_person_decision_1817832e',
            sql`decision IN ('allow', 'deny')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'audit_log',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_account_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('app_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('detail', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('resource_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('resource_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('result', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'auth_provider',
        columns: [
          col('agent_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('app_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('secret_cipher', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('union_scope', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('auth_provider_kind_eed16654', sql`kind ~ '^[a-z][a-z0-9_-]{0,63}$'`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'identity_type',
        columns: [
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'login_identity',
        columns: [
          col('account_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('namespace', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subject', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'oidc_client_config',
        columns: [
          col('app_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('mode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('redirect_uris', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('secret_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['app_id']),
          checkExpression('oidc_client_mode_513a6a24', sql`mode IN ('public', 'confidential')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'oidc_record',
        columns: [
          col('account_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('cipher', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('client_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('consumed', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('expires_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('grant_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('key_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('session_uid', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('uid', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['model', 'key_hash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'organization',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parent_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'organization_not_self_4876d18e',
            sql`parent_id IS NULL OR parent_id <> id`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'person',
        columns: [
          col('created_app_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('creation_method', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('id_card', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mobile', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('password_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('registration_method', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_app_id', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('username', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('person_status_0f9c3c05', sql`status IN ('active', 'disabled')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_field',
        columns: [
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('options', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('required', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('sort', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unique_enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_field_value',
        columns: [
          col('cipher', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('field_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['person_id', 'field_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_identity',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('identity_type_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('organization_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['person_id', 'identity_type_id', 'organization_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_organization',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('organization_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['person_id', 'organization_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_relation',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('from_person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('relation_type_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('to_person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('person_relation_not_self_a86c19c2', sql`from_person_id <> to_person_id`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'person_unique_value',
        columns: [
          col('field_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('person_id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('value_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['field_id', 'value_key'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'registration_settings',
        columns: [
          col('default_password_cipher', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('registration_settings_singleton_7faf435e', sql`id = 1`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'relation_type',
        columns: [
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('forward_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('reverse_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'snowflake_state',
        columns: [
          col('last_value', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('worker', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['worker']),
          checkExpression(
            'snowflake_value_range_29a042a5',
            sql`last_value >= -1 AND last_value <= 9007199254740991`,
          ),
          checkExpression('snowflake_worker_range_092ae0cf', sql`worker >= 0 AND worker <= 1023`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'identity_type',
        constraint: 'identity_type_code_key',
        columns: ['code'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'login_identity',
        constraint: 'login_identity_provider_namespace_subject_key',
        columns: ['provider', 'namespace', 'subject'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'person',
        constraint: 'person_username_key',
        columns: ['username'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'person_field',
        constraint: 'person_field_code_key',
        columns: ['code'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'person_relation',
        constraint: 'person_relation_relation_type_id_from_person_id_to_person_id_ke',
        columns: ['relation_type_id', 'from_person_id', 'to_person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'person_unique_value',
        constraint: 'person_unique_value_field_id_person_id_key',
        columns: ['field_id', 'person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'relation_type',
        constraint: 'relation_type_code_key',
        columns: ['code'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'administrator_org',
        index: 'administrator_org_account_id_idx_3b48271c',
        columns: ['account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'administrator_org',
        index: 'administrator_org_organization_id_account_id_idx_4efb4912',
        columns: ['organization_id', 'account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'administrator_org',
        index: 'administrator_org_organization_id_idx_1a5cd3f5',
        columns: ['organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_api_grant',
        index: 'application_api_grant_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_auth_provider',
        index: 'application_auth_provider_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_auth_provider',
        index: 'application_auth_provider_provider_id_idx_d89e110d',
        columns: ['provider_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_auto_grant',
        index: 'application_auto_grant_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_auto_grant',
        index: 'application_auto_grant_person_id_app_id_idx_182fd825',
        columns: ['person_id', 'app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_auto_grant',
        index: 'application_auto_grant_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_field_grant',
        index: 'application_field_grant_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_field_grant',
        index: 'application_field_grant_field_id_idx_a58bbd5b',
        columns: ['field_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_org_grant',
        index: 'application_org_grant_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_org_grant',
        index: 'application_org_grant_organization_id_app_id_idx_966641fc',
        columns: ['organization_id', 'app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_org_grant',
        index: 'application_org_grant_organization_id_idx_1a5cd3f5',
        columns: ['organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_person_grant',
        index: 'application_person_grant_app_id_idx_1cf06460',
        columns: ['app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_person_grant',
        index: 'application_person_grant_person_id_app_id_idx_182fd825',
        columns: ['person_id', 'app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'application_person_grant',
        index: 'application_person_grant_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_log',
        index: 'audit_log_actor_account_id_occurred_at_idx_4bf2078d',
        columns: ['actor_account_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_log',
        index: 'audit_log_app_id_occurred_at_idx_b9c0684a',
        columns: ['app_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_log',
        index: 'audit_log_occurred_at_id_idx_e92395ef',
        columns: ['occurred_at', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_log',
        index: 'audit_log_resource_type_resource_id_occurred_at_idx_ce90eef0',
        columns: ['resource_type', 'resource_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'login_identity',
        index: 'login_identity_account_id_idx_3b48271c',
        columns: ['account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_account_id_model_idx_e7cbbae0',
        columns: ['account_id', 'model'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_client_id_model_idx_cd6e6738',
        columns: ['client_id', 'model'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_expires_at_idx_35365ada',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_grant_id_idx_9ec986d5',
        columns: ['grant_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_session_uid_idx_651902b3',
        columns: ['session_uid'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_uid_idx_47f7925b',
        columns: ['uid'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'oidc_record',
        index: 'oidc_record_user_code_idx_8c7cd94c',
        columns: ['user_code'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'organization',
        index: 'organization_parent_id_idx_ab33b399',
        columns: ['parent_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'organization',
        index: 'organization_single_root_2be9d5ee',
        expression: sql`(parent_id IS NULL)`,
        extras: { where: sql`parent_id IS NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_created_app_id_idx_03a27e0d',
        columns: ['created_app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_created_by_idx_e13bb8bf',
        columns: ['created_by'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_updated_app_id_idx_0c2df4da',
        columns: ['updated_app_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_updated_by_idx_65a72f86',
        columns: ['updated_by'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_field_value',
        index: 'person_field_value_field_id_idx_a58bbd5b',
        columns: ['field_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_field_value',
        index: 'person_field_value_field_id_person_id_idx_76743bb9',
        columns: ['field_id', 'person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_field_value',
        index: 'person_field_value_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_identity',
        index: 'person_identity_identity_type_id_idx_9e62c53c',
        columns: ['identity_type_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_identity',
        index: 'person_identity_org_type_person_idx_51f31b81',
        columns: ['organization_id', 'identity_type_id', 'person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_identity',
        index: 'person_identity_organization_id_idx_1a5cd3f5',
        columns: ['organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_identity',
        index: 'person_identity_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_organization',
        index: 'person_organization_organization_id_idx_1a5cd3f5',
        columns: ['organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_organization',
        index: 'person_organization_organization_id_person_id_idx_d8193ada',
        columns: ['organization_id', 'person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_organization',
        index: 'person_organization_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_relation',
        index: 'person_relation_from_person_id_idx_00553a32',
        columns: ['from_person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_relation',
        index: 'person_relation_from_person_id_relation_type_id_idx_cfaf60f1',
        columns: ['from_person_id', 'relation_type_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_relation',
        index: 'person_relation_relation_type_id_idx_390f2a4d',
        columns: ['relation_type_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_relation',
        index: 'person_relation_to_person_id_idx_e42a52cf',
        columns: ['to_person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_relation',
        index: 'person_relation_to_person_id_relation_type_id_idx_e12c23c0',
        columns: ['to_person_id', 'relation_type_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_unique_value',
        index: 'person_unique_value_field_id_idx_a58bbd5b',
        columns: ['field_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person_unique_value',
        index: 'person_unique_value_person_id_idx_a46b3a83',
        columns: ['person_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'administrator',
        foreignKey: {
          name: 'administrator_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'administrator_org',
        foreignKey: {
          name: 'administrator_org_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'administrator', columns: ['account_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'administrator_org',
        foreignKey: {
          name: 'administrator_org_organization_id_fkey',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organization', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_api_grant',
        foreignKey: {
          name: 'application_api_grant_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_auth_provider',
        foreignKey: {
          name: 'application_auth_provider_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_auth_provider',
        foreignKey: {
          name: 'application_auth_provider_provider_id_fkey',
          columns: ['provider_id'],
          references: { schema: 'public', table: 'auth_provider', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_auto_grant',
        foreignKey: {
          name: 'application_auto_grant_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_auto_grant',
        foreignKey: {
          name: 'application_auto_grant_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_field_grant',
        foreignKey: {
          name: 'application_field_grant_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_field_grant',
        foreignKey: {
          name: 'application_field_grant_field_id_fkey',
          columns: ['field_id'],
          references: { schema: 'public', table: 'person_field', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_org_grant',
        foreignKey: {
          name: 'application_org_grant_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_org_grant',
        foreignKey: {
          name: 'application_org_grant_organization_id_fkey',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organization', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_person_grant',
        foreignKey: {
          name: 'application_person_grant_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'application_person_grant',
        foreignKey: {
          name: 'application_person_grant_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'login_identity',
        foreignKey: {
          name: 'login_identity_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'oidc_client_config',
        foreignKey: {
          name: 'oidc_client_config_app_id_fkey',
          columns: ['app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'organization',
        foreignKey: {
          name: 'organization_parent_id_fkey',
          columns: ['parent_id'],
          references: { schema: 'public', table: 'organization', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_created_app_id_fkey',
          columns: ['created_app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_updated_app_id_fkey',
          columns: ['updated_app_id'],
          references: { schema: 'public', table: 'application', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_created_by_fkey',
          columns: ['created_by'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_updated_by_fkey',
          columns: ['updated_by'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_field_value',
        foreignKey: {
          name: 'person_field_value_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_field_value',
        foreignKey: {
          name: 'person_field_value_field_id_fkey',
          columns: ['field_id'],
          references: { schema: 'public', table: 'person_field', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_identity',
        foreignKey: {
          name: 'person_identity_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_identity',
        foreignKey: {
          name: 'person_identity_identity_type_id_fkey',
          columns: ['identity_type_id'],
          references: { schema: 'public', table: 'identity_type', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_identity',
        foreignKey: {
          name: 'person_identity_organization_id_fkey',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organization', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_organization',
        foreignKey: {
          name: 'person_organization_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_organization',
        foreignKey: {
          name: 'person_organization_organization_id_fkey',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organization', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_relation',
        foreignKey: {
          name: 'person_relation_relation_type_id_fkey',
          columns: ['relation_type_id'],
          references: { schema: 'public', table: 'relation_type', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_relation',
        foreignKey: {
          name: 'person_relation_from_person_id_fkey',
          columns: ['from_person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_relation',
        foreignKey: {
          name: 'person_relation_to_person_id_fkey',
          columns: ['to_person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_unique_value',
        foreignKey: {
          name: 'person_unique_value_field_id_fkey',
          columns: ['field_id'],
          references: { schema: 'public', table: 'person_field', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person_unique_value',
        foreignKey: {
          name: 'person_unique_value_person_id_fkey',
          columns: ['person_id'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
