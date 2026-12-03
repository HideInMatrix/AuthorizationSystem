#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1db6f0bec35f8218fd4ca2460b670cbd5aa953df1b58130b1f15d67d85d24a8b/contract';
import startContract from '../../snapshots/1db6f0bec35f8218fd4ca2460b670cbd5aa953df1b58130b1f15d67d85d24a8b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/6b878bc0b385f9d2b64696b47bc994a8ec999dd3169f019168c9b4f87c204f6d/contract';
import endContract from '../../snapshots/6b878bc0b385f9d2b64696b47bc994a8ec999dd3169f019168c9b4f87c204f6d/contract.json' with { type: 'json' };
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
