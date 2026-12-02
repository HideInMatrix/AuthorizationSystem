#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/52114846abfa1eaaa6dc6b16e472db37feec603ef396d9872f4a0e54d3cd53b2/contract';
import startContract from '../../snapshots/52114846abfa1eaaa6dc6b16e472db37feec603ef396d9872f4a0e54d3cd53b2/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f7f83c6a48422f41395d729df07620b44a2578c97f992060b0b67ebbdf8fbcfe/contract';
import endContract from '../../snapshots/f7f83c6a48422f41395d729df07620b44a2578c97f992060b0b67ebbdf8fbcfe/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
