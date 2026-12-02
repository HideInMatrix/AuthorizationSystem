#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/542b06ac34c1e05a5d268cc9542d0102078b600bb0b3372df60b8d2edf3b4408/contract';
import endContract from '../../snapshots/542b06ac34c1e05a5d268cc9542d0102078b600bb0b3372df60b8d2edf3b4408/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c6eae3d1a2c0b437b02e7987aa172690c73e450244f25931c08d0b1b41ca32c9/contract';
import startContract from '../../snapshots/c6eae3d1a2c0b437b02e7987aa172690c73e450244f25931c08d0b1b41ca32c9/contract.json' with { type: 'json' };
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
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'auth_provider_kind_3df20b9f',
            sql`kind IN ('wechat_web', 'wechat_mini', 'wecom_web')`,
          ),
        ],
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
