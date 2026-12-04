import type {AuthenticationAdapter} from '#src/authentication/contracts'
import {appIdField,secretField,unionField,validateFields,request,wechatIdentity} from '#src/authentication/adapters/shared'
const fields=[appIdField,unionField,secretField]
export const wechatWebAdapter:AuthenticationAdapter={
  kind:'wechat_web',label:'微信网页',identityProvider:'wechat',correlationProvider:'wechat_union',
  channels:[{id:'wechat_web',label:'微信网页扫码',providerKind:'wechat_web',browser:true,registration:true}],
  fields,formOrigins:['https://open.weixin.qq.com'],
  validateConfig:config=>validateFields(config,fields),
  async verify(config,code,transport){
    return wechatIdentity(config,await request('https://api.weixin.qq.com/sns/oauth2/access_token',{appid:config.appId,secret:config.secret,code,grant_type:'authorization_code'},transport))
  },
  begin(config,callback,state){
    const url=new URL('https://open.weixin.qq.com/connect/qrconnect')
    url.search=new URLSearchParams({appid:config.appId,redirect_uri:callback,response_type:'code',scope:'snsapi_login',state}).toString()
    url.hash='wechat_redirect';return url.href
  },
}
