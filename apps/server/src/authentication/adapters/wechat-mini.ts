import {AccessError} from '#src/common/errors'
import {normalizePhone} from '#src/account/email'
import type {AuthenticationAdapter} from '#src/authentication/contracts'
import {appIdField,secretField,unionField,validateFields,request,text,wechatIdentity} from '#src/authentication/adapters/shared'
import {MINI_GRANT} from '#src/oidc/mini-grant'
const fields=[appIdField,unionField,secretField]
export const wechatMiniAdapter:AuthenticationAdapter={
  kind:'wechat_mini',label:'微信小程序',identityProvider:'wechat',correlationProvider:'wechat_union',
  channels:[{id:'wechat_mini',label:'微信小程序',providerKind:'wechat_mini',browser:false,registration:true}],
  fields,grants:[{type:MINI_GRANT,channel:'wechat_mini',clientMode:'confidential',parameters:['wechat_code','nonce','registration','phone_code','bind_username','bind_password','new_password','expected_sub'],handler:'mini'}],
  validateConfig:config=>validateFields(config,fields),
  async verify(config,code,transport){
    return wechatIdentity(config,await request('https://api.weixin.qq.com/sns/jscode2session',{appid:config.appId,secret:config.secret,js_code:code,grant_type:'authorization_code'},transport))
  },
  async verifyPhone(config,code,transport){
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
  },
}
