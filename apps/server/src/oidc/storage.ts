import {AsyncLocalStorage} from 'node:async_hooks'
import { Injectable } from '@nestjs/common'
import type { Adapter,AdapterPayload } from 'oidc-provider'
import { errors } from 'oidc-provider'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService,type Transaction } from '#src/common/audit.service'
import type { OperationSource } from '#src/common/operation-source'
import { serializeId,parseId } from '#src/common/id'
import { ProtocolSecrets,digest } from '#src/oidc/secrets'
import { isDeletedApplication } from '#src/access/application-lifecycle'
import {CENTER_APP_ID,CENTER_CLIENT_ID} from '#src/access/center-application'
import { lockStorage,recordClient } from '#src/oidc/application-records'
import { OidcRegistry } from '#src/oidc/registry.service'
const SESSION_TTL=86400
type StoredCredential={model:string;keyHash:string;cipher:string;expiresAt:Date;consumed:boolean}
type BearerCandidates={keyHash:string;rows:Map<string,StoredCredential|undefined>}

@Injectable()
export class OidcStorage {
  private readonly secrets=new ProtocolSecrets()
  private readonly bearerCandidates=new AsyncLocalStorage<BearerCandidates>()
  /** One fresh DB snapshot for the two possible bearer models. The adapter
   * consumes each candidate at most once in this authentication invocation.
   * Provider model verification and live session/grant checks remain intact. */
  async withBearerCandidates<T>(value:string,verify:()=>Promise<T>):Promise<T>{
    const keyHash=digest(value)
    const db=this.db.client
    const rows=await db.query(db.raw.sql`
      SELECT model,cipher,expires_at::text AS expires,consumed
      FROM public.oidc_record WHERE key_hash=${keyHash} AND model IN ('AccessToken','ClientCredentials')
    `.returnsRow({model:'pg/text@1',cipher:'pg/text@1',expires:'pg/text@1',consumed:'pg/bool@1'}).build())
    const candidates:BearerCandidates={keyHash,rows:new Map([['AccessToken',undefined],['ClientCredentials',undefined]])}
    for(const row of rows)candidates.rows.set(row.model,{model:row.model,keyHash,cipher:row.cipher,expiresAt:new Date(row.expires),consumed:row.consumed})
    try{return await this.bearerCandidates.run(candidates,verify)}
    finally{candidates.rows.clear()}
  }
  constructor(private readonly db:DatabaseService,private readonly registry:OidcRegistry,private readonly audit:AuditService){}
  adapter(model:string):Adapter{
    const table=this.db.client.orm.public.OidcRecord
    const decode=(row:{cipher:string;keyHash:string;model:string;expiresAt:Date;consumed:boolean}|null|undefined)=>{
      if(!row||row.expiresAt.getTime()<=Date.now())return undefined
      const payload=this.secrets.open<AdapterPayload>(row.cipher,row.model+':'+row.keyHash)
      if(row.consumed)payload.consumed=payload.consumed??1
      return payload
    }
    return {
      find:async id=>{
        if(model==='Client')return await this.registry.find(id) as AdapterPayload|undefined
        const keyHash=digest(id),candidates=this.bearerCandidates.getStore()
        let row:StoredCredential|null|undefined
        if(candidates?.keyHash===keyHash&&candidates.rows.has(model)){
          row=candidates.rows.get(model)
          candidates.rows.delete(model)
        }else row=await table.where({model,keyHash}).first()
        if(!row)return undefined
        const value=decode(row)
        if(!value)return undefined
        if(value.sessionUid&&model!=='Session'){
          const revoked=await table.where({model:'RevokedSession',keyHash:digest(value.sessionUid)}).first()
          if(revoked&&revoked.expiresAt.getTime()>Date.now())return undefined
        }
        return value
      },
      findByUid:async uid=>decode(await table.where({model,uid}).first()),
      findByUserCode:async userCode=>decode(await table.where({model,userCode:digest(userCode)}).first()),
      upsert:async(id,payload,expiresIn)=>{
        if(model==='Client')throw new Error('Client registration is administrator controlled')
        const keyHash=digest(id)
        const expiresAt=new Date(Date.now()+Math.max(1,expiresIn??SESSION_TTL)*1000)
        const uid=payload.uid??null,sessionUid=payload.sessionUid??null
        await this.db.client.transaction(async tx=>{
          await lockStorage(tx)
          if(payload.accountId){
            const person=await tx.orm.public.Person.where({id:parseId(payload.accountId)}).first()
            if(!person||person.status!=='active')throw new errors.InvalidGrant('Person unavailable')
          }
          const clientId=recordClient(payload)
          if(clientId&&clientId!=='authsys-admin'){
            const application=await tx.orm.public.Application.where({id:parseId(clientId)}).first()
            if(!application||isDeletedApplication(application))throw new errors.InvalidGrant('Application deleted')
          }
          if(model==='Session'&&payload.authorizations){
            for(const id of Object.keys(payload.authorizations)){
              if(id==='authsys-admin')continue
              const application=await tx.orm.public.Application.where({id:parseId(id)}).first()
              if(!application||isDeletedApplication(application))delete payload.authorizations[id]
            }
          }
          const session=model==='Session'?uid:sessionUid
          if(session){
            const revoked=await tx.orm.public.OidcRecord.where({model:'RevokedSession',keyHash:digest(session)}).first()
            if(revoked&&revoked.expiresAt.getTime()>Date.now())throw new errors.InvalidGrant('Session revoked')
          }
          if(model==='AccessToken'&&payload.grantId){
            const grant=await tx.orm.public.OidcRecord.where({model:'Grant',keyHash:digest(payload.grantId)}).first()
            if(!grant||grant.expiresAt.getTime()<=Date.now())throw new errors.InvalidGrant('Grant revoked or expired')
          }
          const data={cipher:this.secrets.seal(payload,model+':'+keyHash),expiresAt,
            accountId:payload.accountId??null,clientId,grantId:payload.grantId??null,uid,sessionUid,
            userCode:payload.userCode?digest(payload.userCode):null,consumed:!!payload.consumed}
          const previous=await tx.orm.public.OidcRecord.where({model,keyHash}).first()
          if(previous)await tx.orm.public.OidcRecord.where({model,keyHash}).update({...data,consumed:previous.consumed||data.consumed})
          else await tx.orm.public.OidcRecord.create({model,keyHash,...data})
        })
      },
      consume:async id=>{
        const result=await this.db.client.execute(this.db.client.raw.sql`UPDATE public.oidc_record SET consumed=true WHERE model=${model} AND key_hash=${digest(id)} AND consumed=false AND expires_at>now()`.affectedCount().build())
        if(result.affectedRows!==1)throw new errors.InvalidGrant('Credential already used or expired')
      },
      destroy:async id=>{
        if(model==='Client')throw new Error('Client registration is administrator controlled')
        await this.db.client.execute(this.db.client.raw.sql`DELETE FROM public.oidc_record WHERE model=${model} AND key_hash=${digest(id)}`.affectedCount().build())
      },
      revokeByGrantId:async grantId=>{
        // oidc-provider invokes this per token model. A global deletion would
        // also destroy the pending Interaction during a verified account switch.
        // Explicit administrator/session revocation still deletes all artifacts.
        await this.db.client.execute(this.db.client.raw.sql`DELETE FROM public.oidc_record WHERE model=${model} AND grant_id=${grantId}`.affectedCount().build())
      },
    }
  }
  async sessions(accountId:bigint){
    serializeId(accountId)
    const rows=await this.db.client.orm.public.OidcRecord.where({model:'Session',accountId:String(accountId)}).all()
    const sessions=rows.filter(r=>r.uid&&r.expiresAt.getTime()>Date.now()).map(r=>{
      const p=this.secrets.open<AdapterPayload>(r.cipher,r.model+':'+r.keyHash)
      return {id:r.uid!,createdAt:p.iat?new Date(p.iat*1000).toISOString():null,expiresAt:r.expiresAt.toISOString(),clients:Object.keys(p.authorizations??{})}
    })
    // Resolve only clients actually present in these sessions, once per client.
    // Do not load credentials or a global application catalog into the response.
    const clientIds=[...new Set(sessions.flatMap(s=>s.clients))]
    const names=new Map<string,string>()
    for(let offset=0;offset<clientIds.length;offset+=20){
      await Promise.all(clientIds.slice(offset,offset+20).map(async clientId=>{
        let id:bigint
        try{id=clientId===CENTER_CLIENT_ID?CENTER_APP_ID:parseId(clientId)}catch{return}
        const app=await this.db.client.orm.public.Application.where({id}).first()
        if(app&&!isDeletedApplication(app))names.set(clientId,app.name)
      }))
    }
    return sessions.map(s=>({...s,clients:s.clients.map(clientId=>({clientId,name:names.get(clientId)??null}))}))
  }
  async revoke(source:OperationSource,accountId:bigint,uid?:string){
    serializeId(accountId)
    if(uid!==undefined&&(typeof uid!=='string'||uid.length>200||!uid))throw new Error('INVALID_REQUEST')
    return this.audit.mutate(source,{action:'session.revoke',resourceType:'account',resourceId:accountId},tx=>this.revokeInTransaction(tx,accountId,uid))
  }
  /** Keep only the acting administrator's independently password-authenticated
   * current session, never a federated or unknown-AMR session. */
  async revokeAfterUnbind(tx:Transaction,accountId:bigint,currentAdminUid?:string){
    await lockStorage(tx)
    const row=currentAdminUid?await tx.orm.public.OidcRecord.where({model:'Session',accountId:String(accountId),uid:currentAdminUid}).first():null
    if(row&&row.expiresAt.getTime()>Date.now()){
      const payload=this.secrets.open<AdapterPayload>(row.cipher,row.model+':'+row.keyHash)
      const grantId=payload.authorizations?.['authsys-admin']?.grantId
      const grant=grantId?await tx.orm.public.OidcRecord.where({model:'Grant',keyHash:digest(grantId)}).first():null
      if(payload.amr?.length===1&&payload.amr[0]==='pwd'&&grantId&&grant&&grant.accountId===String(accountId)&&grant.clientId==='authsys-admin'&&grant.expiresAt.getTime()>Date.now()){
        await this.revokeInTransaction(tx,accountId,undefined,{uid:currentAdminUid!,keyHash:row.keyHash,grantId})
        // Do not retain any business authorization under the preserved session.
        for(const [client,authorization] of Object.entries(payload.authorizations??{})){
          if(client==='authsys-admin')continue
          if(authorization.grantId)await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE grant_id=${authorization.grantId} OR (model='Grant' AND key_hash=${digest(authorization.grantId)})`.affectedCount().build())
          delete payload.authorizations![client]
        }
        await tx.orm.public.OidcRecord.where({model:'Session',keyHash:row.keyHash}).update({cipher:this.secrets.seal(payload,'Session:'+row.keyHash)})
        if(await tx.orm.public.OidcRecord.where({model:'Grant',keyHash:digest(grantId)}).first())return false
      }
    }
    await this.revokeInTransaction(tx,accountId)
    return true
  }
  async revokeInTransaction(tx:Transaction,accountId:bigint,uid?:string,keep?:{uid:string;keyHash:string;grantId:string}){
      await lockStorage(tx)
      const rows=await tx.orm.public.OidcRecord.where({model:'Session',accountId:String(accountId)}).all()
      const sessions=rows.filter(r=>r.uid&&r.uid!==keep?.uid&&(uid===undefined||r.uid===uid))
      if(uid!==undefined&&!sessions.length)throw new Error('NOT_FOUND')
      for(const row of sessions){
        const sessionUid=row.uid!,keyHash=digest(sessionUid)
        const data={model:'RevokedSession',keyHash,cipher:this.secrets.seal({},'RevokedSession:'+keyHash),expiresAt:new Date(Date.now()+SESSION_TTL*1000),accountId:String(accountId),consumed:false}
        if(!await tx.orm.public.OidcRecord.where({model:'RevokedSession',keyHash}).first())await tx.orm.public.OidcRecord.create(data)
        const payload=this.secrets.open<AdapterPayload>(row.cipher,row.model+':'+row.keyHash)
        for(const grant of Object.values(payload.authorizations??{}))if(grant.grantId)await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE grant_id=${grant.grantId} OR (model='Grant' AND key_hash=${digest(grant.grantId)})`.affectedCount().build())
        await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE session_uid=${sessionUid} OR (model='Session' AND key_hash=${row.keyHash})`.affectedCount().build())
      }
      if(uid===undefined){
        if(keep)await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE account_id=${String(accountId)} AND model<>'RevokedSession' AND NOT (model='Session' AND key_hash=${keep.keyHash}) AND NOT (model='Grant' AND key_hash=${digest(keep.grantId)}) AND NOT (COALESCE(grant_id,'')=${keep.grantId} AND COALESCE(session_uid,'')=${keep.uid} AND COALESCE(client_id,'')='authsys-admin')`.affectedCount().build())
        else await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE account_id=${String(accountId)} AND model<>'RevokedSession'`.affectedCount().build())
      }
      return sessions.length
  }
  async rotateEncryption(){
    return this.db.client.transaction(async tx=>{
      await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,3)`.returnsRow({locked:'pg/int4@1'}).build())
      await lockStorage(tx)
      let count=0
      const setting=await tx.orm.public.RegistrationSettings.where({id:1}).first()
      if(setting){
        const cipher=this.secrets.rotate(setting.defaultPasswordCipher,'registration-default-password')
        if(cipher!==setting.defaultPasswordCipher){await tx.orm.public.RegistrationSettings.where({id:1}).update({defaultPasswordCipher:cipher});count++}
      }
      for(const row of await tx.orm.public.OidcClientConfig.all()){
        const secretCipher=row.secretCipher?this.secrets.rotate(row.secretCipher,'client:'+row.appId):null
        if(secretCipher!==row.secretCipher){await tx.orm.public.OidcClientConfig.where({appId:row.appId}).update({secretCipher});count++}
      }
      for(const row of await tx.orm.public.AuthProvider.all()){
        const secretCipher=this.secrets.rotate(row.secretCipher,'auth-provider:'+row.id)
        if(secretCipher!==row.secretCipher){await tx.orm.public.AuthProvider.where({id:row.id}).update({secretCipher});count++}
      }
      for(const row of await tx.orm.public.OidcRecord.all()){
        const cipher=this.secrets.rotate(row.cipher,row.model+':'+row.keyHash)
        if(cipher!==row.cipher){await tx.orm.public.OidcRecord.where({model:row.model,keyHash:row.keyHash}).update({cipher});count++}
      }
      return count
    })
  }
  /** Remove credentials from the withdrawn dual-token design, without
   * deleting SSO sessions, grants, or still-valid access tokens. */
  async purgeUnsupportedRefreshTokens(){
    await this.db.client.transaction(async tx=>{
      await lockStorage(tx)
      await tx.execute(tx.raw.sql`DELETE FROM public.oidc_record WHERE model='RefreshToken'`.affectedCount().build())
    })
  }
  async cleanup(){await this.db.client.execute(this.db.client.raw.sql`DELETE FROM public.oidc_record WHERE expires_at<now()`.affectedCount().build())}
}
