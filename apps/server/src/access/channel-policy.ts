import type { Transaction } from '../common/audit.service.js'
import type { Database } from '../prisma/database.js'

export const LOGIN_CHANNELS=['password','wecom_web','wecom_workbench','wechat_web','wechat_mini','sso'] as const
export type LoginChannel=typeof LOGIN_CHANNELS[number]
export type RegistrationChannel=Exclude<LoginChannel,'sso'>
export type ChannelPolicy={login:LoginChannel[];registration:RegistrationChannel[];autoGrant:LoginChannel[]}
export function validateChannelPolicy(value:unknown):ChannelPolicy {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['login','registration','autoGrant'].includes(k)))throw new Error('INVALID_CONFIG')
  const input=value as Record<string,unknown>
  function channels(key:string){
    const list=input[key]
    if(!Array.isArray(list)||list.length>LOGIN_CHANNELS.length||new Set(list).size!==list.length||list.some(c=>!LOGIN_CHANNELS.includes(c)))throw new Error('INVALID_CONFIG')
    return LOGIN_CHANNELS.filter(c=>list.includes(c))
  }
  const login=channels('login'),registration=channels('registration'),autoGrant=channels('autoGrant')
  if(!login.length||registration.includes('sso')||registration.some(c=>!login.includes(c))||autoGrant.some(c=>!login.includes(c)))throw new Error('INVALID_CONFIG')
  return {login,registration:registration as RegistrationChannel[],autoGrant}
}
type Db=Database|Transaction
type App={id:bigint;status:string;registrationPolicy:string;authConfig:unknown}
export function explicitPolicy(config:unknown){
  const raw=(config as {channelPolicy?:unknown}|null)?.channelPolicy
  return raw===undefined?undefined:validateChannelPolicy(raw)
}
export function providerKind(channel:LoginChannel){return channel==='wecom_workbench'?'wecom_web':channel}
export async function channelState(db:Db,app:App){
  const links=await db.orm.public.ApplicationAuthProvider.where({appId:app.id}).all()
  const linked:RegistrationChannel[]=[],enabled:RegistrationChannel[]=[]
  for(const link of links){
    const provider=await db.orm.public.AuthProvider.where({id:link.providerId}).first()
    if(!provider)continue
    const kinds:RegistrationChannel[]=provider.kind==='wecom_web'?['wecom_web','wecom_workbench']:[provider.kind as RegistrationChannel]
    linked.push(...kinds)
    if(provider.enabled)enabled.push(...kinds)
  }
  const configured=explicitPolicy(app.authConfig)
  // For previously registered applications, preserve their existing security boundary.
  const legacy=links.length?linked:['password' as const]
  const policy:ChannelPolicy=configured??{login:['password','sso',...linked],registration:legacy,autoGrant:links.length?linked:['password','sso']}
  return {policy,explicit:!!configured,available:['password','sso',...enabled] as LoginChannel[]}
}
export async function permitsChannel(db:Db,app:App,channel:LoginChannel,operation:'login'|'registration'|'autoGrant'){
  if(app.status!=='active'||(operation==='registration'&&app.registrationPolicy!=='open'))return false
  const state=await channelState(db,app)
  return state.available.includes(channel)&&(state.policy[operation] as LoginChannel[]).includes(channel)
}
