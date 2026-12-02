#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/9d6c834e5f6ce5163b4e0233c8050feadecc2be35d2d9b582df7d329d5e8c4f6/contract';
import startContract from '../../snapshots/9d6c834e5f6ce5163b4e0233c8050feadecc2be35d2d9b582df7d329d5e8c4f6/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c6eae3d1a2c0b437b02e7987aa172690c73e450244f25931c08d0b1b41ca32c9/contract';
import endContract from '../../snapshots/c6eae3d1a2c0b437b02e7987aa172690c73e450244f25931c08d0b1b41ca32c9/contract.json' with { type: 'json' };
import postgres from '@prisma/orm-postgres/runtime';
import {contractFromJson} from '@prisma/orm-postgres/static';
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

const db=postgres({contract:contractFromJson<End>(endContract)});

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'account',
        constraint: 'account_created_by_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'account',
        constraint: 'account_updated_by_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'administrator',
        constraint: 'administrator_account_id_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'login_identity',
        constraint: 'login_identity_account_id_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'person',
        constraint: 'person_created_by_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'person',
        constraint: 'person_updated_by_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'account',
        constraint: 'account_person_id_key',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'account',
        constraint: 'account_pkey',
        kind: 'primaryKey',
      }),
      // Preserve all dependent identifiers before dropping the independent key.
      this.dropConstraint({schema:'public',table:'administrator_org',constraint:'administrator_org_account_id_fkey',kind:'foreignKey'}),
      this.dataTransform(db.contract,'remap-account-references',{
        check:()=>db.raw.sql`SELECT 1 AS pending FROM public.account a WHERE a.id<>a.person_id AND (
          EXISTS(SELECT 1 FROM public.account b WHERE b.person_id=a.id)
          OR EXISTS(SELECT 1 FROM public.account b WHERE b.created_by=a.id OR b.updated_by=a.id)
          OR EXISTS(SELECT 1 FROM public.person p WHERE p.created_by=a.id OR p.updated_by=a.id)
          OR EXISTS(SELECT 1 FROM public.administrator b WHERE b.account_id=a.id)
          OR EXISTS(SELECT 1 FROM public.administrator_org b WHERE b.account_id=a.id)
          OR EXISTS(SELECT 1 FROM public.login_identity b WHERE b.account_id=a.id)
          OR EXISTS(SELECT 1 FROM public.audit_log b WHERE b.actor_account_id=a.id OR (b.resource_type='account' AND b.resource_id=a.id))
        ) UNION ALL SELECT 1 FROM public.oidc_record LIMIT 1`.returnsRow({pending:'pg/int4@1'}).build(),
        run:[
          ()=>db.raw.sql`UPDATE public.account b SET created_by=a.person_id FROM public.account a WHERE b.created_by=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.account b SET updated_by=a.person_id FROM public.account a WHERE b.updated_by=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.person b SET created_by=a.person_id FROM public.account a WHERE b.created_by=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.person b SET updated_by=a.person_id FROM public.account a WHERE b.updated_by=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.administrator b SET account_id=a.person_id FROM public.account a WHERE b.account_id=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.administrator_org b SET account_id=a.person_id FROM public.account a WHERE b.account_id=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.login_identity b SET account_id=a.person_id FROM public.account a WHERE b.account_id=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.audit_log b SET actor_account_id=a.person_id FROM public.account a WHERE b.actor_account_id=a.id AND a.id<>a.person_id`.affectedCount().build(),
          ()=>db.raw.sql`UPDATE public.audit_log b SET resource_id=a.person_id FROM public.account a WHERE b.resource_type='account' AND b.resource_id=a.id AND a.id<>a.person_id`.affectedCount().build(),
          // The OIDC subject changes. Encrypted grants, codes and sessions are intentionally invalidated, not rewritten.
          ()=>db.raw.sql`DELETE FROM public.oidc_record`.affectedCount().build(),
        ],
      }),
      this.addForeignKey({schema:'public',table:'administrator_org',foreignKey:{name:'administrator_org_account_id_fkey',columns:['account_id'],references:{schema:'public',table:'administrator',columns:['account_id']},onDelete:'restrict'}}),
      this.dropColumn({ schema: 'public', table: 'account', column: 'id' }),
      this.addPrimaryKey({
        schema: 'public',
        table: 'account',
        constraint: 'account_pkey',
        columns: ['person_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'account',
        foreignKey: {
          name: 'account_created_by_fkey',
          columns: ['created_by'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'account',
        foreignKey: {
          name: 'account_updated_by_fkey',
          columns: ['updated_by'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'administrator',
        foreignKey: {
          name: 'administrator_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'login_identity',
        foreignKey: {
          name: 'login_identity_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_created_by_fkey',
          columns: ['created_by'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'person',
        foreignKey: {
          name: 'person_updated_by_fkey',
          columns: ['updated_by'],
          references: { schema: 'public', table: 'account', columns: ['person_id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
