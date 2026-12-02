#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/542b06ac34c1e05a5d268cc9542d0102078b600bb0b3372df60b8d2edf3b4408/contract';
import startContract from '../../snapshots/542b06ac34c1e05a5d268cc9542d0102078b600bb0b3372df60b8d2edf3b4408/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b3c582952d04668be1be7e3521eb6ad8b20a5a9e0da9fcda50be53a05e3040f2/contract';
import endContract from '../../snapshots/b3c582952d04668be1be7e3521eb6ad8b20a5a9e0da9fcda50be53a05e3040f2/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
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
      this.addColumn({
        schema: 'public',
        table: 'account',
        column: col('registration_method', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
