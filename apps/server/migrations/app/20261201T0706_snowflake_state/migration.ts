#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/52114846abfa1eaaa6dc6b16e472db37feec603ef396d9872f4a0e54d3cd53b2/contract';
import endContract from '../../snapshots/52114846abfa1eaaa6dc6b16e472db37feec603ef396d9872f4a0e54d3cd53b2/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d9466ea6cea5312dec814feccaf3ca1db6b11e6d67ada749a60f4821fac78ec2/contract';
import startContract from '../../snapshots/d9466ea6cea5312dec814feccaf3ca1db6b11e6d67ada749a60f4821fac78ec2/contract.json' with { type: 'json' };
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
