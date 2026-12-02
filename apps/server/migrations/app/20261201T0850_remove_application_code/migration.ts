#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2b9a64ee10b580b78b7f7c81fea8808dee678e36d9b2a8a09aea1b2a4f3bfe75/contract';
import endContract from '../../snapshots/2b9a64ee10b580b78b7f7c81fea8808dee678e36d9b2a8a09aea1b2a4f3bfe75/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/974bbbaacfa7ff2ff97ba827e09979e002225be0ebe8e55e9c6ec79249763074/contract';
import startContract from '../../snapshots/974bbbaacfa7ff2ff97ba827e09979e002225be0ebe8e55e9c6ec79249763074/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'application',
        constraint: 'application_code_key',
      }),
      this.dropColumn({ schema: 'public', table: 'application', column: 'code' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
