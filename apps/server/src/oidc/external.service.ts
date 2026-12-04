import {Injectable} from '@nestjs/common'
import {DatabaseService} from '#src/prisma/database.module'
import {AuditService,type Transaction} from '#src/common/audit.service'
import {OperationSource} from '#src/common/operation-source'
import {serializeId} from '#src/common/id'
import {lockAccess} from '#src/access/lock'
import {ProtocolSecrets,digest,portalProviderStamp} from '#src/oidc/secrets'
import {SnowflakeService} from '#src/common/snowflake.service'
import {AccessError} from '#src/common/errors'
import {revokeApplicationRecords} from '#src/oidc/application-records'

import {authenticationRegistry} from '#src/authentication/registry'
import {text} from '#src/authentication/adapters/shared'
import type {ProviderConfig} from '#src/authentication/contracts'
export const PROVIDERS=authenticationRegistry.kinds()
export type ProviderKind=string
const configOf=(value:ProviderConfig)=>authenticationRegistry.validate(value)
/** Stable test/service entry points; dispatch to the registered adapter. */
export function exchangeExternal(config:ProviderConfig,code:string,transport:typeof fetch=fetch){
  return authenticationRegistry.verify(config,code,transport)
}
export async function exchangeVerifiedPhone(config:ProviderConfig,code:string,transport:typeof fetch=fetch){
  const adapter=authenticationRegistry.require(config.kind)
  if(!adapter.verifyPhone)throw new AccessError('INVALID_CONFIG')
  return adapter.verifyPhone(configOf(config),code,transport)
}
type StoredCredentials=string|{secret:string;options:Record<string,string>}
@Injectable()
export class ExternalLoginService{
  private readonly secrets=new ProtocolSecrets()
  constructor(private readonly db:DatabaseService,private readonly audit:AuditService,private readonly ids:SnowflakeService){}
  private credentials(row:{id:bigint;secretCipher:string}){
    const stored=this.secrets.open<StoredCredentials>(row.secretCipher,'auth-provider:'+row.id)
    return typeof stored==='string'?{secret:stored,options:{}}:stored
  }
  private config(row:{id:bigint;kind:string;appId:string;agentId:string|null;unionScope:string|null;secretCipher:string}){
    return configOf({kind:row.kind,appId:row.appId,agentId:row.agentId,unionScope:row.unionScope,...this.credentials(row)})
  }
  private seal(id:bigint,config:ProviderConfig){
    return this.secrets.seal(config.options&&Object.keys(config.options).length?{secret:config.secret,options:config.options}:config.secret,'auth-provider:'+id)
  }
  private dto(row:{id:bigint;name:string;kind:string;appId:string;agentId:string|null;unionScope:string|null;enabled:boolean;secretCipher:string}){
    const descriptor=authenticationRegistry.require(row.kind)
    const options=this.credentials(row).options
    const publicOptions=Object.fromEntries(descriptor.fields.filter(f=>!f.secret&&Object.hasOwn(options,f.key)).map(f=>[f.key,options[f.key]]))
    return {id:String(row.id),name:row.name,kind:row.kind,appId:row.appId,agentId:row.agentId,unionScope:row.unionScope,enabled:row.enabled,options:publicOptions}
  }
  async catalog(){
    const rows=await this.db.client.orm.public.AuthProvider.orderBy(r=>r.id.asc()).all()
    const links=await this.db.client.orm.public.ApplicationAuthProvider.all()
    return rows.map(row=>({...this.dto(row),applicationIds:links.filter(l=>l.providerId===row.id).map(l=>String(l.appId))}))
  }
  /** Explicit privileged disclosure; audit commits before any plaintext is returned. */
  async revealSecret(source:OperationSource,id:bigint){
    return this.audit.mutate(source,{action:'auth_provider.secret.reveal',resourceType:'auth_provider',resourceId:id},async tx=>{
      await lockAccess(tx)
      const row=await tx.orm.public.AuthProvider.where({id}).first()
      if(!row)throw new AccessError('NOT_FOUND')
      return {secret:this.credentials(row).secret}
    })
  }
  private name(value:unknown){if(typeof value!=='string'||!value.trim()||value.trim().length>100)throw new AccessError('INVALID_NAME');return value.trim()}
  async create(source:OperationSource,input:{name:unknown;kind:ProviderKind;appId:string;agentId?:string|null;secret:string;unionScope?:string|null;options?:Record<string,string>}){
    const name=this.name(input.name),config=configOf(input),id=await this.ids.next()
    return this.audit.mutate(source,{action:'auth_provider.create',resourceType:'auth_provider',resourceId:id},async tx=>{
      await lockAccess(tx)
      const now=new Date()
      const row=await tx.orm.public.AuthProvider.create({id,name,kind:config.kind,appId:config.appId,agentId:config.agentId??null,unionScope:config.unionScope??null,secretCipher:this.seal(id,config),enabled:true,createdAt:now,updatedAt:now})
      return this.dto(row)
    })
  }
  async update(source:OperationSource,id:bigint,input:{name?:unknown;enabled?:unknown;secret?:unknown;kind?:unknown;appId?:unknown;agentId?:unknown;unionScope?:unknown;options?:unknown;confirmReconfigure?:unknown}){
    const name=input.name===undefined?undefined:this.name(input.name)
    if(input.enabled!==undefined&&typeof input.enabled!=='boolean')throw new AccessError('INVALID_REQUEST')
    if(input.confirmReconfigure!==undefined&&typeof input.confirmReconfigure!=='boolean')throw new AccessError('INVALID_REQUEST')
    const secret=input.secret===undefined?undefined:text(input.secret)
    await this.audit.mutate(source,{action:'auth_provider.update',resourceType:'auth_provider',resourceId:id},async tx=>{
      await lockAccess(tx)
      const row=await tx.orm.public.AuthProvider.where({id}).first()
      if(!row)throw new AccessError('NOT_FOUND')
      const kind=input.kind===undefined?row.kind:input.kind
      const appId=input.appId===undefined?row.appId:input.appId
      if(typeof kind!=='string')throw new AccessError('INVALID_CONFIG')
      const descriptor=authenticationRegistry.require(kind),old=this.credentials(row)
      const namespaceChanged=kind!==row.kind||appId!==row.appId
      const agentId=input.agentId===undefined?(descriptor.fields.some(f=>f.key==='agentId')?row.agentId:null):input.agentId
      const scope=input.unionScope===undefined?(namespaceChanged?null:row.unionScope):input.unionScope
      if(input.options!==undefined&&(!input.options||typeof input.options!=='object'||Array.isArray(input.options)))throw new AccessError('INVALID_CONFIG')
      const options={...(namespaceChanged?{}:old.options),...(input.options as Record<string,string>|undefined)}
      if(namespaceChanged&&secret===undefined)throw new AccessError('PROVIDER_SECRET_REQUIRED')
      const config=configOf({kind,appId:appId as string,agentId:agentId as string|null,unionScope:scope as string|null,secret:secret??old.secret,options})
      const reconfigured=namespaceChanged||(config.agentId??null)!==row.agentId||(config.unionScope??null)!==row.unionScope||JSON.stringify(config.options??{})!==JSON.stringify(old.options)
      if(reconfigured&&input.confirmReconfigure!==true)throw new AccessError('PROVIDER_RECONFIGURE_CONFIRMATION')
      if(reconfigured){
        const links=await tx.orm.public.ApplicationAuthProvider.where({providerId:id}).all()
        for(const link of links){
          for(const other of await tx.orm.public.ApplicationAuthProvider.where({appId:link.appId}).all()){
            if(other.providerId!==id&&(await tx.orm.public.AuthProvider.where({id:other.providerId}).first())?.kind===config.kind)throw new AccessError('PROVIDER_CHANNEL_CONFLICT')
          }
        }
        // Old automatic memberships are not proof of access to a replacement
        // platform application. Preserve other channels and explicit exceptions.
        // Do not rewrite or delete LoginIdentity: its namespace is immutable.
        for(const link of links){
          for(const channel of authenticationRegistry.channelsFor(row.kind))await tx.execute(tx.raw.sql`DELETE FROM public.application_auto_grant WHERE app_id=${link.appId} AND source IN (${channel.id},${'registration:'+channel.id})`.affectedCount().build())
          await revokeApplicationRecords(tx,String(link.appId))
        }
      }
      if(!reconfigured&&(name===undefined||name===row.name)&&(input.enabled===undefined||input.enabled===row.enabled)&&secret===undefined)return
      await tx.orm.public.AuthProvider.where({id}).update({
        ...name===undefined?{}:{name},...input.enabled===undefined?{}:{enabled:input.enabled as boolean},
        kind:config.kind,appId:config.appId,agentId:config.agentId??null,unionScope:config.unionScope??null,
        ...secret===undefined&&!reconfigured?{}:{secretCipher:this.seal(id,config)},updatedAt:new Date()
      })
    })
  }
  async remove(source:OperationSource,id:bigint){
    await this.audit.mutate(source,{action:'auth_provider.remove',resourceType:'auth_provider',resourceId:id},async tx=>{
      await lockAccess(tx)
      const row=await tx.orm.public.AuthProvider.where({id}).first()
      if(!row)throw new AccessError('NOT_FOUND')
      if(row.enabled)throw new AccessError('DELETE_REQUIRES_DISABLED')
      if(await tx.orm.public.ApplicationAuthProvider.where({providerId:id}).first())throw new AccessError('REFERENCE_CONFLICT')
      await tx.orm.public.AuthProvider.where({id}).delete()
    })
  }
  async list(appId:bigint){
    const links=await this.db.client.orm.public.ApplicationAuthProvider.where({appId}).all()
    const result=[]
    for(const link of links){const row=await this.db.client.orm.public.AuthProvider.where({id:link.providerId}).first();if(row)result.push(this.dto(row))}
    return result
  }
  private async link(tx:Transaction,appId:bigint,providerId:bigint){
    const row=await tx.orm.public.AuthProvider.where({id:providerId}).first()
    if(!row)throw new AccessError('NOT_FOUND')
    const links=await tx.orm.public.ApplicationAuthProvider.where({appId}).all()
    if(links.some(l=>l.providerId===providerId))return
    if(!row.enabled)throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    for(const l of links){
      if((await tx.orm.public.AuthProvider.where({id:l.providerId}).first())?.kind===row.kind)throw new AccessError('PROVIDER_CHANNEL_CONFLICT')
    }
    await tx.orm.public.ApplicationAuthProvider.create({appId,providerId,createdAt:new Date()})
  }
  async associate(source:OperationSource,appId:bigint,providerId:bigint,allowed:boolean){
    if(typeof allowed!=='boolean')throw new AccessError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'application.auth_provider.associate',resourceType:'application',resourceId:appId,relatedResourceId:providerId},async tx=>{
      await lockAccess(tx)
      if(!await tx.orm.public.OidcClientConfig.where({appId}).first())throw new AccessError('NOT_FOUND')
      if(allowed)await this.link(tx,appId,providerId)
      else if(await tx.orm.public.ApplicationAuthProvider.where({appId,providerId}).first())await tx.orm.public.ApplicationAuthProvider.where({appId,providerId}).delete()
    })
  }
  /** One-time encrypted legacy import. Idempotent; commit all links before clearing old ciphertext. */
  async migrateLegacy(){
    const candidates=await this.db.client.orm.public.OidcClientConfig.all()
    if(!candidates.some(r=>r.providersCipher))return 0
    return this.audit.mutate(OperationSource.system(),{action:'auth_provider.migrate',resourceType:'auth_provider'},async tx=>{
      await lockAccess(tx)
      let count=0
      for(const old of await tx.orm.public.OidcClientConfig.all()){
        if(!old.providersCipher)continue
        const configs=this.secrets.open<ProviderConfig[]>(old.providersCipher,'providers:'+old.appId)
        if(!Array.isArray(configs)||new Set(configs.map(c=>c.kind)).size!==configs.length)throw new Error('Invalid legacy provider configuration')
        const app=await tx.orm.public.Application.where({id:old.appId}).first()
        if(!app)throw new Error('Missing legacy application')
        for(const raw of configs){
          const config=configOf(raw)
          const matches=await tx.orm.public.AuthProvider.where({kind:config.kind,appId:config.appId,agentId:config.agentId??null}).all()
          let row=matches.find(r=>r.enabled&&this.credentials(r).secret===config.secret)
          if(!row){
            const id=await this.ids.next(),now=new Date()
            row=await tx.orm.public.AuthProvider.create({id,name:(app.name+' · '+config.kind).slice(0,100),kind:config.kind,appId:config.appId,agentId:config.agentId??null,unionScope:null,secretCipher:this.secrets.seal(config.secret,'auth-provider:'+id),enabled:true,createdAt:now,updatedAt:now})
          }
          await this.link(tx,old.appId,row.id);count++
        }
        await tx.orm.public.OidcClientConfig.where({appId:old.appId}).update({providersCipher:null})
      }
      return count
    })
  }
  private async binding(appId:bigint,kind:ProviderKind){
    serializeId(appId)
    if((await this.db.client.orm.public.Application.where({id:appId}).first())?.status!=='active')throw new AccessError('FORBIDDEN')
    const links=await this.db.client.orm.public.ApplicationAuthProvider.where({appId}).all()
    for(const l of links){
      const row=await this.db.client.orm.public.AuthProvider.where({id:l.providerId}).first()
      if(row?.enabled&&row.kind===kind)return {...row,linkedAt:l.createdAt}
    }
    throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
  }
  async bindingStamp(appId:bigint,kind:ProviderKind){
    const row=await this.binding(appId,kind)
    return digest(row.id+':'+row.linkedAt.toISOString()+':'+row.updatedAt.toISOString()+':'+row.secretCipher)
  }
  async requireBinding(appId:bigint,kind:ProviderKind,stamp:string){
    if(await this.bindingStamp(appId,kind)!==stamp)throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
  }
  async verify(appId:bigint,kind:ProviderKind,code:string){
    const row=await this.binding(appId,kind),stamp=digest(row.id+':'+row.linkedAt.toISOString()+':'+row.updatedAt.toISOString()+':'+row.secretCipher)
    const identity=await exchangeExternal(this.config(row),code)
    await this.requireBinding(appId,kind,stamp)
    return identity
  }
  async verifyPhone(appId:bigint,kind:string,code:string,stamp:string){
    const row=await this.binding(appId,kind)
    await this.requireBinding(appId,kind,stamp)
    const phone=await exchangeVerifiedPhone(this.config(row),code)
    await this.requireBinding(appId,kind,stamp)
    return phone
  }
  /** Center-owned sign-in only. An enabled web provider can verify an
   * already-bound global identity without borrowing any app admission. */
  async portalProviders(){
    return (await this.db.client.orm.public.AuthProvider.orderBy(r=>r.id.asc()).all()).filter(row=>row.enabled&&authenticationRegistry.browser(row.kind)).map(row=>this.dto(row))
  }
  private async portalBinding(id:bigint){
    const row=await this.db.client.orm.public.AuthProvider.where({id}).first()
    if(!row?.enabled||!authenticationRegistry.browser(row.kind))throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    return row
  }
  async portalStamp(id:bigint){return portalProviderStamp(await this.portalBinding(id))}
  async requirePortalBinding(id:bigint,stamp:string){
    if(await this.portalStamp(id)!==stamp)throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
  }
  async verifyPortal(id:bigint,code:string){
    const row=await this.portalBinding(id),stamp=portalProviderStamp(row)
    const identity=await exchangeExternal(this.config(row),code)
    await this.requirePortalBinding(id,stamp)
    return identity
  }
  async portalAuthorizationUrl(id:bigint,callback:string,state:string){
    const row=await this.portalBinding(id)
    return authenticationRegistry.begin(row.kind,this.config(row),callback,state)
  }
  async authorizationUrl(appId:bigint,kind:ProviderKind,callback:string,state:string,workbench=false){
    const row=await this.binding(appId,kind)
    return authenticationRegistry.begin(kind,this.config(row),callback,state,workbench?'wecom_workbench':kind)
  }
}
