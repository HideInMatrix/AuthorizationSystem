import { Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import Provider, { errors,interactionPolicy, type Configuration,type TokenEndpointGrantContext } from 'oidc-provider'
import { createClient } from 'redis'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {isIP} from 'node:net'
import {publicOrigins,trustedProxies} from './proxy.js'
import {normalizeLogin} from '../account/email.js'
import { AccountService } from '../account/account.service.js'
import { AccessService,AccessError,type AutoMethod,type VerifiedIdentity } from '../access/access.service.js'
import { PersonService } from '../person/person.service.js'
import { AffiliationService } from '../affiliation/affiliation.service.js'
import { OperationSource } from '../common/operation-source.js'
import { parseId } from '../common/id.js'
import { OidcStorage } from './storage.js'
import { ADMIN_CLIENT,OidcRegistry } from './registry.service.js'
import { digest,ProtocolSecrets } from './secrets.js'
import {ExternalLoginService,PROVIDERS,type ProviderKind} from './external.service.js'
import {MINI_GRANT,WECOM_WORKBENCH_GRANT} from './mini-grant.js'
import {isBase,registrationFieldStatus} from '../person/person-fields.js'

function env(name:string){const value=process.env[name];if(!value)throw new Error(name+' is required');return value}
const escape=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
function response(res:ServerResponse,status:number,html:string,formOrigins:string[]=[]){
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+formOrigins.join(" ")+"; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'})
  res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>统一认证中心</title><style>*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#f6f7f9;color:#17202a;margin:0;padding:20px 16px}main{max-width:440px;margin:clamp(8px,6vh,56px) auto;padding:24px;border:1px solid #dce1e7;border-radius:14px;background:white}h1{font-size:24px;margin:0 0 10px}p{line-height:1.6;margin:12px 0;overflow-wrap:anywhere}label{display:block;margin:16px 0}input:not([type=hidden]),select{display:block;padding:12px;margin-top:6px;width:100%;border:1px solid #aaa;border-radius:6px;font:inherit;background:white;color:inherit}button{padding:12px 18px;background:#17202a;color:white;border:0;border-radius:6px;font:inherit;min-height:44px;cursor:pointer}button:focus-visible,summary:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #2764b1;outline-offset:3px}hr{border:0;border-top:1px solid #e0e5eb;margin:20px 0}.verified{color:#176342;font-weight:600}.entry-options{display:grid;gap:12px;margin:18px 0}.entry-card{border:1px solid #cbd5e1;border-radius:10px;padding:14px 16px;overflow-wrap:anywhere}.entry-card summary{cursor:pointer;min-height:44px;line-height:1.5}.entry-card summary strong,.entry-card h2{font-size:17px;font-weight:600}.entry-card summary span{display:block;color:#536170;font-size:14px;margin:5px 0 0 19px}.entry-card h2{margin:0}.entry-card form button{width:100%;margin-top:8px}.entry-card[open] summary{padding-bottom:12px;border-bottom:1px solid #e0e5eb}.unavailable{background:#f7f8fa;color:#536170}.unavailable p,.help{font-size:14px;color:#536170}.notice{border-left:3px solid #9a5b15;padding:8px 12px;background:#fff8ed}[role=alert]{color:#a02626;font-weight:500}@media(max-width:360px){main{padding:18px}body{padding:12px 10px}}</style><main>'+html+'</main></html>')
}
async function form(req:IncomingMessage){
  if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))throw new Error('INVALID_FORM')
  let body=''
  for await(const chunk of req){body+=chunk.toString();if(Buffer.byteLength(body)>8192)throw new Error('INVALID_FORM')}
  const data=new URLSearchParams(body)
  if([...new Set(data.keys())].some(k=>data.getAll(k).length!==1))throw new Error('INVALID_FORM')
  return data
}
export type BearerPrincipal={kind:'administrator';accountId:bigint}|{kind:'personal';accountId:bigint}|{kind:'user';accountId:bigint;appId:bigint}|{kind:'application';appId:bigint}
@Injectable()
export class OidcRuntime implements OnModuleInit,OnModuleDestroy{
  private readonly origins=publicOrigins()
  readonly issuer=this.origins.issuer
  readonly adminOrigin=this.origins.adminOrigin
  private readonly trustProxy=trustedProxies()
  readonly provider:Provider
  private readonly redis=createClient({url:env('REDIS_URL'),socket:{connectTimeout:3000,reconnectStrategy:false}})
  private readonly prefix='authsys:oidc:'+digest(env('DATABASE_URL')).slice(0,16)+':'
  private cleanupTimer?:ReturnType<typeof setInterval>
  private readonly callback:ReturnType<Provider['callback']>
  private readonly secrets=new ProtocolSecrets()
  constructor(private readonly storage:OidcStorage,private readonly accounts:AccountService,private readonly access:AccessService,private readonly persons:PersonService,private readonly affiliation:AffiliationService,private readonly external:ExternalLoginService,private readonly registry:OidcRegistry){
    this.redis.on('error',()=>{/* Dependency failure is handled fail-closed by the operation. */})
    const issuer=new URL(this.issuer)
    const jwk=JSON.parse(Buffer.from(env('OIDC_SIGNING_JWK'),'base64url').toString())
    const previousJwks=(process.env.OIDC_SIGNING_PREVIOUS_JWKS??'').split(',').filter(Boolean).map(v=>JSON.parse(Buffer.from(v,'base64url').toString()))
    const cookieKey=env('OIDC_COOKIE_KEY')
    const cookieKeys=[cookieKey,...(process.env.OIDC_COOKIE_PREVIOUS_KEYS??'').split(',').filter(Boolean)]
    if(cookieKeys.some(key=>!(/^[0-9a-f]{64}$/i.test(key))))throw new Error('Invalid OIDC_COOKIE_KEY')
    const storageRef=this.storage
    const policy=interactionPolicy.base()
    // A prior SSO identity without admission to an auto-enrollment app may
    // prove its identity afresh. Resume/token paths never use this exception.
    policy.get('login')!.checks.add(new interactionPolicy.Check('application_auto_join','Verify identity for application enrollment',async ctx=>{
      const id=ctx.oidc.client?.clientId,accountId=ctx.oidc.session?.accountId
      return ctx.oidc.route==='authorization'&&!!id&&id!==ADMIN_CLIENT&&!!accountId&&(await this.access.getApp(parseId(id))).accessPolicy==='auto'&&!await this.allowed(parseId(accountId),id)
    }))
    policy.get('login')!.checks.add(new interactionPolicy.Check('application_sso_disabled','Fresh application login required',async ctx=>{
      const id=ctx.oidc.client?.clientId
      return ctx.oidc.route==='authorization'&&!!id&&id!==ADMIN_CLIENT&&!!ctx.oidc.session?.accountId&&!await this.access.canUseChannel(parseId(id),'sso')
    }))
    const config:Configuration={
      adapter:class {constructor(name:string){return storageRef.adapter(name)} } as unknown as Configuration['adapter'],
      clients:[{client_id:ADMIN_CLIENT,client_name:'统一认证中心 · 个人与管理后台',redirect_uris:[this.adminOrigin+'/callback'],post_logout_redirect_uris:[this.adminOrigin+'/'],grant_types:['authorization_code'],response_types:['code'],token_endpoint_auth_method:'none',scope:'openid profile'}],
      jwks:{keys:[jwk,...previousJwks]},
      cookies:{keys:cookieKeys,long:{secure:issuer.protocol==='https:',httpOnly:true,sameSite:'lax'},short:{secure:issuer.protocol==='https:',httpOnly:true,sameSite:'lax'}},
      features:{devInteractions:{enabled:false},clientCredentials:{enabled:true},revocation:{enabled:true},introspection:{enabled:false},registration:{enabled:false}},
      extraParams:{authsys_workbench:async(ctx,value,client)=>{
        if(value===undefined)return
        const p=ctx.oidc.params
        if(!p||value!=='1'||client.clientId===ADMIN_CLIENT||p.authsys_bind!==undefined||p.authsys_setup_password!==undefined||p.prompt!=='login'||p.response_type!=='code'||p.code_challenge_method!=='S256'||typeof p.state!=='string'||p.state.length<16||p.state.length>256||typeof p.nonce!=='string'||p.nonce.length<16||p.nonce.length>256||!await this.registry.workbenchAuthorization(parseId(client.clientId),String(p.redirect_uri)))throw new errors.InvalidRequest('Invalid workbench authorization request')
      },authsys_bind:async(ctx,value,client)=>{
        if(value===undefined)return
        const p=ctx.oidc.params
        if(value!=='wecom'||client.clientId===ADMIN_CLIENT||!p||p.authsys_workbench!==undefined||p.authsys_setup_password!==undefined||p.prompt!=='login'||p.response_type!=='code'||p.code_challenge_method!=='S256'||typeof p.state!=='string'||p.state.length<16||p.state.length>256||typeof p.nonce!=='string'||p.nonce.length<16||p.nonce.length>256||new URL(this.issuer).protocol!=='https:'||!await this.access.canUseChannel(parseId(client.clientId),'wecom_web'))throw new errors.InvalidRequest('Invalid external binding request')
      },authsys_setup_password:async(ctx,value,client)=>{
        if(value===undefined)return
        const p=ctx.oidc.params
        if(value!=='1'||client.clientId===ADMIN_CLIENT||!p||p.authsys_workbench!==undefined||p.authsys_bind!==undefined||p.prompt!=='login'||p.response_type!=='code'||p.code_challenge_method!=='S256'||typeof p.state!=='string'||p.state.length<16||p.state.length>256||typeof p.nonce!=='string'||p.nonce.length<16||p.nonce.length>256||new URL(this.issuer).protocol!=='https:'||!await this.access.canUseChannel(parseId(client.clientId),'password')||(!await this.access.canUseChannel(parseId(client.clientId),'wecom_web')&&!await this.access.canUseChannel(parseId(client.clientId),'wechat_web')))throw new errors.InvalidRequest('Invalid password initialization request')
      }},
      pkce:{required:()=>true},
      scopes:['openid','profile'],
      claims:{openid:['sub'],profile:['name','mobile','idCard','email','extraFields','identities']},
      conformIdTokenClaims:true,
      // No offline_access scope or refresh grant: the provider's default
      // issuance policy will not issue Refresh Tokens.
      ttl:{AccessToken:600,ClientCredentials:600,AuthorizationCode:90,Interaction:600,Session:86400,Grant:86400,IdToken:600},
      interactions:{policy,url:(_ctx,interaction)=>'/oidc/interaction/'+interaction.uid},
      clientBasedCORS:(_ctx,origin,client)=>(client.redirectUris??[]).some(uri=>new URL(uri).origin===origin),
      findAccount:async(ctx,sub,token)=>{
        // An initial forced enterprise login must identify the current platform
        // member, not reject based on an unrelated browser's prior SSO account.
        // Resume, token and UserInfo paths always enforce the real account's admission.
        if(!token&&ctx.oidc.route==='authorization'&&ctx.oidc.params?.prompt==='login'&&ctx.oidc.client?.clientId!==ADMIN_CLIENT)return {accountId:sub,claims:async()=>({sub})}
        try{
          const account=await this.accounts.get(parseId(sub))
          const person=await this.persons.get(parseId(account.personId))
          if(account.status!=='active'||person.status!=='active'){if(!token)throw new errors.AccessDenied('Account unavailable');return undefined}
          const clientId=ctx.oidc.client?.clientId??token?.clientId
          if(clientId&&!await this.allowed(parseId(sub),clientId)){
            if(!token&&ctx.oidc.route==='authorization'&&clientId!==ADMIN_CLIENT&&!await this.access.canUseChannel(parseId(clientId),'sso'))return {accountId:sub,claims:async()=>({sub})}
            if(!token&&ctx.oidc.route==='authorization'&&clientId!==ADMIN_CLIENT&&(await this.access.getApp(parseId(clientId))).accessPolicy==='auto'){
              if(ctx.oidc.params?.prompt!=='login'&&await this.access.canUseChannel(parseId(clientId),'sso')&&await this.access.admitVerified(parseId(sub),parseId(clientId),'sso')){/* verified existing SSO */}
              else return {accountId:sub,claims:async()=>({sub})}
            }else {if(!token)throw new errors.AccessDenied('Application access denied');return undefined}
          }
          return {accountId:sub,claims:async(use)=>{
            if(use!=='userinfo'||!clientId)return {sub}
            if(clientId===ADMIN_CLIENT)return {sub,name:person.name}
            if(!await this.allowed(parseId(sub),clientId))throw new Error('Access denied')
            const appId=parseId(clientId)
            const {personId: _personId,...projected}=await this.access.projectPerson(appId,person)
            const app=await this.access.getApp(appId)
            const identities=(app.authConfig as {returnIdentities?:boolean}).returnIdentities?await this.affiliation.loginIdentities(parseId(person.personId)):undefined
            return {sub,...projected,...(identities===undefined?{}:{identities})}
          }}
        }catch(error){if(error instanceof errors.AccessDenied)throw error;return undefined}
      },
    }
    this.provider=new Provider(this.issuer,config)
    this.provider.proxy=this.trustProxy.enabled
    this.provider.registerGrantType(MINI_GRANT,ctx=>this.miniLogin(ctx),['wechat_code','nonce','registration','phone_code','bind_username','bind_password','new_password','expected_sub'])
    this.provider.registerGrantType(WECOM_WORKBENCH_GRANT,ctx=>this.workbenchLogin(ctx),['wecom_code','wecom_state','nonce'])
    this.callback=this.provider.callback()
  }
  async onModuleInit(){
    await this.redis.connect()
    await this.storage.removeLegacyRefreshTokens()
    await this.storage.cleanup()
    await this.external.migrateLegacy()
    await this.storage.rotateEncryption()
    this.cleanupTimer=setInterval(()=>{void this.storage.cleanup().catch(()=>{})},60000)
    this.cleanupTimer.unref()
  }
  async onModuleDestroy(){if(this.cleanupTimer)clearInterval(this.cleanupTimer);if(this.redis.isOpen)await this.redis.close()}
  private async miniLogin(ctx:TokenEndpointGrantContext){
    const client=ctx.oidc.client,params=ctx.oidc.params
    if(client.clientId===ADMIN_CLIENT||client.clientAuthMethod!=='none')throw new errors.UnauthorizedClient('Mini program requires an explicitly configured public client')
    const code=params.wechat_code,nonce=params.nonce,registration=params.registration
    if(typeof code!=='string'||!code||code.length>512||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))throw new errors.InvalidRequest('wechat_code and random nonce required')
    const appId=parseId(client.clientId)
    if(!await this.access.canUseChannel(appId,'wechat_mini'))throw new errors.UnauthorizedClient('Login channel disabled')
    if(!await this.limit('mini:'+this.requestIp(ctx.req)+':'+client.clientId,30,60))throw new errors.InvalidGrant('Too many attempts')
    // Reserve before the upstream request. A failed request requires a new wx.login code.
    if(await this.redis.set(this.prefix+'mini-used:'+digest(client.clientId+':'+code),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Code already used')
    const phoneCode=params.phone_code,bindUsername=params.bind_username,bindPassword=params.bind_password,newPassword=params.new_password,expectedSub=params.expected_sub
    if((expectedSub!==undefined&&(typeof expectedSub!=='string'||!/^\d{1,19}$/.test(expectedSub)||registration!==undefined||bindUsername!==undefined))||(phoneCode!==undefined&&(typeof phoneCode!=='string'||!phoneCode||phoneCode.length>512))||
       ((bindUsername!==undefined)!==(bindPassword!==undefined))||
       (bindUsername!==undefined&&(typeof bindUsername!=='string'||bindUsername.length>254||typeof bindPassword!=='string'||bindPassword.length>512||registration!==undefined||newPassword!==undefined))||
       (newPassword!==undefined&&(typeof newPassword!=='string'||newPassword.length>512)))throw new errors.InvalidRequest('Invalid mini credential parameters')
    if((phoneCode!==undefined||bindUsername!==undefined||newPassword!==undefined)&&new URL(this.issuer).protocol!=='https:')throw new errors.InvalidRequest('HTTPS required')
    if(bindUsername!==undefined&&(!await this.limit('mini-bind:'+this.requestIp(ctx.req),5,600)||!await this.limit('mini-bind-user:'+(normalizeLogin(String(bindUsername))??'invalid'),10,600)))throw new errors.InvalidGrant('Too many attempts')
    let account
    try{
      const stamp=await this.external.bindingStamp(appId,'wechat_mini')
      const verified=await this.external.verify(appId,'wechat_mini',code)
      const identity={provider:verified.provider,namespace:verified.namespace,subject:verified.subject}
      await this.external.requireBinding(appId,'wechat_mini',stamp)
      let phone:string|undefined
      if(typeof phoneCode==='string'){
        if(await this.redis.set(this.prefix+'mini-phone-used:'+digest(identity.namespace+':'+phoneCode),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Phone code already used')
        phone=await this.external.verifyMiniPhone(appId,phoneCode,stamp)
      }
      let input:Record<string,unknown>|undefined
      if(registration!==undefined){
        if(typeof registration!=='string'||Buffer.byteLength(registration)>8192)throw new errors.InvalidRequest('Registration payload too large')
        try{input=JSON.parse(registration)}catch{throw new errors.InvalidRequest('Invalid registration JSON')}
        if(!input||typeof input!=='object'||Array.isArray(input))throw new errors.InvalidRequest('Invalid registration JSON')
        // An authorized number may populate the profile only with write permission.
        if(phone&&(await this.access.fieldCodes(appId,'write')).has('mobile'))input.mobile=phone
        await this.access.requireWriteFields(appId,input)
      }
      const source=OperationSource.fromVerifiedPrincipal({kind:'application',appId})
      const result=await this.accounts.wechatIdentity(source,this.persons,{identity,stamp,unionId:verified.unionId,unionScope:verified.unionScope,phone},{registration:input,bindUsername:bindUsername as string|undefined,bindPassword:bindPassword as string|undefined,newPassword:newPassword as string|undefined,expectedSub:expectedSub as string|undefined})
      account=result.account
      if(!await this.admitLogin(account.personId,client.clientId,'wechat_mini',identity,result.registered))throw new errors.AccessDenied('Application access denied')
    }catch(error){
      if(error instanceof errors.InvalidGrant||error instanceof errors.InvalidRequest||error instanceof errors.AccessDenied)throw error
      const reason=(error as {code?:string})?.code
      if(reason==='REGISTRATION_REQUIRED')throw Object.assign(new errors.InvalidGrant(),{error_description:'registration_required'})
      if(reason==='PHONE_BINDING_REQUIRED')throw Object.assign(new errors.InvalidGrant(),{error_description:'account_binding_required'})
      if(reason==='IDENTITY_CONFLICT'||reason==='PHONE_CHANGE_REQUIRES_ADMIN')throw Object.assign(new errors.InvalidGrant(),{error_description:'identity_conflict'})
      if(reason==='INVALID_CREDENTIALS')throw Object.assign(new errors.InvalidGrant(),{error_description:'binding_credentials_invalid'})
      if(reason==='INITIAL_PASSWORD_REUSE')throw Object.assign(new errors.InvalidGrant(),{error_description:'initial_password_reuse'})
      if(reason==='INVALID_USERNAME')throw Object.assign(new errors.InvalidGrant(),{error_description:'login_identifier_required'})
      if(reason==='REGISTRATION_CLOSED'||reason==='FORBIDDEN')throw new errors.AccessDenied('Registration or login channel disabled')
      throw new errors.InvalidGrant('External login or registration failed')
    }
    return this.issueExternalSession(ctx,account.personId,nonce,MINI_GRANT)
  }

  /** Explicit third-party back-end flow. The caller owns the browser and its state cookie. */
  async startWorkbench(appId:bigint,redirectUri:unknown,nonce:unknown){
    if(typeof redirectUri!=='string'||redirectUri.length>2048||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))throw new AccessError('INVALID_REQUEST')
    const client=await this.provider.Client.find(String(appId))
    if(!client||client.clientAuthMethod!=='client_secret_basic')throw new AccessError('FORBIDDEN')
    if(!await this.access.canUseChannel(appId,'wecom_workbench'))throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    if(!(client.redirectUris??[]).includes(redirectUri))throw new AccessError('INVALID_REDIRECT_URI')
    if(!await this.limit('wecom-start:'+appId,120,60))throw new AccessError('RATE_LIMITED')
    const state=randomBytes(32).toString('base64url')
    const stamp=await this.external.bindingStamp(appId,'wecom_web')
    const authorizationUrl=await this.external.authorizationUrl(appId,'wecom_web',redirectUri,state,true)
    await this.external.requireBinding(appId,'wecom_web',stamp)
    await this.redis.set(this.prefix+'wecom-state:'+digest(appId+':'+state),JSON.stringify({redirectUri,nonce,authorizationUrl,stamp}),{EX:600})
    return {authorizationUrl,state,expiresIn:600}
  }

  private async workbenchLogin(ctx:TokenEndpointGrantContext){
    const client=ctx.oidc.client,params=ctx.oidc.params
    if(client.clientId===ADMIN_CLIENT||client.clientAuthMethod!=='client_secret_basic')throw new errors.UnauthorizedClient('Confidential application required')
    const code=params.wecom_code,state=params.wecom_state,nonce=params.nonce
    if(typeof code!=='string'||!code||code.length>512||typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))throw new errors.InvalidRequest('wecom_code, wecom_state and nonce required')
    const appId=parseId(client.clientId)
    if(!await this.access.canUseChannel(appId,'wecom_workbench'))throw new errors.UnauthorizedClient('Login channel disabled')
    if(!await this.limit('wecom-code:'+client.clientId+':'+this.requestIp(ctx.req),60,60))throw new errors.InvalidGrant('Too many attempts')
    const stored=await this.redis.getDel(this.prefix+'wecom-state:'+digest(appId+':'+state))
    if(!stored)throw new errors.InvalidGrant('Invalid or expired authorization state')
    const pending=JSON.parse(stored) as {redirectUri:string;nonce:string;authorizationUrl:string;stamp:string}
    if(pending.nonce!==nonce||!(client.redirectUris??[]).includes(pending.redirectUri))throw new errors.InvalidGrant('Authorization state mismatch')
    let account
    try{
      await this.external.requireBinding(appId,'wecom_web',pending.stamp)
      if(await this.external.authorizationUrl(appId,'wecom_web',pending.redirectUri,state,true)!==pending.authorizationUrl)throw new errors.InvalidGrant('Authorization configuration changed')
      if(await this.redis.set(this.prefix+'wecom-used:'+digest(client.clientId+':'+code),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Code already used')
      const identity=await this.external.verify(appId,'wecom_web',code)
      await this.external.requireBinding(appId,'wecom_web',pending.stamp)
      if(!await this.access.canUseChannel(appId,'wecom_workbench'))throw new errors.AccessDenied('Login channel disabled')
      account=await this.accounts.resolveVerified(identity)
      if(!account)throw new errors.InvalidGrant('identity_not_bound')
      if(!await this.admitLogin(account.personId,client.clientId,'wecom_workbench',identity))throw new errors.AccessDenied('Application access denied')
    }catch(error){
      if(error instanceof errors.InvalidGrant||error instanceof errors.AccessDenied)throw error
      throw new errors.InvalidGrant('External login failed')
    }
    return this.issueExternalSession(ctx,account.personId,nonce,WECOM_WORKBENCH_GRANT)
  }

  private async issueExternalSession(ctx:TokenEndpointGrantContext,accountId:string,nonce:string,grantType:string){
    const client=ctx.oidc.client,scope='openid profile'
    const grant=new this.provider.Grant({clientId:client.clientId,accountId})
    grant.addOIDCScope(scope)
    const grantId=await grant.save()
    // Native session has no browser cookie. It is still a real provider Session so
    // existing session listing, per-device logout, and revocation work uniformly.
    const session=new this.provider.Session()
    const authTime=Math.floor(Date.now()/1000),sid=randomBytes(24).toString('base64url')
    session.loginAccount({accountId,amr:['federated'],loginTs:authTime})
    session.ensureClientContainer(client.clientId)
    session.grantIdFor(client.clientId,grantId)
    session.sidFor(client.clientId,sid)
    try{
      await session.save(86400)
      const token=new this.provider.AccessToken({client,accountId,grantId,scope,gty:grantType,sid,sessionUid:session.uid,expiresWithSession:true})
      ctx.oidc.entity('Grant',grant)
      ctx.oidc.entity('AccessToken',token)
      const accessToken=await token.save()
      const idToken=new this.provider.IdToken({sub:accountId},{ctx})
      idToken.set('sub',accountId);idToken.set('nonce',nonce);idToken.set('auth_time',authTime);idToken.set('amr',['federated']);idToken.set('sid',sid)
      ctx.body={access_token:accessToken,token_type:'Bearer',expires_in:token.expiration,scope,id_token:await idToken.issue({use:'idtoken'})}
    }catch(error){
      await this.storage.revoke(OperationSource.system(),parseId(accountId),session.uid).catch(()=>{})
      await grant.destroy().catch(()=>{})
      throw error
    }
  }
  private async allowed(accountId:bigint,clientId:string){
    return clientId===ADMIN_CLIENT?(await this.accounts.forPerson(accountId))?.status==='active':await this.access.admission(accountId,parseId(clientId))
  }
  private async admitLogin(accountId:string,clientId:string,method:AutoMethod,identity?:VerifiedIdentity,registered=false){
    if(clientId!==ADMIN_CLIENT&&!await this.access.canUseChannel(parseId(clientId),method))return false
    return clientId===ADMIN_CLIENT?this.allowed(parseId(accountId),clientId):this.access.admitVerified(parseId(accountId),parseId(clientId),method,identity,registered)
  }
  private requestIp(req:IncomingMessage){
    const remote=req.socket.remoteAddress??'unknown'
    if(!this.trustProxy.contains(remote))return remote
    const forwarded=req.headers['x-forwarded-for']
    return typeof forwarded==='string'&&isIP(forwarded.trim())?forwarded.trim():remote
  }
  private async limit(key:string,max:number,seconds:number){
    const result=await this.redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",{keys:[this.prefix+'limit:'+digest(key)],arguments:[String(seconds)]})
    return Number(result)<=max
  }
  private pendingKey(uid:string){return this.prefix+'pending:'+digest(uid)}
  private async pending(uid:string){
    const value=await this.redis.get(this.pendingKey(uid))
    return value?this.secrets.open<{clientId:string;kind:ProviderKind;stamp:string;identity:{provider:string;namespace:string;subject:string};unionId?:string;unionScope?:string;passwordSetupAccountId?:string;workbench?:{redirectUri:string}}>(value,'pending:'+uid):null
  }
  private portalPendingKey(uid:string){return this.prefix+'portal-password:'+digest(uid)}
  private async portalPending(uid:string){
    const value=await this.redis.get(this.portalPendingKey(uid))
    return value?this.secrets.open<{accountId:string;providerId:string;stamp:string;identity:VerifiedIdentity}>(value,'portal-password:'+uid):null
  }
  private async completePortal(req:IncomingMessage,res:ServerResponse,uid:string,params:URLSearchParams){
    if(req.method!=='GET')throw new Error('Invalid callback')
    const details=await this.provider.interactionDetails(req,res)
    const state=params.get('state'),code=params.get('code')
    if(details.uid!==uid||details.prompt.name!=='login'||details.params.client_id!==ADMIN_CLIENT||!state||!code||params.getAll('state').length!==1||params.getAll('code').length!==1)throw new Error('Invalid callback')
    const stored=await this.redis.getDel(this.prefix+'portal-external:'+digest(state))
    if(!stored)throw new Error('Invalid state')
    const proof=JSON.parse(stored) as {uid:string;providerId:string;stamp:string}
    if(proof.uid!==uid)throw new Error('Invalid state')
    const providerId=parseId(proof.providerId)
    await this.external.requirePortalBinding(providerId,proof.stamp)
    const verified=await this.external.verifyPortal(providerId,code)
    const identity={provider:verified.provider,namespace:verified.namespace,subject:verified.subject}
    await this.external.requirePortalBinding(providerId,proof.stamp)
    const account=verified.unionId&&verified.unionScope?await this.accounts.resolvePortalWechat(providerId,proof.stamp,identity,verified.unionScope,verified.unionId):await this.accounts.resolveVerified(identity)
    if(!account)return response(res,403,'<h1>统一认证中心</h1><p>当前身份尚未绑定有效统一账号。请先通过已开放注册的业务应用完成注册或绑定，或联系管理员。</p>')
    if(account.username&&(!account.hasPassword||account.initialPassword)){
      await this.redis.set(this.portalPendingKey(uid),this.secrets.seal({accountId:account.personId,providerId:proof.providerId,stamp:proof.stamp,identity},'portal-password:'+uid),{EX:600})
      this.workbenchRedirect(res,'/oidc/interaction/'+uid);return
    }
    await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:['federated']}},{mergeWithLastSubmission:false})
  }
  private async registrationForm(appId:bigint,requireEmail=false){
    const app=await this.access.getApp(appId)
    if(app.registrationPolicy!=='open')return null
    const allowed=await this.access.fieldCodes(appId,'write')
    const rules=(await this.persons.listFields()).filter(f=>f.enabled)
    if(!registrationFieldStatus(rules,allowed,requireEmail).ready)return null
    return rules.filter(f=>allowed.has(f.code)).map(f=>{
      const label=escape(f.code==='email'?'邮箱（登录账号）':f.name),name='field_'+escape(f.code),required=f.required||(requireEmail&&f.code==='email')?' required':''
      const options=Array.isArray(f.options)?f.options as {code:string;name:string}[]:[]
      if(f.type==='single_select'||f.type==='boolean'){
        const values=f.type==='boolean'?[{code:'true',name:'是'},{code:'false',name:'否'}]:options
        return '<label>'+label+'<select name="'+name+'"'+required+'><option value="">请选择</option>'+values.map(o=>'<option value="'+escape(o.code)+'">'+escape(o.name)+'</option>').join('')+'</select></label>'
      }
      return '<label>'+label+(f.type==='multi_select'?'（以逗号分隔选项编码）':'')+'<input name="'+name+'"'+required+' maxlength="'+(f.code==='email'?254:1000)+'"'+(f.code==='email'?' type="email" autocomplete="email"':f.type==='date'?' type="date"':'')+'></label>'
    }).join('')
  }
  private async registrationValues(appId:bigint,data:URLSearchParams){
    const allowed=await this.access.fieldCodes(appId,'write')
    const rules=(await this.persons.listFields()).filter(f=>f.enabled)
    const input:Record<string,unknown>={},extras:Record<string,unknown>=Object.create(null)
    for(const [name,value] of data.entries()){
      if(!name.startsWith('field_'))continue
      const code=name.slice(6),rule=rules.find(f=>f.code===code)
      if(!rule||!allowed.has(code))throw new Error('Invalid registration field')
      const parsed=value===''?null:rule.type==='boolean'?(value==='true'?true:value==='false'?false:value):rule.type==='multi_select'?value.split(',').map(v=>v.trim()):value
      if(isBase(code))input[code]=parsed;else extras[code]=parsed
    }
    if(Object.keys(extras).length)input.extraFields=extras
    return input
  }
  private workbenchRedirect(res:ServerResponse,target:string){
    res.writeHead(303,{Location:target,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
    res.end()
  }
  private async beginWorkbench(req:IncomingMessage,res:ServerResponse,details:Awaited<ReturnType<Provider['interactionDetails']>>){
    const id=parseId(details.params.client_id),uid=details.uid
    if(await this.redis.get(this.prefix+'workbench-claimed:'+digest(uid)))throw new Error('Interaction already completed')
    if(!await this.registry.workbenchAuthorization(id,String(details.params.redirect_uri))||!await this.limit('workbench-login:'+id+':'+this.requestIp(req),30,60))throw new Error('Invalid workbench request')
    const state=randomBytes(32).toString('base64url')
    const stamp=await this.external.bindingStamp(id,'wecom_web')
    const target=await this.external.authorizationUrl(id,'wecom_web',this.issuer+'/interaction/'+uid+'/workbench',state,true)
    await this.external.requireBinding(id,'wecom_web',stamp)
    await this.redis.set(this.prefix+'workbench:'+digest(state),JSON.stringify({uid,clientId:String(id),stamp,redirectUri:details.params.redirect_uri}),{EX:600})
    this.workbenchRedirect(res,target)
  }
  private async completeWorkbench(req:IncomingMessage,res:ServerResponse,uid:string,params:URLSearchParams){
    if(req.method!=='GET')throw new Error('Invalid method')
    const details=await this.provider.interactionDetails(req,res)
    const state=params.get('state'),code=params.get('code')
    if(details.uid!==uid||details.params.authsys_workbench!=='1'||details.prompt.name!=='login'||params.getAll('state').length!==1||params.getAll('code').length!==1||!state||!/^[A-Za-z0-9_-]{43}$/.test(state)||!code||code.length>512)throw new Error('Invalid callback')
    const key=this.prefix+'workbench:'+digest(state)
    const raw=await this.redis.get(key)
    if(!raw)throw new Error('Invalid state')
    const pending=JSON.parse(raw) as {uid:string;clientId:string;stamp:string;redirectUri:string}
    if(pending.uid!==uid||pending.clientId!==String(details.params.client_id)||pending.redirectUri!==details.params.redirect_uri)throw new Error('Invalid state')
    if(await this.redis.getDel(key)!==raw||await this.redis.set(this.prefix+'workbench-claimed:'+digest(uid),'1',{NX:true,EX:600})!=='OK')throw new Error('Invalid state')
    const id=parseId(pending.clientId)
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer')
    let account
    try{
      if(!await this.registry.workbenchAuthorization(id,pending.redirectUri))throw new Error('Configuration changed')
      await this.external.requireBinding(id,'wecom_web',pending.stamp)
      if(await this.redis.set(this.prefix+'wecom-used:'+digest(pending.clientId+':'+code),'1',{NX:true,EX:600})!=='OK')throw new Error('Code already used')
      const identity=await this.external.verify(id,'wecom_web',code)
      await this.external.requireBinding(id,'wecom_web',pending.stamp)
      if(!await this.registry.workbenchAuthorization(id,pending.redirectUri))throw new Error('Configuration changed')
      account=await this.accounts.resolveVerified(identity)
      if(!account){
        await this.redis.set(this.pendingKey(uid),this.secrets.seal({clientId:pending.clientId,kind:'wecom_web',stamp:pending.stamp,identity,workbench:{redirectUri:pending.redirectUri}},'pending:'+uid),{EX:600})
        this.workbenchRedirect(res,'/oidc/interaction/'+uid);return
      }
      if(!await this.admitLogin(account.personId,pending.clientId,'wecom_workbench',identity))return response(res,403,'<h1>统一认证中心</h1><p>当前人员没有此应用的访问权限，请联系管理员。</p>')
    }catch{
      return response(res,400,'<h1>统一认证中心</h1><p>企业微信身份验证失败或认证配置已变更，请联系管理员或重新打开工作台。</p>')
    }
    await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:['federated']}},{mergeWithLastSubmission:false})
  }
  private async requireWorkbenchBinding(details:Awaited<ReturnType<Provider['interactionDetails']>>,pending:NonNullable<Awaited<ReturnType<OidcRuntime['pending']>>>){
    const id=parseId(details.params.client_id)
    if(!pending.workbench||pending.clientId!==String(id)||pending.kind!=='wecom_web'||pending.workbench.redirectUri!==details.params.redirect_uri||!await this.redis.get(this.prefix+'workbench-claimed:'+digest(details.uid)))throw new Error('Invalid workbench binding')
    if(!await this.registry.workbenchAuthorization(id,pending.workbench.redirectUri))throw new Error('Configuration changed')
    await this.external.requireBinding(id,pending.kind,pending.stamp)
  }
  private async finishConsent(req:IncomingMessage,res:ServerResponse,details:Awaited<ReturnType<Provider['interactionDetails']>>,allow:boolean){
    const clientId=String(details.params.client_id),accountId=details.session?.accountId
    if(!allow||!accountId||!await this.allowed(parseId(accountId),clientId)){
      await this.provider.interactionFinished(req,res,{error:'access_denied',error_description:'Application access denied'},{mergeWithLastSubmission:false});return
    }
    let grant=details.grantId?await this.provider.Grant.find(details.grantId):undefined
    if(grant&&(grant.accountId!==accountId||grant.clientId!==clientId))throw new Error('Invalid grant')
    grant??=new this.provider.Grant({accountId,clientId})
    const prompt=details.prompt.details as {missingOIDCScope?:string[];missingOIDCClaims?:string[]}
    if(prompt.missingOIDCScope)grant.addOIDCScope(prompt.missingOIDCScope)
    if(prompt.missingOIDCClaims)grant.addOIDCClaims(prompt.missingOIDCClaims)
    await this.provider.interactionFinished(req,res,{consent:{grantId:await grant.save()}},{mergeWithLastSubmission:true})
  }
  private async render(req:IncomingMessage,res:ServerResponse,uid:string,error='',retry?:'register'|'bind'){
    const details=await this.provider.interactionDetails(req,res)
    if(details.uid!==uid)throw new Error('Invalid interaction')
    // Application admission and data grants are centrally administered.
    // Complete the protocol grant only after rechecking the authenticated account.
    if(details.prompt.name==='consent'){
      await this.finishConsent(req,res,details,true);return
    }
    const workbench=details.params.authsys_workbench==='1',bindingOnly=details.params.authsys_bind==='wecom',passwordSetup=details.params.authsys_setup_password==='1'
    const pending=await this.pending(uid)
    if(workbench){
      if(details.prompt.name!=='login')throw new Error('Invalid workbench interaction')
      if(!pending){await this.beginWorkbench(req,res,details);return}
      await this.requireWorkbenchBinding(details,pending)
    }
    const token=randomBytes(32).toString('base64url')
    await this.redis.set(this.prefix+'csrf:'+digest(uid),token,{EX:600})
    const client=await this.provider.Client.find(String(details.params.client_id))
    if(!client)throw new Error('Client unavailable')
    const formOrigins=[...new Set((client.redirectUris??[]).map(uri=>new URL(uri)).filter(uri=>['http:','https:'].includes(uri.protocol)).map(uri=>uri.origin))]
    const intro='<h1>统一认证中心</h1><p>应用：'+escape(client.clientName??client.clientId)+'</p>'
    const hidden='<input type="hidden" name="csrf" value="'+token+'">'
    const action='/oidc/interaction/'+encodeURIComponent(uid)
    if(details.prompt.name==='login'){
      const message=error?'<p role="alert">'+escape(error)+'</p>':''
      const loginFields='<label>邮箱 / 已验证手机号 / 已有账号<input name="username" required maxlength="254" autocomplete="username"></label><label>密码<input name="password" type="password" required maxlength="512" autocomplete="current-password"></label>'
      if(client.clientId===ADMIN_CLIENT){
        const proof=await this.portalPending(uid)
        if(proof){
          await this.external.requirePortalBinding(parseId(proof.providerId),proof.stamp)
          const account=await this.accounts.resolveVerified(proof.identity)
          if(!account||account.personId!==proof.accountId||(account.hasPassword&&!account.initialPassword))throw new Error('Invalid personal password setup')
          return response(res,200,intro+message+'<p class="verified">第三方身份已验证</p><p>请为自己的统一账号设置个人密码，以替换默认初始密码或启用密码登录。</p><form action="'+action+'" method="post">'+hidden+'<label>新密码（至少 12 个字符）<input name="password" type="password" required minlength="12" maxlength="512" autocomplete="new-password"></label><label>确认密码<input name="confirmPassword" type="password" required minlength="12" maxlength="512" autocomplete="new-password"></label><button name="mode" value="portal_initialize">设置密码并登录</button></form>',formOrigins)
        }
        const providers=new URL(this.issuer).protocol==='https:'?await this.external.portalProviders():[]
        const buttons=providers.map(p=>'<form action="'+action+'" method="post">'+hidden+'<button name="portal_provider" value="'+escape(p.id)+'">'+escape((p.kind==='wecom_web'?'企业微信扫码 · ':'微信扫码 · ')+p.name)+'</button></form>').join('')
        return response(res,200,intro+'<p>所有已注册用户均可登录管理自己的账号。管理功能仅对具有权限的管理员开放。</p>'+message+'<form action="'+action+'" method="post">'+hidden+loginFields+'<button type="submit">登录</button></form>'+(buttons?'<hr><p>已绑定第三方身份？可直接验证身份登录；首次使用默认初始密码或尚无密码时，扫码后设置个人密码。</p>'+buttons:'<p class="help">初始密码不能单独登录。请在 HTTPS 环境通过已绑定身份设置个人密码，或联系管理员。</p>'),[...formOrigins,'https://open.weixin.qq.com','https://login.work.weixin.qq.com'])
      }
      if(pending&&pending.clientId===client.clientId){
        const appId=parseId(client.clientId)
        const method=workbench?'wecom_workbench':pending.kind
        if(!await this.access.canUseChannel(appId,method))throw new Error('Login channel disabled')
        if(passwordSetup||pending.passwordSetupAccountId){
          if(!pending.passwordSetupAccountId||!await this.access.canUseChannel(appId,'password'))throw new Error('Password initialization unavailable')
          return response(res,200,intro+message+'<p>第三方身份已验证。为当前统一账号设置个人密码；如有默认初始密码，将替换它，不会覆盖已有个人密码。</p><form action="'+action+'" method="post">'+hidden+'<label>新密码（至少 12 个字符）<input name="password" type="password" required minlength="12" maxlength="512" autocomplete="new-password"></label><label>确认密码<input name="confirmPassword" type="password" required minlength="12" maxlength="512" autocomplete="new-password"></label><button name="mode" value="initialize_password">设置密码并进入应用</button></form>',formOrigins)
        }
        // Both choices stay visible without JavaScript or extra identity requests.
        // A rejected submission expands only the form the user was using.
        const app=await this.access.getApp(appId)
        const registrationAllowed=await this.access.canUseChannel(appId,method,'registration')
        const form=registrationAllowed?await this.registrationForm(appId):null
        const blocked=app.registrationPolicy!=='open'?'当前应用已关闭注册，未开放自主注册。':!registrationAllowed?'当前登录渠道未开放自主注册，请联系应用管理员。':'注册字段尚未配置完整（必填字段需有写权限），请联系管理员。'
        const register=form!==null?'<details class="entry-card" id="register-option"'+(retry==='register'?' open':'')+'><summary><strong>我是新用户 · 注册新账号</strong><span>没有统一账号，注册并自动绑定当前身份。</span></summary><p class="help">填写资料即可创建统一账号，无需先拥有账号或密码。若管理员配置默认初始密码，须验证已绑定身份后设置个人密码，才能使用密码登录。已有人员档案请联系管理员核验，避免重复建档。</p><form action="'+action+'" method="post">'+hidden+form+'<button name="mode" value="register">注册并绑定</button></form></details>':'<section class="entry-card unavailable" id="register-option"><h2>我是新用户 · 注册暂不可用</h2><p>'+blocked+'</p></section>'
        const bind='<details class="entry-card" id="bind-option"'+(retry==='bind'?' open':'')+'><summary><strong>我已有账号 · 绑定已有账号</strong><span>使用已有账号和密码验证身份并完成绑定。</span></summary><form action="'+action+'" method="post">'+hidden+loginFields+'<button name="mode" value="bind">确认绑定并进入应用</button></form><p class="help">已有人员档案但尚无密码？请联系管理员核验并设置凭证。</p></details>'
        return response(res,200,intro+'<p class="verified" role="status">第三方身份已验证'+(pending.kind==='wecom_web'?' · 企业微信':'')+'</p><p>首次使用，请选择账号接入方式。完成注册或绑定后，后续可直接使用已绑定的身份登录。</p>'+message+'<div class="entry-options">'+register+bind+'</div>'+(app.accessPolicy==='authorized'?'<p class="notice help">注册成功不代表已取得应用访问权限；可能需要管理员另行授权。</p>':app.accessPolicy==='auto'&&!await this.access.canUseChannel(appId,method,'autoGrant')?'<p class="notice help">当前登录渠道未开启自动授权，注册或绑定后可能仍需管理员授权。</p>':'') ,formOrigins)
      }
      const external=client.clientId!==ADMIN_CLIENT&&new URL(this.issuer).protocol==='https:'?(await this.external.list(parseId(client.clientId))).filter(p=>p.enabled&&p.kind!=='wechat_mini'):[]
      const allowedExternal=[]
      for(const p of external)if((!bindingOnly||p.kind==='wecom_web')&&await this.access.canUseChannel(parseId(client.clientId),p.kind as ProviderKind))allowedExternal.push(p)
      const buttons=allowedExternal.map(p=>'<form action="'+action+'" method="post">'+hidden+'<button name="provider" value="'+p.kind+'">'+escape(p.kind==='wecom_web'?(bindingOnly?'使用企业微信授权':'企业微信扫码 · '+p.name):p.name)+'</button></form>').join('')
      let passwordRegister=''
      if(!bindingOnly&&!passwordSetup&&client.clientId!==ADMIN_CLIENT){
        const appId=parseId(client.clientId)
        if(await this.access.canUseChannel(appId,'password','registration')){
          const fields=await this.registrationForm(appId,true)
          passwordRegister=fields===null?'<hr><p>注册字段尚未配置完整（必填字段需有写权限），请联系管理员。</p>':'<hr><details'+(error?' open':'')+'><summary>没有统一账号？注册新账号</summary><p>注册新人员及密码账号；已有人员请联系管理员核验。</p><form action="'+action+'" method="post">'+hidden+fields+'<label>设置密码（至少 12 个字符）<input name="password" type="password" required minlength="12" maxlength="512" autocomplete="new-password"></label><button name="mode" value="register_password">注册并进入应用</button></form></details>'
        }
      }
      const passwordAllowed=client.clientId===ADMIN_CLIENT||await this.access.canUseChannel(parseId(client.clientId),'password')
      const setupButtons=!bindingOnly&&!passwordSetup&&passwordAllowed&&allowedExternal.length?'<hr><details><summary>已绑定第三方身份？设置个人密码</summary><p>重新验证已绑定的身份，可替换默认初始密码，不会重置已设置的个人密码。</p>'+allowedExternal.map(p=>'<form action="'+action+'" method="post">'+hidden+'<input type="hidden" name="mode" value="initialize_password_start"><button name="provider" value="'+p.kind+'">'+escape(p.kind==='wecom_web'?'企业微信验证':p.name)+'</button></form>').join('')+'</details>':''
      if(!bindingOnly&&!passwordSetup&&!passwordAllowed&&!allowedExternal.length)return response(res,403,intro+message+'<p>当前应用未启用普通网页登录方式，请从已配置的专用入口登录或联系管理员。</p>',formOrigins)
      return response(res,200,intro+message+(passwordSetup?'<p>请先使用已绑定的第三方身份进行重新验证。</p>':bindingOnly?'<p>请先完成企业微信身份验证。</p>':passwordAllowed?'<form action="'+action+'" method="post">'+hidden+loginFields+'<button type="submit">登录</button></form>':'')+buttons+passwordRegister+setupButtons,[...formOrigins,'https://open.weixin.qq.com','https://login.work.weixin.qq.com'])
    }
    return response(res,400,'<p>该登录方式暂不支持。</p>')
  }
  async handle(req:IncomingMessage,res:ServerResponse){
    // oidc-provider trusts forwarded headers globally when proxy=true. Never
    // allow an untrusted peer to reach it in that mode.
    if(this.trustProxy.enabled&&!this.trustProxy.contains(req.socket.remoteAddress))return response(res,403,'<p>请求未经过可信代理。</p>')
    try{
      const url=new URL(req.url??'/',this.issuer),path=url.pathname
      const portalCallback=path.match(/^\/interaction\/([a-zA-Z0-9_-]{1,200})\/personal$/)
      if(portalCallback){await this.completePortal(req,res,portalCallback[1],url.searchParams);return}
      const workbenchCallback=path.match(/^\/interaction\/([a-zA-Z0-9_-]{1,200})\/workbench$/)
      if(workbenchCallback){await this.completeWorkbench(req,res,workbenchCallback[1],url.searchParams);return}
      if(req.method==='POST'&&path==='/token'&&!await this.limit('token:'+this.requestIp(req),60,60))return response(res,429,'<p>请求过于频繁。</p>')
      const match=path.match(/^\/interaction\/([a-zA-Z0-9_-]{1,200})(\/external)?$/)
      if(!match){await this.callback(req,res);return}
      const uid=match[1]
      if(match[2]){
        if(req.method!=='GET')throw new Error('Invalid callback')
        const details=await this.provider.interactionDetails(req,res)
        const params=new URL(req.url??'/',this.issuer).searchParams
        const state=params.get('state'),code=params.get('code')
        if(details.uid!==uid||details.params.authsys_workbench==='1'||details.prompt.name!=='login'||!state||!code)throw new Error('Invalid callback')
        const stored=await this.redis.getDel(this.prefix+'external:'+digest(state))
        if(!stored)throw new Error('Invalid state')
        const pending=JSON.parse(stored) as {uid:string;clientId:string;provider:ProviderKind;stamp:string;passwordSetup?:boolean}
        if(pending.uid!==uid||pending.clientId!==String(details.params.client_id)||(details.params.authsys_bind==='wecom'&&pending.provider!=='wecom_web'))throw new Error('Invalid state')
        if(!await this.access.canUseChannel(parseId(pending.clientId),pending.provider))throw new Error('Login channel disabled')
        await this.external.requireBinding(parseId(pending.clientId),pending.provider,pending.stamp)
        const verified=await this.external.verify(parseId(pending.clientId),pending.provider,code)
        const identity={provider:verified.provider,namespace:verified.namespace,subject:verified.subject}
        await this.external.requireBinding(parseId(pending.clientId),pending.provider,pending.stamp)
        if(!await this.access.canUseChannel(parseId(pending.clientId),pending.provider))throw new Error('Login channel disabled')
        let account
        if(pending.provider==='wechat_web'&&verified.unionId&&verified.unionScope){
          const appId=parseId(pending.clientId)
          try{account=(await this.accounts.wechatIdentity(OperationSource.fromVerifiedPrincipal({kind:'application',appId}),this.persons,{identity,stamp:pending.stamp,channel:'wechat_web',unionId:verified.unionId,unionScope:verified.unionScope},{lookupOnly:true})).account}
          catch(error){if((error as {code?:string})?.code!=='IDENTITY_NOT_BOUND')throw error;account=null}
        }else account=await this.accounts.resolveVerified(identity)
        if(details.params.authsys_setup_password==='1'||pending.passwordSetup===true){
          if(!account||(account.hasPassword&&!account.initialPassword)||!await this.access.canUseChannel(parseId(pending.clientId),'password')||!await this.admitLogin(account.personId,pending.clientId,pending.provider,identity))return response(res,403,'<h1>统一认证中心</h1><p>当前身份未绑定、已有密码或无应用权限。请使用普通登录，或联系管理员。</p>')
          await this.redis.set(this.pendingKey(uid),this.secrets.seal({clientId:pending.clientId,kind:pending.provider,stamp:pending.stamp,identity,passwordSetupAccountId:account.personId},'pending:'+uid),{EX:600})
          this.workbenchRedirect(res,'/oidc/interaction/'+uid);return
        }
        if(account){
          if(!await this.admitLogin(account.personId,pending.clientId,pending.provider,identity)){if(details.params.authsys_bind==='wecom')return response(res,403,'<h1>统一认证中心</h1><p>当前人员没有此应用的访问权限，请联系管理员。</p>');await this.provider.interactionFinished(req,res,{error:'access_denied',error_description:'Application access denied'},{mergeWithLastSubmission:false});return}
          await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:['federated']}},{mergeWithLastSubmission:false});return
        }
        await this.redis.set(this.pendingKey(uid),this.secrets.seal({clientId:pending.clientId,kind:pending.provider,stamp:pending.stamp,identity,unionId:verified.unionId,unionScope:verified.unionScope},'pending:'+uid),{EX:600})
        res.writeHead(303,{Location:'/oidc/interaction/'+uid,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return
      }
      if(req.method==='GET'){await this.render(req,res,uid);return}
      if(req.method!=='POST'||req.headers.origin!==new URL(this.issuer).origin){response(res,403,'<p>请求被拒绝。</p>');return}
      const details=await this.provider.interactionDetails(req,res)
      if(details.uid!==uid)throw new Error('Invalid interaction')
      const workbench=details.params.authsys_workbench==='1',bindingOnly=details.params.authsys_bind==='wecom',passwordSetup=details.params.authsys_setup_password==='1'
      const data=await form(req)
      const expected=await this.redis.getDel(this.prefix+'csrf:'+digest(uid)),provided=data.get('csrf')??''
      if(!expected||Buffer.byteLength(expected)!==Buffer.byteLength(provided)||!timingSafeEqual(Buffer.from(expected),Buffer.from(provided))){response(res,403,'<p>登录请求已失效，请重新开始。</p>');return}
      const clientId=String(details.params.client_id)
      if(details.prompt.name==='login'){
        const pending=await this.pending(uid)
        const mode=data.get('mode')
        if(clientId===ADMIN_CLIENT){
          const proof=await this.portalPending(uid)
          if(proof){
            if(mode!=='portal_initialize'||data.has('provider')||data.has('portal_provider')||data.has('username'))throw new Error('Invalid personal password setup')
            if(data.get('password')!==data.get('confirmPassword')){await this.render(req,res,uid,'两次输入的密码不一致。');return}
            if(!await this.limit('password-setup:'+proof.accountId,5,600))return response(res,429,'<p>密码设置尝试过于频繁，请稍后重试。</p>')
            const accountId=parseId(proof.accountId)
            try{await this.accounts.setPortalPasswordVerified(OperationSource.fromVerifiedPrincipal({kind:'personal',accountId}),accountId,proof.identity,parseId(proof.providerId),proof.stamp,data.get('password')??'')}catch{await this.render(req,res,uid,'无法设置密码，请检查密码长度且不要使用默认初始密码，或联系管理员。');return}
            await this.redis.del(this.portalPendingKey(uid))
            await this.provider.interactionFinished(req,res,{login:{accountId:proof.accountId,amr:['federated']}},{mergeWithLastSubmission:false});return
          }
          if(data.has('portal_provider')){
            if(mode||data.has('provider')||data.has('username')||data.has('password')||new URL(this.issuer).protocol!=='https:')throw new Error('Invalid personal login')
            if(!await this.limit('portal-ip:'+this.requestIp(req),20,60))return response(res,429,'<p>认证请求过于频繁，请稍后重试。</p>')
            const providerId=parseId(data.get('portal_provider')),state=randomBytes(32).toString('base64url')
            const stamp=await this.external.portalStamp(providerId)
            const target=await this.external.portalAuthorizationUrl(providerId,this.issuer+'/interaction/'+uid+'/personal',state)
            await this.external.requirePortalBinding(providerId,stamp)
            await this.redis.set(this.prefix+'portal-external:'+digest(state),JSON.stringify({uid,providerId:String(providerId),stamp}),{EX:600})
            res.writeHead(303,{Location:target,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return
          }
          if(mode||data.has('provider'))throw new Error('Invalid personal login')
        }else if(data.has('portal_provider')||mode==='portal_initialize')throw new Error('Invalid application login')
        if(workbench){
          if(!pending||(mode!=='bind'&&mode!=='register')||data.has('provider'))throw new Error('Workbench requires verified platform identity')
          await this.requireWorkbenchBinding(details,pending)
        }
        if(passwordSetup||pending?.passwordSetupAccountId){
          if(pending){
            if(mode!=='initialize_password'||data.has('provider')||pending.clientId!==clientId||!pending.passwordSetupAccountId)throw new Error('Invalid password initialization')
            const appId=parseId(clientId),accountId=parseId(pending.passwordSetupAccountId),password=data.get('password')??''
            if(password!==data.get('confirmPassword')){await this.render(req,res,uid,'两次输入的密码不一致。');return}
            await this.external.requireBinding(appId,pending.kind,pending.stamp)
            if(!await this.allowed(accountId,clientId))throw new Error('Application access denied')
            if(!await this.limit('password-setup:'+accountId,5,600))return response(res,429,'<p>密码设置尝试过于频繁，请稍后重试。</p>')
            const source=OperationSource.fromVerifiedPrincipal({kind:'user',appId,accountId})
            try{await this.accounts.setInitialPasswordVerified(source,accountId,pending.identity,pending.kind,pending.stamp,password)}catch{await this.render(req,res,uid,'无法设置密码，请检查密码长度且不要使用默认初始密码，或联系管理员。');return}
            await this.redis.del(this.pendingKey(uid))
            await this.provider.interactionFinished(req,res,{login:{accountId:String(accountId),amr:['federated']}},{mergeWithLastSubmission:false});return
          }
          if(!data.has('provider')||mode)throw new Error('Fresh external identity required')
        }
        if((pending&&mode!=='bind'&&mode!=='register')||(bindingOnly&&!pending&&(!data.has('provider')||data.get('provider')!=='wecom_web'))||(bindingOnly&&pending&&mode!=='bind'&&mode!=='register'))throw new Error('Verified binding required')
        const provider=data.get('provider') as ProviderKind|null
        if(provider){
          if(pending||clientId===ADMIN_CLIENT||!PROVIDERS.includes(provider)||provider==='wechat_mini')throw new Error('Invalid provider')
          if(!await this.access.canUseChannel(parseId(clientId),provider))throw new Error('Login channel disabled')
          const setup=passwordSetup||mode==='initialize_password_start'
          if(setup&&(bindingOnly||!await this.access.canUseChannel(parseId(clientId),'password')))throw new Error('Password initialization unavailable')
          const state=randomBytes(32).toString('base64url')
          const stamp=await this.external.bindingStamp(parseId(clientId),provider)
          const target=await this.external.authorizationUrl(parseId(clientId),provider,this.issuer+'/interaction/'+uid+'/external',state)
          await this.external.requireBinding(parseId(clientId),provider,stamp)
          await this.redis.set(this.prefix+'external:'+digest(state),JSON.stringify({uid,clientId,provider,stamp,passwordSetup:setup}),{EX:600})
          res.writeHead(303,{Location:target,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return
        }
        if(mode==='register_password'){
          if(workbench||bindingOnly||pending||clientId===ADMIN_CLIENT||data.has('provider'))throw new Error('Invalid registration')
          const appId=parseId(clientId)
          if(!await this.access.canUseChannel(appId,'password','registration')||await this.registrationForm(appId,true)===null){await this.render(req,res,uid,'当前应用不允许密码自主注册。');return}
          if(!await this.limit('registration-ip:'+this.requestIp(req),10,600)||!await this.limit('registration-app:'+clientId,100,600))return response(res,429,'<p>注册请求过于频繁，请稍后重试。</p>')
          let account
          try{
            const input=await this.registrationValues(appId,data)
            account=await this.accounts.registerPassword(OperationSource.fromVerifiedPrincipal({kind:'application',appId}),this.persons,input,data.get('password')??'')
          }catch{await this.render(req,res,uid,'无法注册。请检查邮箱、密码和资料；已有人员档案请联系管理员核验。');return}
          if(!await this.admitLogin(account.personId,clientId,'password',undefined,true))return response(res,403,'<h1>统一认证中心</h1><p>注册成功，账号已激活；当前应用需要管理员授权。</p>')
          await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:['pwd']}},{mergeWithLastSubmission:false});return
        }
        if(mode==='register'){
          if(!pending||pending.clientId!==clientId||data.has('provider'))throw new Error('Invalid registration')
          const appId=parseId(clientId)
          if(!await this.access.canUseChannel(appId,workbench?'wecom_workbench':pending.kind,'registration')){await this.render(req,res,uid,'当前应用或登录渠道已关闭注册。','register');return}
          if(await this.registrationForm(appId)===null){await this.render(req,res,uid,'注册字段尚未配置完整（必填字段需有写权限），请联系管理员。','register');return}
          let account
          try{
            const input=await this.registrationValues(appId,data)
            if(workbench)await this.requireWorkbenchBinding(details,pending)
            await this.external.requireBinding(appId,pending.kind,pending.stamp)
            const source=OperationSource.fromVerifiedPrincipal({kind:'application',appId})
            account=pending.kind==='wechat_web'&&pending.unionId&&pending.unionScope?(await this.accounts.wechatIdentity(source,this.persons,{identity:pending.identity,stamp:pending.stamp,channel:'wechat_web',unionId:pending.unionId,unionScope:pending.unionScope},{registration:input})).account:await this.accounts.registerExternal(source,this.persons,input,pending.identity,workbench?'wecom_workbench':pending.kind)
          }catch{await this.render(req,res,uid,'无法注册。请检查邮箱及填写资料；已有档案请联系管理员核验，或登录已有账号。','register');return}
          await this.redis.del(this.pendingKey(uid))
          if(!await this.admitLogin(account.personId,clientId,workbench?'wecom_workbench':pending.kind,pending.identity,true)){
            if(workbench||bindingOnly)return response(res,403,'<h1>统一认证中心</h1><p>注册成功，统一账号已激活并绑定第三方身份。</p><p>当前应用需要管理员授权。请获得访问权限后重新打开应用，无需再次注册。</p>')
            await this.provider.interactionFinished(req,res,{error:'access_denied',error_description:'Registration complete; application access requires authorization'},{mergeWithLastSubmission:false});return
          }
          await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:['federated']}},{mergeWithLastSubmission:false});return
        }
        if(!pending&&clientId!==ADMIN_CLIENT&&!await this.access.canUseChannel(parseId(clientId),'password'))throw new Error('Password login disabled')
        if(pending&&!await this.access.canUseChannel(parseId(clientId),workbench?'wecom_workbench':pending.kind))throw new Error('Login channel disabled')
        const username=data.get('username')??'',password=data.get('password')??''
        if(!await this.limit('login-ip:'+this.requestIp(req),20,60)||!await this.limit('login-user:'+(normalizeLogin(username)??username.toLowerCase()),10,60)){response(res,429,'<p>登录尝试过于频繁。</p>');return}
        let account
        try{account=await this.accounts.authenticate(username,password)}catch{await this.render(req,res,uid,'用户名或密码错误；如使用默认初始密码，请先通过已绑定第三方身份设置个人密码。',mode==='bind'?'bind':undefined);return}
        const joining=mode==='bind'&&pending&&pending.clientId===clientId
        const permitted=joining?(await this.allowed(parseId(account.personId),clientId)||await this.access.canAutoJoin(parseId(account.personId),parseId(clientId),workbench?'wecom_workbench':pending.kind,pending.identity)):await this.admitLogin(account.personId,clientId,'password')
        if(!permitted){
          if(workbench||bindingOnly){await this.render(req,res,uid,'当前账号没有此应用的访问权限，请联系管理员。',mode==='bind'?'bind':undefined);return}
          await this.provider.interactionFinished(req,res,{error:'access_denied',error_description:'Application access denied'},{mergeWithLastSubmission:false});return
        }
        if(mode==='bind'){
          if(!pending||pending.clientId!==clientId)throw new Error('Invalid binding')
          if(workbench)await this.requireWorkbenchBinding(details,pending)
          await this.external.requireBinding(parseId(clientId),pending.kind,pending.stamp)
          const source=OperationSource.fromVerifiedPrincipal({kind:'user',appId:parseId(clientId),accountId:parseId(account.personId)})
          try{if(pending.kind==='wechat_web'&&pending.unionId&&pending.unionScope)await this.accounts.wechatIdentity(source,this.persons,{identity:pending.identity,stamp:pending.stamp,channel:'wechat_web',unionId:pending.unionId,unionScope:pending.unionScope},{bindUsername:username,bindPassword:password});else await this.accounts.bindVerified(source,parseId(account.personId),pending.identity);await this.redis.del(this.pendingKey(uid))}catch{await this.render(req,res,uid,'无法绑定该第三方身份。','bind');return}
          if(!await this.admitLogin(account.personId,clientId,workbench?'wecom_workbench':pending.kind,pending.identity))return response(res,403,'<h1>统一认证中心</h1><p>当前账号没有此应用的访问权限，请联系管理员。</p>')
        }
        await this.provider.interactionFinished(req,res,{login:{accountId:account.personId,amr:mode==='bind'?['federated','pwd']:['pwd']}},{mergeWithLastSubmission:false})
        return
      }
      if(details.prompt.name==='consent'){
        await this.finishConsent(req,res,details,data.get('decision')==='allow');return
      }
      response(res,400,'<p>不支持的操作。</p>')
    }catch{if(!res.headersSent)response(res,400,'<p>认证请求无法完成，请重新开始。</p>');else if(!res.writableEnded)res.end()}
  }
  async principal(header:unknown):Promise<BearerPrincipal>{
    if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]{20,512}$/i.test(header))throw new Error('UNAUTHENTICATED')
    const value=header.slice(7)
    const token=await this.provider.AccessToken.find(value)
    if(token&&token.isValid&&token.clientId&&!token.jkt&&!token['x5t#S256']){
      const grant=await this.provider.Grant.find(token.grantId)
      if(!grant?.isValid||grant.accountId!==token.accountId||grant.clientId!==token.clientId)throw new Error('UNAUTHENTICATED')
      const accountId=parseId(token.accountId)
      if(!await this.allowed(accountId,token.clientId))throw new Error('FORBIDDEN')
      return token.clientId===ADMIN_CLIENT?{kind:await this.access.administrator(accountId)?'administrator':'personal',accountId}:{kind:'user',accountId,appId:parseId(token.clientId)}
    }
    const application=await this.provider.ClientCredentials.find(value)
    if(application?.isValid&&application.clientId&&!application.jkt&&!application['x5t#S256']){
      const appId=parseId(application.clientId)
      if((await this.access.getApp(appId)).status!=='active')throw new Error('FORBIDDEN')
      return {kind:'application',appId}
    }
    throw new Error('UNAUTHENTICATED')
  }
  async currentSession(header:unknown){
    const principal=await this.principal(header)
    if(principal.kind==='application')throw new Error('FORBIDDEN')
    const token=await this.provider.AccessToken.find((header as string).slice(7))
    if(!token?.sessionUid)throw new Error('NOT_FOUND')
    return {principal,sessionId:token.sessionUid}
  }
  source(principal:BearerPrincipal){return OperationSource.fromVerifiedPrincipal(principal)}
}
