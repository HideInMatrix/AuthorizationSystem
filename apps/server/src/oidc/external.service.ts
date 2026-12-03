import {Injectable} from '@nestjs/common'
import {DatabaseService} from '../prisma/database.module.js'
import {AuditService,type Transaction} from '../common/audit.service.js'
import {OperationSource} from '../common/operation-source.js'
import {serializeId} from '../common/id.js'
import {lockAccess} from '../access/lock.js'
import {ProtocolSecrets,digest,portalProviderStamp} from './secrets.js'
import {SnowflakeService} from '../common/snowflake.service.js'
import {AccessError} from '../access/access.service.js'
import {normalizePhone} from '../account/email.js'
import {revokeApplicationRecords} from './application-records.js'

export const PROVIDERS=['wechat_web','wechat_mini','wecom_web'] as const
export type ProviderKind=typeof PROVIDERS[number]
type ProviderConfig={kind:ProviderKind;appId:string;secret:string;agentId?:string}
type ProviderIdentity={provider:string;namespace:string;subject:string;unionId?:string;unionScope?:string}
function text(input:unknown,max=512){if(typeof input!=='string'||!input||input.length>max||input.includes('\u0000'))throw new AccessError('INVALID_REQUEST');return input}
function configOf(value:ProviderConfig):ProviderConfig {
  if(!value||!PROVIDERS.includes(value.kind)||typeof value.appId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(value.appId))throw new AccessError('INVALID_CONFIG')
  const secret=text(value.secret)
  if(value.kind==='wecom_web'&&(typeof value.agentId!=='string'||!/^\d{1,15}$/.test(value.agentId)))throw new AccessError('INVALID_CONFIG')
  return {kind:value.kind,appId:value.appId,secret,...(value.kind==='wecom_web'?{agentId:value.agentId}:{})}
}
async function request(endpoint:string,params:Record<string,string>,transport:typeof fetch){
  const url=new URL(endpoint);url.search=new URLSearchParams(params).toString()
  try{
    const response=await transport(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}})
    if(!response.ok)throw new Error('upstream')
    const result=await response.json() as Record<string,unknown>
    if(!result||typeof result!=='object'||Array.isArray(result)||(result.errcode!==undefined&&result.errcode!==0))throw new Error('upstream')
    return result
  }catch{throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')}
}
/** Code exchange is server-to-server, with fixed endpoints; no caller-supplied identity or URL. */
export async function exchangeExternal(config:ProviderConfig,code:string,transport:typeof fetch=fetch):Promise<ProviderIdentity>{
  config=configOf(config);text(code)
  if(config.kind==='wecom_web'){
    const token=await request('https://qyapi.weixin.qq.com/cgi-bin/gettoken',{corpid:config.appId,corpsecret:config.secret},transport)
    const response=await request('https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo',{access_token:text(token.access_token,4096),code},transport)
    const subject=response.userid??response.UserId
    // Only internal enterprise members; do not treat visitor OpenId as employee identity.
    if(typeof subject!=='string'||!subject||subject.length>512)throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')
    return {provider:'wecom',namespace:config.appId,subject}
  }
  const response=config.kind==='wechat_mini'
    ?await request('https://api.weixin.qq.com/sns/jscode2session',{appid:config.appId,secret:config.secret,js_code:code,grant_type:'authorization_code'},transport)
    :await request('https://api.weixin.qq.com/sns/oauth2/access_token',{appid:config.appId,secret:config.secret,code,grant_type:'authorization_code'},transport)
  const subject=response.openid
  if(typeof subject!=='string'||!subject||subject.length>512)throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')
  // Only the upstream response can supply UnionID; scope is configured server-side.
  return {provider:'wechat',namespace:config.appId,subject,...(typeof response.unionid==='string'&&response.unionid.length>0&&response.unionid.length<=512?{unionId:response.unionid}:{})}
}
function unionScope(value:unknown,kind:ProviderKind):string|null{
  if(value===undefined||value===null||value==='')return null
  if(kind==='wecom_web'||typeof value!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(value))throw new AccessError('INVALID_CONFIG')
  return value
}
export async function exchangeMiniPhone(config:ProviderConfig,code:string,transport:typeof fetch=fetch){
  if(config.kind!=='wechat_mini')throw new AccessError('INVALID_CONFIG')
  text(code)
  const token=await request('https://api.weixin.qq.com/cgi-bin/token',{grant_type:'client_credential',appid:config.appId,secret:config.secret},transport)
  const url=new URL('https://api.weixin.qq.com/wxa/business/getuserphonenumber')
  url.searchParams.set('access_token',text(token.access_token,4096))
  try{
    const res=await transport(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({code})})
    const body=await res.json() as {errcode?:number;phone_info?:{purePhoneNumber?:string;countryCode?:string;watermark?:{appid?:string;timestamp?:number}}}
    const info=body.phone_info
    if(!res.ok||body.errcode!==0||!info||info.watermark?.appid!==config.appId||typeof info.purePhoneNumber!=='string'||typeof info.countryCode!=='string'||!/^\d+$/.test(info.purePhoneNumber)||!/^\d+$/.test(info.countryCode))throw new Error('Invalid phone proof')
    const phone=normalizePhone('+'+info.countryCode+info.purePhoneNumber)
    if(!phone)throw new Error('Invalid phone')
    return phone
  }catch{throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')}
}
@Injectable()
export class ExternalLoginService{
  private readonly secrets=new ProtocolSecrets()
  constructor(private readonly db:DatabaseService,private readonly audit:AuditService,private readonly ids:SnowflakeService){}
  private dto(row:{id:bigint;name:string;kind:string;appId:string;agentId:string|null;unionScope?:string|null;enabled:boolean}){
    return {id:String(row.id),name:row.name,kind:row.kind,appId:row.appId,agentId:row.agentId,unionScope:row.unionScope??null,enabled:row.enabled}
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
      return {secret:this.secrets.open<string>(row.secretCipher,'auth-provider:'+id)}
    })
  }
  private name(value:unknown){if(typeof value!=='string'||!value.trim()||value.trim().length>100)throw new AccessError('INVALID_NAME');return value.trim()}
  async create(source:OperationSource,input:{name:unknown;kind:ProviderKind;appId:string;agentId?:string;secret:string;unionScope?:string|null}){
    const name=this.name(input.name),config=configOf(input),scope=unionScope(input.unionScope,config.kind),id=await this.ids.next()
    return this.audit.mutate(source,{action:'auth_provider.create',resourceType:'auth_provider',resourceId:id},async tx=>{
      await lockAccess(tx)
      const now=new Date()
      const row=await tx.orm.public.AuthProvider.create({id,name,kind:config.kind,appId:config.appId,agentId:config.agentId??null,unionScope:scope,secretCipher:this.secrets.seal(config.secret,'auth-provider:'+id),enabled:true,createdAt:now,updatedAt:now})
      return this.dto(row)
    })
  }
  async update(source:OperationSource,id:bigint,input:{name?:unknown;enabled?:unknown;secret?:unknown;kind?:unknown;appId?:unknown;agentId?:unknown;unionScope?:unknown;confirmReconfigure?:unknown}){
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
      const agentId=kind==='wecom_web'?(input.agentId===undefined?row.agentId:input.agentId):null
      if(kind!=='wecom_web'&&input.agentId!==undefined&&input.agentId!==null)throw new AccessError('INVALID_CONFIG')
      const namespaceChanged=kind!==row.kind||appId!==row.appId
      const scope=unionScope(input.unionScope===undefined?(namespaceChanged?null:row.unionScope):input.unionScope,kind as ProviderKind)
      const reconfigured=namespaceChanged||agentId!==row.agentId||scope!==row.unionScope
      // A new platform namespace must have an explicitly supplied credential.
      if(namespaceChanged&&secret===undefined)throw new AccessError('PROVIDER_SECRET_REQUIRED')
      const config=configOf({kind:kind as ProviderKind,appId:appId as string,agentId:agentId as string|undefined,secret:secret??this.secrets.open<string>(row.secretCipher,'auth-provider:'+id)})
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
          await tx.execute(tx.raw.sql`DELETE FROM public.application_auto_grant WHERE app_id=${link.appId} AND (source IN (${row.kind},${'registration:'+row.kind}) OR (${row.kind}='wecom_web' AND source IN ('wecom_workbench','registration:wecom_workbench')))`.affectedCount().build())
          await revokeApplicationRecords(tx,String(link.appId))
        }
      }
      if(!reconfigured&&(name===undefined||name===row.name)&&(input.enabled===undefined||input.enabled===row.enabled)&&secret===undefined)return
      await tx.orm.public.AuthProvider.where({id}).update({
        ...name===undefined?{}:{name},...input.enabled===undefined?{}:{enabled:input.enabled as boolean},
        kind:config.kind,appId:config.appId,agentId:config.agentId??null,unionScope:scope,
        ...secret===undefined&&!reconfigured?{}:{secretCipher:this.secrets.seal(config.secret,'auth-provider:'+id)},updatedAt:new Date()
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
          let row=matches.find(r=>r.enabled&&this.secrets.open<string>(r.secretCipher,'auth-provider:'+r.id)===config.secret)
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
    const config=configOf({kind,appId:row.appId,agentId:row.agentId??undefined,secret:this.secrets.open<string>(row.secretCipher,'auth-provider:'+row.id)})
    const identity=await exchangeExternal(config,code)
    await this.requireBinding(appId,kind,stamp)
    return {provider:identity.provider,namespace:identity.namespace,subject:identity.subject,...(kind!=='wecom_web'&&row.unionScope&&identity.unionId?{unionId:identity.unionId,unionScope:row.unionScope}:{})}
  }
  async verifyMiniPhone(appId:bigint,code:string,stamp:string){
    const row=await this.binding(appId,'wechat_mini')
    await this.requireBinding(appId,'wechat_mini',stamp)
    const phone=await exchangeMiniPhone(configOf({kind:'wechat_mini',appId:row.appId,secret:this.secrets.open<string>(row.secretCipher,'auth-provider:'+row.id)}),code)
    await this.requireBinding(appId,'wechat_mini',stamp)
    return phone
  }
  /** Center-owned sign-in only. An enabled web provider can verify an
   * already-bound global identity without borrowing any app admission. */
  async portalProviders(){
    return (await this.db.client.orm.public.AuthProvider.orderBy(r=>r.id.asc()).all()).filter(row=>row.enabled&&row.kind!=='wechat_mini').map(row=>this.dto(row))
  }
  private async portalBinding(id:bigint){
    const row=await this.db.client.orm.public.AuthProvider.where({id}).first()
    if(!row?.enabled||!['wecom_web','wechat_web'].includes(row.kind))throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    return row
  }
  async portalStamp(id:bigint){return portalProviderStamp(await this.portalBinding(id))}
  async requirePortalBinding(id:bigint,stamp:string){
    if(await this.portalStamp(id)!==stamp)throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
  }
  async verifyPortal(id:bigint,code:string){
    const row=await this.portalBinding(id),stamp=portalProviderStamp(row)
    const identity=await exchangeExternal(configOf({kind:row.kind as ProviderKind,appId:row.appId,agentId:row.agentId??undefined,secret:this.secrets.open<string>(row.secretCipher,'auth-provider:'+id)}),code)
    await this.requirePortalBinding(id,stamp)
    return {provider:identity.provider,namespace:identity.namespace,subject:identity.subject,...(row.kind==='wechat_web'&&row.unionScope&&identity.unionId?{unionId:identity.unionId,unionScope:row.unionScope}:{})}
  }
  async portalAuthorizationUrl(id:bigint,callback:string,state:string){
    const row=await this.portalBinding(id)
    return this.buildAuthorizationUrl(row.kind as ProviderKind,row,callback,state)
  }
  async authorizationUrl(appId:bigint,kind:ProviderKind,callback:string,state:string,workbench=false){
    const row=await this.binding(appId,kind)
    return this.buildAuthorizationUrl(kind,row,callback,state,workbench)
  }
  private buildAuthorizationUrl(kind:ProviderKind,config:{appId:string;agentId:string|null},callback:string,state:string,workbench=false){
    if(kind==='wechat_mini')throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    if(new URL(callback).protocol!=='https:')throw new AccessError('EXTERNAL_HTTPS_REQUIRED')
    if(workbench){
      if(kind!=='wecom_web')throw new AccessError('INVALID_CONFIG')
      const url=new URL('https://open.weixin.qq.com/connect/oauth2/authorize')
      url.search=new URLSearchParams({appid:config.appId,redirect_uri:callback,response_type:'code',scope:'snsapi_base',agentid:config.agentId!,state}).toString()
      url.hash='wechat_redirect'
      return url.href
    }
    const url=new URL(kind==='wechat_web'?'https://open.weixin.qq.com/connect/qrconnect':'https://login.work.weixin.qq.com/wwlogin/sso/login')
    url.search=new URLSearchParams(kind==='wechat_web'?{appid:config.appId,redirect_uri:callback,response_type:'code',scope:'snsapi_login',state}:{login_type:'CorpApp',appid:config.appId,agentid:config.agentId!,redirect_uri:callback,state}).toString()
    if(kind==='wechat_web')url.hash='wechat_redirect'
    return url.href
  }
}
