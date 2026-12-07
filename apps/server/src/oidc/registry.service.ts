import {CENTER_APP_ID,CENTER_CLIENT_ID} from '#src/access/center-application'
import { Injectable } from '@nestjs/common'
import { randomBytes } from 'node:crypto'
import type { ClientMetadata } from 'oidc-provider'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService } from '#src/common/audit.service'
import type { OperationSource } from '#src/common/operation-source'
import { serializeId,parseId } from '#src/common/id'
import { isDeletedApplication } from '#src/access/application-lifecycle'
import {permitsChannel,channelState} from '#src/access/channel-policy'
import { lockAccess } from '#src/access/lock'
import { ProtocolSecrets } from '#src/oidc/secrets'
import { WECOM_WORKBENCH_GRANT } from '#src/oidc/mini-grant'
import {AccessError} from '#src/common/errors'
import {revokeApplicationRecords} from '#src/oidc/application-records'
import {publicOrigins} from '#src/oidc/proxy'
import {authenticationRegistry} from '#src/authentication/registry'
export const ADMIN_CLIENT=CENTER_CLIENT_ID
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
    if(appId===CENTER_APP_ID)throw new AccessError('FORBIDDEN')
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
    if(appId===CENTER_APP_ID)return {clientId:ADMIN_CLIENT,mode:'public',redirectUris:[publicOrigins().adminOrigin+'/callback'],hasSecret:false}
    const row=await this.db.client.orm.public.OidcClientConfig.where({appId}).first()
    return row?{clientId:String(appId),mode:row.mode,redirectUris:row.redirectUris,hasSecret:!!row.secretCipher}:null
  }
  /** Configuration summary only, not a claim of upstream availability or user admission.
   * Never decrypt client credentials or return platform configuration. */
  async displaySummary(app:{id:string;status:string;registrationPolicy:string;authConfig:unknown;updatedAt:string}){
    const appId=parseId(app.id)
    if(appId===CENTER_APP_ID)return {protocols:['oidc'],configurationReady:true,clientMode:'public',updatedAt:app.updatedAt}
    const row=await this.db.client.orm.public.OidcClientConfig.where({appId}).first()
    const {policy,available}=await channelState(this.db.client,{...app,id:appId})
    const enabled=policy.login.filter(channel=>available.includes(channel))
    const secure=new URL(publicOrigins().issuer).protocol==='https:'
    const redirects=row?redirectUris(row.redirectUris as string[]):[]
    const usableClient=!!row&&(row.mode==='public'||!!row.secretCipher)
    const protocols:string[]=[]
    if(usableClient&&redirects.length&&enabled.some(id=>{const descriptor=authenticationRegistry.channel(id);return descriptor?.browser&&(!descriptor.providerKind||secure)}))protocols.push('oidc')
    for(const grant of authenticationRegistry.grants()){
      if(!usableClient||row?.mode!==grant.clientMode||!enabled.includes(grant.channel))continue
      if(grant.type===WECOM_WORKBENCH_GRANT&&(!secure||!redirects.some(uri=>new URL(uri).protocol==='https:')))continue
      protocols.push(grant.channel)
    }
    return {protocols,configurationReady:protocols.length>0,clientMode:row?.mode??null,
      updatedAt:row&&row.updatedAt.getTime()>Date.parse(app.updatedAt)?row.updatedAt.toISOString():app.updatedAt}
  }
  /** Business-initiated OIDC workbench login depends on the protocol client,
   * channel and exact HTTPS callback. */
  async workbenchAuthorization(id:bigint,redirectUri?:string){
    if(new URL(publicOrigins().issuer).protocol!=='https:')return false
    if(id===CENTER_APP_ID){
      const app=await this.db.client.orm.public.Application.where({id}).first()
      return !!app&&await permitsChannel(this.db.client,app,'wecom_workbench','login')&&(redirectUri===undefined||redirectUri===publicOrigins().adminOrigin+'/callback')
    }
    const client=await this.find(String(id))
    if(!client||client.token_endpoint_auth_method!=='client_secret_basic'||!client.grant_types?.includes(WECOM_WORKBENCH_GRANT))return false
    const redirects=(client.redirect_uris??[]).filter(raw=>new URL(raw).protocol==='https:')
    return redirectUri===undefined?redirects.length>0:redirects.includes(redirectUri)
  }
  async find(id:string):Promise<ClientMetadata|undefined>{
    let appId:bigint
    try{appId=parseId(id)}catch{return undefined}
    if(appId===CENTER_APP_ID)return undefined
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
    const grants=[]
    for(const grant of authenticationRegistry.grants()){
      if(grant.clientMode===row.mode&&providers.some(p=>p.kind===authenticationRegistry.channel(grant.channel)?.providerKind)&&await permitsChannel(this.db.client,app,grant.channel,'login'))grants.push(grant.type)
    }
    if(!confidential&&!redirect_uris.length&&!grants.length)return undefined
    return {client_id:id,client_name:app.name,redirect_uris,
      grant_types:[...(redirect_uris.length?['authorization_code' as const]:[]),...(confidential?['client_credentials' as const]:[]),...grants] as ClientMetadata['grant_types'],
      response_types:redirect_uris.length?['code']:[],
      token_endpoint_auth_method:confidential?'client_secret_basic':'none',
      ...(confidential?{client_secret:this.secrets.open<string>(row.secretCipher!,'client:'+id)}:{}),
      application_type:'web',scope:'openid profile'}
  }
}
