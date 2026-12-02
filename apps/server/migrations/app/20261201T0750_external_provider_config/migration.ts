#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/974bbbaacfa7ff2ff97ba827e09979e002225be0ebe8e55e9c6ec79249763074/contract';
import endContract from '../../snapshots/974bbbaacfa7ff2ff97ba827e09979e002225be0ebe8e55e9c6ec79249763074/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f7f83c6a48422f41395d729df07620b44a2578c97f992060b0b67ebbdf8fbcfe/contract';
import startContract from '../../snapshots/f7f83c6a48422f41395d729df07620b44a2578c97f992060b0b67ebbdf8fbcfe/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'oidc_client_config',
        column: col('providers_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
