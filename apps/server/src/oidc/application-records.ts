import type { AdapterPayload } from 'oidc-provider'
import type { Transaction } from '#src/common/audit.service'
import { ProtocolSecrets } from '#src/oidc/secrets'

export async function lockStorage(tx:Transaction){
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,4)`.returnsRow({locked:'pg/int4@1'}).build())
}

export function recordClient(payload:AdapterPayload):string|null{
  // Interaction records carry client_id in params rather than clientId.
  const params=(payload as {params?:{client_id?:unknown}}).params
  return payload.clientId??(typeof params?.client_id==='string'?params.client_id:null)
}

export async function revokeApplicationRecords(tx:Transaction,clientId:string){
  await lockStorage(tx)
  const secrets=new ProtocolSecrets()
  await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE client_id=${clientId}`.affectedCount().build())
  // Older interactions were not indexed by client; remove those too.
  for(const row of await tx.orm.public.OidcRecord.where({model:'Interaction'}).all()){
    const payload=secrets.open<AdapterPayload>(row.cipher,row.model+':'+row.keyHash)
    if(recordClient(payload)===clientId)await tx.orm.public.OidcRecord.where({model:row.model,keyHash:row.keyHash}).delete()
  }
  // Retain shared SSO sessions and all other clients' authorizations.
  for(const row of await tx.orm.public.OidcRecord.where({model:'Session'}).all()){
    const context=row.model+':'+row.keyHash,payload=secrets.open<AdapterPayload>(row.cipher,context)
    if(payload.authorizations&&Object.hasOwn(payload.authorizations,clientId)){
      delete payload.authorizations[clientId]
      await tx.orm.public.OidcRecord.where({model:row.model,keyHash:row.keyHash}).update({cipher:secrets.seal(payload,context)})
    }
  }
}
