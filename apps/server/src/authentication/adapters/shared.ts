import {AccessError} from '#src/common/errors'
import type {ConfigField,ProviderConfig,IdentityKey,VerifiedIdentity} from '#src/authentication/contracts'
export function text(input:unknown,max=512){if(typeof input!=='string'||!input||input.length>max||input.includes('\u0000'))throw new AccessError('INVALID_REQUEST');return input}
export const appIdField:ConfigField={key:'appId',label:'AppID / CorpID',required:true,pattern:'[a-zA-Z0-9_\\-]{1,100}',maxLength:100}
export const secretField:ConfigField={key:'secret',label:'平台 Secret',required:true,secret:true,maxLength:512}
export const agentField:ConfigField={key:'agentId',label:'AgentID',required:true,pattern:'[0-9]{1,15}',maxLength:15}
export const unionField:ConfigField={key:'unionScope',label:'微信开放平台标识（可选）',required:false,pattern:'[a-zA-Z0-9_\\-]{1,100}',maxLength:100,help:'仅实际绑定同一微信开放平台账号的应用填写相同标识；留空只使用 OpenID。'}
export function validateFields(config:ProviderConfig,fields:readonly ConfigField[]):ProviderConfig{
  const options=config.options??{}
  if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!fields.some(f=>f.key===k&&!['appId','secret','agentId','unionScope'].includes(k))))throw new AccessError('INVALID_CONFIG')
  const output:ProviderConfig={kind:config.kind,appId:'',secret:''}
  const extra:Record<string,string>=Object.create(null)
  for(const key of ['agentId','unionScope'] as const)if(!fields.some(f=>f.key===key)&&config[key]!==undefined&&config[key]!==null&&config[key]!=='')throw new AccessError('INVALID_CONFIG')
  for(const field of fields){
    const raw=['appId','secret','agentId','unionScope'].includes(field.key)?config[field.key as 'appId'|'secret'|'agentId'|'unionScope']:options[field.key]
    if(raw===undefined||raw===null||raw===''){if(field.required)throw new AccessError('INVALID_CONFIG');continue}
    if(typeof raw!=='string'||raw.includes('\u0000')||raw.length>(field.maxLength??512)||(field.pattern&&!new RegExp('^(?:'+field.pattern+')$').test(raw)))throw new AccessError('INVALID_CONFIG')
    if(field.key==='appId'||field.key==='secret'||field.key==='agentId'||field.key==='unionScope')output[field.key]=raw
    else extra[field.key]=raw
  }
  if(Object.keys(extra).length)output.options=extra
  return output
}
export async function request(endpoint:string,params:Record<string,string>,transport:typeof fetch){
  const url=new URL(endpoint);url.search=new URLSearchParams(params).toString()
  try{
    const response=await transport(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}})
    if(!response.ok)throw new Error('upstream')
    const result=await response.json() as Record<string,unknown>
    if(!result||typeof result!=='object'||Array.isArray(result)||(result.errcode!==undefined&&result.errcode!==0))throw new Error('upstream')
    return result
  }catch{throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')}
}
export function subject(value:unknown):string{
  if(typeof value!=='string'||!value||value.length>512||value.includes('\u0000'))throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')
  return value
}
export function wechatIdentity(config:ProviderConfig,response:Record<string,unknown>):VerifiedIdentity{
  const primary:IdentityKey={provider:'wechat',namespace:config.appId,subject:subject(response.openid)}
  const union=response.unionid
  return {...primary,...(config.unionScope&&typeof union==='string'&&union.length>0&&union.length<=512&&!union.includes('\u0000')?{aliases:[{provider:'wechat_union',namespace:config.unionScope,subject:union}]}:{})}
}
