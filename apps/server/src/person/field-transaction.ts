import {createHash} from 'node:crypto'
import type {Transaction} from '#src/common/audit.service'
import {PersonError} from '#src/person/person-fields'
import type {Database} from '#src/prisma/database'

/** Acquire the existing shared locks in topology -> access -> rules order.
 * MATERIALIZED CTEs have a row dependency, so a later lock cannot be
 * acquired before the preceding volatile lock call completes. No lock
 * upgrades, caching, or transaction lifetime changes. */
export async function lockSharedFields(tx:Transaction,topology=true){
  if(topology){
    await tx.query(tx.raw.sql`
      WITH topology AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(81012,1)),
      access AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(81012,3) FROM topology),
      rules AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(81012,2) FROM access)
      SELECT 1 AS locked FROM rules
    `.returnsRow({locked:'pg/int4@1'}).build())
  }else{
    await tx.query(tx.raw.sql`
      WITH access AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(81012,3)),
      rules AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(81012,2) FROM access)
      SELECT 1 AS locked FROM rules
    `.returnsRow({locked:'pg/int4@1'}).build())
  }
}
// Shared locks stabilize configuration and grants. Profile reads use the
// same transaction and single-row/page queries.
export async function readFieldSnapshot<T>(db:Database,read:(tx:Transaction)=>Promise<T>){
  return db.transaction(async tx=>{
    await lockSharedFields(tx)
    return read(tx)
  })
}
export function fieldRevision(rules:readonly {id:bigint|string;updatedAt:Date|string}[]){
  return rules.map(r=>String(r.id)+':'+new Date(r.updatedAt).toISOString()).sort().join('|')
}
export function assertRevision(expected:unknown,actual:string){
  if(expected!==undefined&&expected!==actual)throw new PersonError('CONCURRENT_MODIFICATION')
}
export function grantRevision(grants:readonly {fieldId:bigint|string;canRead:boolean;canWrite:boolean}[]){
  return grants.map(g=>String(g.fieldId)+':'+Number(g.canRead)+Number(g.canWrite)).sort().join('|')
}
export function formRevision(fields:string,grants:string){
  return createHash('sha256').update(JSON.stringify([fields,grants])).digest('hex')
}
export function nextRevisionDate(old:Date){return new Date(Math.max(Date.now(),old.getTime()+1))}

// Profile mutations increment one row version, including extension patches.
 // Configuration changes use fieldRevision instead of rewriting all persons.
export function profileRevision(row:{id:bigint;version:bigint;status:string}){
  return createHash('sha256').update(JSON.stringify([String(row.id),String(row.version),row.status])).digest('hex')
}
