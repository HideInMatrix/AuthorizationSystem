import {randomBytes} from 'node:crypto'
import type * as OIDC from 'openid-client'
import {AuthError,type AuthClientOptions,type PersonInput,type WorkbenchInput} from './index.js'
import type {NodeIdentity} from './identity-context.js'

export type UserProfile={sub:string;identities?:readonly NodeIdentity[];[key:string]:unknown}
export type UserSession={sub:string;accessToken:string;expiresAt:number;profile:UserProfile}
export type LoginChallenge={authorizationUrl:string;redirectUri:string;state:string;nonce:string;verifier:string;expiresAt:number}
export type WorkbenchChallenge={authorizationUrl:string;state:string;nonce:string;expiresAt:number}
type MiniBase={code:string;phoneCode?:string}
export type MiniLoginInput=MiniBase&(
 {registration:Omit<PersonInput,'password'>;newPassword:string;bindUsername?:never;bindPassword?:never;expectedSub?:never}|
 {bindUsername:string;bindPassword:string;registration?:never;newPassword?:never;expectedSub?:never}|
 {expectedSub?:string;registration?:never;newPassword?:never;bindUsername?:never;bindPassword?:never})
const random=()=>randomBytes(32).toString('base64url')
const reasons=new Set(['registration_required','account_binding_required','identity_conflict','binding_credentials_invalid','login_identifier_required','registration_fields_changed','identity_not_bound'])
function safe(error:unknown):never{
 if(error instanceof AuthError)throw error
 const e=error as {error?:unknown;error_description?:unknown;status?:unknown;code?:unknown}
 const reason=typeof e?.error_description==='string'&&reasons.has(e.error_description)?e.error_description:
  typeof e?.error==='string'&&['invalid_client','unauthorized_client','invalid_grant','access_denied','invalid_request','unsupported_grant_type','invalid_token'].includes(e.error)?e.error:undefined
 throw new AuthError('oauth','User authentication failed',reason==='access_denied'?403:reason==='invalid_client'||reason==='invalid_token'?401:undefined,typeof e?.status==='number'?e.status:undefined,reason)
}
function callback(value:string,allowLocal?:boolean){
 let url:URL
 try{url=new URL(value)}catch{throw new AuthError('validation','Invalid callback URL')}
 if(url.username||url.password||url.hash||url.protocol!=='https:'&&!(allowLocal&&url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw new AuthError('validation','Invalid callback URL')
 return url
}
function subject(value:unknown):value is string{return typeof value==='string'&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n}
export function createUserAuth(options:AuthClientOptions,startWorkbench:(input:WorkbenchInput)=>Promise<{authorizationUrl:string;state:string;expiresIn:number}>){
 let pending:Promise<{oidc:typeof OIDC;config:OIDC.Configuration}>|undefined
 const issuer=options.baseUrl+'/oidc'
 async function connection(){
  if(!pending){
   const flight=(async()=>{
    const oidc=await import('openid-client')
    const config=await oidc.discovery(new URL(issuer),options.clientId,options.clientSecret,oidc.ClientSecretBasic(options.clientSecret),{timeout:(options.timeoutMs??15000)/1000,execute:[...(options.allowInsecureLocalhost&&issuer.startsWith('http:')?[oidc.allowInsecureRequests]:[]),oidc.enableNonRepudiationChecks]})
    const metadata=config.serverMetadata()
    // Never send application secrets or user tokens to arbitrary discovered endpoints.
    if(metadata.issuer!==issuer||metadata.token_endpoint!==issuer+'/token'||metadata.authorization_endpoint!==issuer+'/auth'||metadata.userinfo_endpoint!==issuer+'/me'||metadata.jwks_uri!==issuer+'/jwks'||metadata.revocation_endpoint!==issuer+'/token/revocation')throw new AuthError('protocol','Unexpected authorization center endpoints')
    config.timeout=(options.timeoutMs??15000)/1000
    return {oidc,config}
   })()
   pending=flight;void flight.catch(()=>{if(pending===flight)pending=undefined})
  }
  return pending
 }
 async function session(oidc:typeof OIDC,config:OIDC.Configuration,tokens:OIDC.TokenEndpointResponse&OIDC.TokenEndpointResponseHelpers,nonce:string):Promise<UserSession>{
  const claims=tokens.claims()
  if(!claims||!subject(claims.sub)||claims.nonce!==nonce||!tokens.id_token||tokens.token_type.toLowerCase()!=='bearer'||!Number.isFinite(tokens.expires_in)||tokens.expires_in!<=0)throw new AuthError('protocol','Invalid user token claims')
  const expiresAt=Date.now()+Math.min(tokens.expires_in!,600)*1000
  const profile=await oidc.fetchUserInfo(config,tokens.access_token,claims.sub)
  return {sub:claims.sub,accessToken:tokens.access_token,expiresAt,profile:profile as UserProfile}
 }
 return {
  /** Store the returned challenge server-side, bound to the originating browser session; consume once. */
  async begin(redirectUri:string,channel:'default'|'wecom_workbench'|'wecom_bind'='default'):Promise<LoginChallenge>{
   try{
    callback(redirectUri,options.allowInsecureLocalhost)
    const {oidc,config}=await connection(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier()
    const authorizationUrl=oidc.buildAuthorizationUrl(config,{redirect_uri:redirectUri,response_type:'code',scope:'openid profile',state,nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',...(channel==='wecom_workbench'?{prompt:'login',authsys_workbench:'1'}:channel==='wecom_bind'?{prompt:'login',authsys_bind:'wecom'}:{})}).href
    return {authorizationUrl,redirectUri,state,nonce,verifier,expiresAt:Date.now()+600000}
   }catch(error){safe(error)}
  },
  async complete(currentUrl:string,challenge:LoginChallenge):Promise<UserSession>{
   try{
    const url=callback(currentUrl,options.allowInsecureLocalhost),expected=callback(challenge.redirectUri,options.allowInsecureLocalhost)
    if(challenge.expiresAt<=Date.now()||url.origin!==expected.origin||url.pathname!==expected.pathname||url.searchParams.getAll('state').length!==1||url.searchParams.get('state')!==challenge.state)throw new AuthError('validation','Invalid or expired browser login challenge')
    const {oidc,config}=await connection()
    const tokens=await oidc.authorizationCodeGrant(config,url,{expectedState:challenge.state,expectedNonce:challenge.nonce,pkceCodeVerifier:challenge.verifier})
    return await session(oidc,config,tokens,challenge.nonce)
   }catch(error){safe(error)}
  },
  async mini(input:MiniLoginInput):Promise<UserSession>{
   try{
    if(typeof input.code!=='string'||!input.code||input.code.length>512)throw new AuthError('validation','A fresh WeChat code is required')
    const {oidc,config}=await connection(),nonce=random(),params=new URLSearchParams({wechat_code:input.code,nonce})
    if(input.phoneCode!==undefined)params.set('phone_code',input.phoneCode)
    if(input.registration!==undefined){params.set('registration',JSON.stringify(input.registration));params.set('new_password',input.newPassword)}
    if(input.bindUsername!==undefined){params.set('bind_username',input.bindUsername);params.set('bind_password',input.bindPassword)}
    if(input.expectedSub!==undefined)params.set('expected_sub',input.expectedSub)
    const tokens=await oidc.genericGrantRequest(config,'urn:authsys:grant-type:wechat-mini-code',params)
    return await session(oidc,config,tokens,nonce)
   }catch(error){safe(error)}
  },
  async beginWorkbench(redirectUri:string):Promise<WorkbenchChallenge>{
   const nonce=random(),result=await startWorkbench({redirectUri,nonce})
   return {authorizationUrl:result.authorizationUrl,state:result.state,nonce,expiresAt:Date.now()+result.expiresIn*1000}
  },
  async completeWorkbench(code:string,state:string,challenge:WorkbenchChallenge):Promise<UserSession>{
   try{
    if(challenge.expiresAt<=Date.now()||challenge.state!==state)throw new AuthError('validation','Invalid workbench state')
    const {oidc,config}=await connection()
    const tokens=await oidc.genericGrantRequest(config,'urn:authsys:grant-type:wecom-workbench-code',{wecom_code:code,wecom_state:state,nonce:challenge.nonce})
    return await session(oidc,config,tokens,challenge.nonce)
   }catch(error){safe(error)}
  },
  async profile(user:UserSession):Promise<UserProfile>{
   try{if(user.expiresAt<=Date.now())throw new AuthError('validation','User session expired',401)
    const {oidc,config}=await connection()
    return await oidc.fetchUserInfo(config,user.accessToken,user.sub) as UserProfile
   }catch(error){safe(error)}
  },
  async revoke(user:UserSession):Promise<void>{
   try{const {oidc,config}=await connection();await oidc.tokenRevocation(config,user.accessToken,{token_type_hint:'access_token'})}catch(error){safe(error)}
  }
 }
}
export type UserAuth=ReturnType<typeof createUserAuth>
