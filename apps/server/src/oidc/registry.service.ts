import { Injectable } from '@nestjs/common'
import { randomBytes } from 'node:crypto'
import type { ClientMetadata } from 'oidc-provider'
import { DatabaseService } from '../prisma/database.module.js'
import { AuditService } from '../common/audit.service.js'
import type { OperationSource } from '../common/operation-source.js'
import { serializeId,parseId } from '../common/id.js'
import { isDeletedApplication } from '../access/application-lifecycle.js'
import {permitsChannel} from '../access/channel-policy.js'
import { lockAccess } from '../access/lock.js'
import { ProtocolSecrets } from './secrets.js'
import { MINI_GRANT,WECOM_WORKBENCH_GRANT } from './mini-grant.js'
import { AccessError } from '../access/access.service.js'
import {revokeApplicationRecords} from './application-records.js'
import {publicOrigins} from './proxy.js'
export const ADMIN_CLIENT='authsys-admin'
function redirectUris(input:string[]){
  if(!Array.isArray(input)||input.length>20||new Set(input).size!==input.length)throw new AccessError('INVALID_REDIRECT_URI')
  return input.map(raw=>{
    let u:URL
    try{u=new URL(raw)}catch{throw new AccessError('INVALID_REDIRECT_URI')}
    if(typeof raw!=='string'||raw.length>2048||u.username||u.password||u.hash||raw.includes('*')||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname))))throw new AccessError('INVALID_REDIRECT_URI')
    return raw
  })
}
@Injectable()
export class OidcRegistry {
  private readonly secrets=new ProtocolSecrets()
  constructor(private readonly db:DatabaseService,private readonly audit:AuditService){}
  async configure(source:OperationSource,appId:bigint,input:{mode:'public'|'confidential';redirectUris:string[]}){
    serializeId(appId)
    const redirects=redirectUris(input.redirectUris)
    if(!['public','confidential'].includes(input.mode))throw new AccessError('INVALID_CLIENT_MODE')
    return this.audit.mutate(source,{action:'application.oidc.configure',resourceType:'application',resourceId:appId},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||isDeletedApplication(app))throw new AccessError('NOT_FOUND')
      const old=await tx.orm.public.OidcClientConfig.where({appId}).first()
      const secret=input.mode==='confidential'&&!old?.secretCipher?randomBytes(32).toString('base64url'):null
      const config={mode:input.mode,redirectUris:redirects,secretCipher:input.mode==='confidential'?(secret?this.secrets.seal(secret,'client:'+appId):old!.secretCipher):null,updatedAt:new Date()}
      if(old){
        // Changing client type or redirect allowlist invalidates pending protocol grants,
        // but never rotates an existing confidential secret on ordinary saves.
        if(old.mode!==input.mode||JSON.stringify(old.redirectUris)!==JSON.stringify(redirects)){
          await revokeApplicationRecords(tx,String(appId))
        }
        await tx.orm.public.OidcClientConfig.where({appId}).update(config)
      }else await tx.orm.public.OidcClientConfig.create({appId,...config})
      return {clientId:String(appId),mode:input.mode,redirectUris:redirects,clientSecret:secret}
    })
  }
  async revealSecret(source:OperationSource,appId:bigint){
    return this.audit.mutate(source,{action:'application.secret.reveal',resourceType:'application',resourceId:appId},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||isDeletedApplication(app))throw new AccessError('NOT_FOUND')
      const config=await tx.orm.public.OidcClientConfig.where({appId}).first()
      if(config?.mode!=='confidential'||!config.secretCipher)throw new AccessError('INVALID_CLIENT_MODE')
      return {secret:this.secrets.open<string>(config.secretCipher,'client:'+appId)}
    })
  }
  async rotateSecret(source:OperationSource,appId:bigint,confirmName:unknown){
    return this.audit.mutate(source,{action:'application.secret.rotate',resourceType:'application',resourceId:appId},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||isDeletedApplication(app))throw new AccessError('NOT_FOUND')
      if(confirmName!==app.name)throw new AccessError('INVALID_REQUEST')
      const config=await tx.orm.public.OidcClientConfig.where({appId}).first()
      if(config?.mode!=='confidential'||!config.secretCipher)throw new AccessError('INVALID_CLIENT_MODE')
      const secret=randomBytes(32).toString('base64url')
      await revokeApplicationRecords(tx,String(appId))
      await tx.orm.public.OidcClientConfig.where({appId}).update({secretCipher:this.secrets.seal(secret,'client:'+appId),updatedAt:new Date()})
      return {secret}
    })
  }
  async get(appId:bigint){
    const row=await this.db.client.orm.public.OidcClientConfig.where({appId}).first()
    return row?{clientId:String(appId),mode:row.mode,redirectUris:row.redirectUris,hasSecret:!!row.secretCipher}:null
  }
  /** Business-initiated OIDC workbench login depends on the protocol client,
   * channel and exact HTTPS callback, never on an optional entry trampoline. */
  async workbenchAuthorization(id:bigint,redirectUri?:string){
    if(new URL(publicOrigins().issuer).protocol!=='https:')return false
    const client=await this.find(String(id))
    if(!client||client.token_endpoint_auth_method!=='client_secret_basic'||!client.grant_types?.includes(WECOM_WORKBENCH_GRANT))return false
    const redirects=(client.redirect_uris??[]).filter(raw=>new URL(raw).protocol==='https:')
    return redirectUri===undefined?redirects.length>0:redirects.includes(redirectUri)
  }
  /** Optional legacy center entry: only its own registered HTTPS destination
   * needs a same-origin registered callback. Direct authorization is independent. */
  async hostedWorkbench(id:bigint,redirectUri?:string){
    const app=await this.db.client.orm.public.Application.where({id}).first()
    const uri=(app?.authConfig as {workbenchLoginUri?:string}|undefined)?.workbenchLoginUri
    if(!uri||!await this.workbenchAuthorization(id,redirectUri))return null
    const client=await this.find(String(id))
    if(!client)return null
    const login=new URL(uri)
    const redirects=(client.redirect_uris??[]).filter(raw=>new URL(raw).origin===login.origin&&new URL(raw).protocol==='https:')
    if(login.protocol!=='https:'||login.username||login.password||login.search||login.hash||!redirects.length||(redirectUri!==undefined&&!redirects.includes(redirectUri)))return null
    return {loginUri:login.href,entryUrl:publicOrigins().issuer+'/wecom/workbench/entry?client_id='+id}
  }
  async find(id:string):Promise<ClientMetadata|undefined>{
    let appId:bigint
    try{appId=parseId(id)}catch{return undefined}
    const app=await this.db.client.orm.public.Application.where({id:appId}).first()
    if(app?.status!=='active')return undefined
    const row=await this.db.client.orm.public.OidcClientConfig.where({appId}).first()
    if(!row)return undefined
    const redirect_uris=redirectUris(row.redirectUris as string[])
    const confidential=row.mode==='confidential'
    if(confidential&&!row.secretCipher)return undefined
    const providers=[]
    for(const link of await this.db.client.orm.public.ApplicationAuthProvider.where({appId}).all()){
      const provider=await this.db.client.orm.public.AuthProvider.where({id:link.providerId}).first()
      if(provider?.enabled)providers.push(provider)
    }
    const mini=!confidential&&providers.some(p=>p.kind==='wechat_mini')&&await permitsChannel(this.db.client,app,'wechat_mini','login')
    const workbench=confidential&&providers.some(p=>p.kind==='wecom_web')&&await permitsChannel(this.db.client,app,'wecom_workbench','login')
    if(!confidential&&!redirect_uris.length&&!mini)return undefined
    return {client_id:id,client_name:app.name,redirect_uris,
      grant_types:[...(redirect_uris.length?['authorization_code' as const]:[]),...(confidential?['client_credentials' as const]:[]),...(mini?[MINI_GRANT]:[]),...(workbench?[WECOM_WORKBENCH_GRANT]:[])] as ClientMetadata['grant_types'],
      response_types:redirect_uris.length?['code']:[],
      token_endpoint_auth_method:confidential?'client_secret_basic':'none',
      ...(confidential?{client_secret:this.secrets.open<string>(row.secretCipher!,'client:'+id)}:{}),
      application_type:'web',scope:'openid profile'}
  }
}
