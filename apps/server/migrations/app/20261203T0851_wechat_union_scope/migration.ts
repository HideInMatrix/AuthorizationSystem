#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3245d66a7e5a9838eded640de51ebab16136741cea79227b1720334419179d07/contract';
import endContract from '../../snapshots/3245d66a7e5a9838eded640de51ebab16136741cea79227b1720334419179d07/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/6b878bc0b385f9d2b64696b47bc994a8ec999dd3169f019168c9b4f87c204f6d/contract';
import startContract from '../../snapshots/6b878bc0b385f9d2b64696b47bc994a8ec999dd3169f019168c9b4f87c204f6d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'auth_provider',
        column: col('union_scope', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
