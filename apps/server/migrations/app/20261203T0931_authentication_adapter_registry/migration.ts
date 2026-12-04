#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/3245d66a7e5a9838eded640de51ebab16136741cea79227b1720334419179d07/contract';
import startContract from '../../snapshots/3245d66a7e5a9838eded640de51ebab16136741cea79227b1720334419179d07/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/db3cd60458c1116a40c3bd94f2261852c40d04723b7ecb99ddfb185084859c1f/contract';
import endContract from '../../snapshots/db3cd60458c1116a40c3bd94f2261852c40d04723b7ecb99ddfb185084859c1f/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'auth_provider',
        constraint: 'auth_provider_kind_3df20b9f',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'auth_provider',
        constraint: 'auth_provider_kind_eed16654',
        expression: sql`kind ~ '^[a-z][a-z0-9_-]{0,63}$'`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
