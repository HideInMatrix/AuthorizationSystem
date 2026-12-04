import {errors,type TokenEndpointGrantContext} from 'oidc-provider'
import {parseId} from '#src/common/id'
import {digest} from '#src/oidc/secrets'
import {ADMIN_CLIENT} from '#src/oidc/registry.service'
import {WECOM_WORKBENCH_GRANT} from '#src/oidc/mini-grant'
import type {GrantServices} from '#src/oidc/grants/contracts'
export async function workbenchLogin(services:GrantServices,ctx:TokenEndpointGrantContext){
    const client=ctx.oidc.client,params=ctx.oidc.params
    if(client.clientId===ADMIN_CLIENT||client.clientAuthMethod!=='client_secret_basic')throw new errors.UnauthorizedClient('Confidential application required')
    const code=params.wecom_code,state=params.wecom_state,nonce=params.nonce
    if(typeof code!=='string'||!code||code.length>512||typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)||typeof nonce!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))throw new errors.InvalidRequest('wecom_code, wecom_state and nonce required')
    const appId=parseId(client.clientId)
    if(!await services.access.canUseChannel(appId,'wecom_workbench'))throw new errors.UnauthorizedClient('Login channel disabled')
    if(!await services.limit('wecom-code:'+client.clientId+':'+services.requestIp(ctx.req),60,60))throw new errors.InvalidGrant('Too many attempts')
    const stored=await services.redis.getDel(services.prefix+'wecom-state:'+digest(appId+':'+state))
    if(!stored)throw new errors.InvalidGrant('Invalid or expired authorization state')
    const pending=JSON.parse(stored) as {redirectUri:string;nonce:string;authorizationUrl:string;stamp:string}
    if(pending.nonce!==nonce||!(client.redirectUris??[]).includes(pending.redirectUri))throw new errors.InvalidGrant('Authorization state mismatch')
    let account
    try{
      await services.external.requireBinding(appId,'wecom_web',pending.stamp)
      if(await services.external.authorizationUrl(appId,'wecom_web',pending.redirectUri,state,true)!==pending.authorizationUrl)throw new errors.InvalidGrant('Authorization configuration changed')
      if(await services.redis.set(services.prefix+'wecom-used:'+digest(client.clientId+':'+code),'1',{NX:true,EX:600})!=='OK')throw new errors.InvalidGrant('Code already used')
      const identity=await services.external.verify(appId,'wecom_web',code)
      await services.external.requireBinding(appId,'wecom_web',pending.stamp)
      if(!await services.access.canUseChannel(appId,'wecom_workbench'))throw new errors.AccessDenied('Login channel disabled')
      account=await services.lookupFederated(appId,'wecom_workbench',pending.stamp,identity)
      if(!account)throw new errors.InvalidGrant('identity_not_bound')
      if(!await services.admitLogin(account.personId,client.clientId,'wecom_workbench',identity))throw new errors.AccessDenied('Application access denied')
    }catch(error){
      if(error instanceof errors.InvalidGrant||error instanceof errors.AccessDenied)throw error
      throw new errors.InvalidGrant('External login failed')
    }
    return services.issueExternalSession(ctx,account.personId,nonce,WECOM_WORKBENCH_GRANT)
  }
