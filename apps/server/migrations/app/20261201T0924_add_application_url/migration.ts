#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2b9a64ee10b580b78b7f7c81fea8808dee678e36d9b2a8a09aea1b2a4f3bfe75/contract';
import startContract from '../../snapshots/2b9a64ee10b580b78b7f7c81fea8808dee678e36d9b2a8a09aea1b2a4f3bfe75/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9d6c834e5f6ce5163b4e0233c8050feadecc2be35d2d9b582df7d329d5e8c4f6/contract';
import endContract from '../../snapshots/9d6c834e5f6ce5163b4e0233c8050feadecc2be35d2d9b582df7d329d5e8c4f6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'application',
        column: col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
