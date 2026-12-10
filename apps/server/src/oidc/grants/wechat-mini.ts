import {errors,type TokenEndpointGrantContext} from 'oidc-provider'
import {normalizeLogin} from '#src/account/email'
import {OperationSource} from '#src/common/operation-source'
import {parseId} from '#src/common/id'
import {digest} from '#src/oidc/secrets'
import {ADMIN_CLIENT} from '#src/oidc/registry.service'
import {MINI_GRANT} from '#src/oidc/mini-grant'
import {identityKey} from '#src/authentication/contracts'
import type {GrantServices} from '#src/oidc/grants/contracts'
export async function miniLogin(services:GrantServices,ctx:TokenEndpointGrantContext){
    const client=ctx.oidc.client,params=ctx.oidc.params
    if(client.clientId===ADMIN_CLIENT||client.clientAuthMethod!=='client_secret_basic')throw new errors.UnauthorizedClient('Mini program requires an authenticated confidential backend')
    const code=params.wechat_code,nonce=params.nonce,registration=params.registration
    if(typeof code!=='string'||!code||code.length>512||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))throw new errors.InvalidRequest('wechat_code and random nonce required')
    const appId=parseId(client.clientId)
    if(!await services.access.canUseChannel(appId,'wechat_mini'))throw new errors.UnauthorizedClient('Login channel disabled')
    if(!await services.limit('mini:'+services.requestIp(ctx.req)+':'+client.clientId,30,60))throw new errors.InvalidGrant('Too many attempts')
    // Reserve before the upstream request. A failed request requires a new wx.login code.
    if(await services.redis.set(services.prefix+'mini-used:'+digest(client.clientId+':'+code),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Code already used')
    const phoneCode=params.phone_code,bindUsername=params.bind_username,bindPassword=params.bind_password,newPassword=params.new_password,expectedSub=params.expected_sub
    if((registration!==undefined)!==(newPassword!==undefined))throw new errors.InvalidRequest('Registration requires a personal password; password cannot be set during login')
    if((expectedSub!==undefined&&(typeof expectedSub!=='string'||!/^\d{1,19}$/.test(expectedSub)||registration!==undefined||bindUsername!==undefined))||(phoneCode!==undefined&&(typeof phoneCode!=='string'||!phoneCode||phoneCode.length>512))||
       ((bindUsername!==undefined)!==(bindPassword!==undefined))||
       (bindUsername!==undefined&&(typeof bindUsername!=='string'||bindUsername.length>254||typeof bindPassword!=='string'||bindPassword.length>512||registration!==undefined||newPassword!==undefined))||
       (newPassword!==undefined&&(typeof newPassword!=='string'||newPassword.length>512)))throw new errors.InvalidRequest('Invalid mini credential parameters')
    if((phoneCode!==undefined||bindUsername!==undefined||newPassword!==undefined)&&new URL(services.issuer).protocol!=='https:')throw new errors.InvalidRequest('HTTPS required')
    if(bindUsername!==undefined&&(!await services.limit('mini-bind:'+services.requestIp(ctx.req),5,600)||!await services.limit('mini-bind-user:'+(normalizeLogin(String(bindUsername))??'invalid'),10,600)))throw new errors.InvalidGrant('Too many attempts')
    let account
    try{
      const stamp=await services.external.bindingStamp(appId,'wechat_mini')
      const verified=await services.external.verify(appId,'wechat_mini',code)
      const identity=identityKey(verified)
      await services.external.requireBinding(appId,'wechat_mini',stamp)
      let phone:string|undefined
      if(typeof phoneCode==='string'){
        if(await services.redis.set(services.prefix+'mini-phone-used:'+digest(identity.namespace+':'+phoneCode),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Phone code already used')
        phone=await services.external.verifyPhone(appId,'wechat_mini',phoneCode,stamp)
      }
      let input:Record<string,unknown>|undefined,formRevision:string|undefined
      if(registration!==undefined){
        if(typeof registration!=='string'||Buffer.byteLength(registration)>8192)throw new errors.InvalidRequest('Registration payload too large')
        try{input=JSON.parse(registration)}catch{throw new errors.InvalidRequest('Invalid registration JSON')}
        if(!input||typeof input!=='object'||Array.isArray(input))throw new errors.InvalidRequest('Invalid registration JSON')
        const {expectedFields,...profile}=input
        if(expectedFields!==undefined&&(typeof expectedFields!=='string'||!/^([a-f0-9]{64})$/.test(expectedFields)))throw new errors.InvalidRequest('Invalid field revision')
        formRevision=expectedFields as string|undefined;input=profile
        // The common registration transaction applies verified mobile and checks current field permissions.
      }
      const source=OperationSource.fromVerifiedPrincipal({kind:'application',appId})
      const result=await services.accounts.resolveFederated(source,services.persons,{identity:verified,stamp,channel:'wechat_mini',phone},{registration:input,formRevision,bindUsername:bindUsername as string|undefined,bindPassword:bindPassword as string|undefined,newPassword:newPassword as string|undefined,expectedSub:expectedSub as string|undefined})
      account=result.account
      if(!await services.admitLogin(account.personId,client.clientId,'wechat_mini',identity,result.registered))throw new errors.AccessDenied('Application access denied')
    }catch(error){
      if(error instanceof errors.InvalidGrant||error instanceof errors.InvalidRequest||error instanceof errors.AccessDenied)throw error
      const reason=(error as {code?:string})?.code
      if(reason==='CONCURRENT_MODIFICATION')throw Object.assign(new errors.InvalidGrant(),{error_description:'registration_fields_changed'})
      if(reason==='REGISTRATION_REQUIRED')throw Object.assign(new errors.InvalidGrant(),{error_description:'registration_required'})
      if(reason==='PHONE_BINDING_REQUIRED')throw Object.assign(new errors.InvalidGrant(),{error_description:'account_binding_required'})
      if(reason==='IDENTITY_CONFLICT'||reason==='PHONE_CHANGE_REQUIRES_ADMIN')throw Object.assign(new errors.InvalidGrant(),{error_description:'identity_conflict'})
      if(reason==='INVALID_CREDENTIALS')throw Object.assign(new errors.InvalidGrant(),{error_description:'binding_credentials_invalid'})
      if(reason==='INVALID_USERNAME'||reason==='REGISTRATION_LOGIN_REQUIRED')throw Object.assign(new errors.InvalidGrant(),{error_description:'login_identifier_required'})
      if(reason==='REGISTRATION_CLOSED'||reason==='FORBIDDEN')throw new errors.AccessDenied('Registration or login channel disabled')
      throw new errors.InvalidGrant('External login or registration failed')
    }
    return services.issueExternalSession(ctx,account.personId,nonce,MINI_GRANT)
  }
