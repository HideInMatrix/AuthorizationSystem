import {AccessError} from '#src/common/errors'
import type {AuthenticationAdapter} from '#src/authentication/contracts'
import {appIdField,secretField,agentField,validateFields,request,text,subject} from '#src/authentication/adapters/shared'
import {WECOM_WORKBENCH_GRANT} from '#src/oidc/mini-grant'
const fields=[appIdField,agentField,secretField]
export const wecomAdapter:AuthenticationAdapter={
  kind:'wecom_web',label:'企业微信（扫码 / 工作台免登）',identityProvider:'wecom',
  channels:[
    {id:'wecom_web',label:'企业微信 PC 扫码',providerKind:'wecom_web',browser:true,registration:true},
    {id:'wecom_workbench',label:'企业微信工作台免登',providerKind:'wecom_web',browser:false,registration:true,legacySource:'wecom_web'}
  ],
  fields,formOrigins:['https://open.weixin.qq.com','https://login.work.weixin.qq.com'],
  grants:[{type:WECOM_WORKBENCH_GRANT,channel:'wecom_workbench',clientMode:'confidential',parameters:['wecom_code','wecom_state','nonce'],handler:'workbench'}],
  validateConfig:config=>validateFields(config,fields),
  async verify(config,code,transport){
    const token=await request('https://qyapi.weixin.qq.com/cgi-bin/gettoken',{corpid:config.appId,corpsecret:config.secret},transport)
    const response=await request('https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo',{access_token:text(token.access_token,4096),code},transport)
    return {provider:'wecom',namespace:config.appId,subject:subject(response.userid??response.UserId)}
  },
  begin(config,callback,state,channel){
    if(channel==='wecom_workbench'){
      const url=new URL('https://open.weixin.qq.com/connect/oauth2/authorize')
      url.search=new URLSearchParams({appid:config.appId,redirect_uri:callback,response_type:'code',scope:'snsapi_base',agentid:config.agentId!,state}).toString()
      url.hash='wechat_redirect';return url.href
    }
    if(channel!=='wecom_web')throw new AccessError('INVALID_CONFIG')
    const url=new URL('https://login.work.weixin.qq.com/wwlogin/sso/login')
    url.search=new URLSearchParams({login_type:'CorpApp',appid:config.appId,agentid:config.agentId!,redirect_uri:callback,state}).toString()
    return url.href
  },
}
