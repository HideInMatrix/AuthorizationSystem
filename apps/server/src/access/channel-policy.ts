import type { Transaction } from '#src/common/audit.service'
import type { Database } from '#src/prisma/database'

import {authenticationRegistry} from '#src/authentication/registry'
import {AccessError} from '#src/common/errors'
export const LOGIN_CHANNELS=authenticationRegistry.channels().map(c=>c.id)
export type LoginChannel=string
export type RegistrationChannel=string
export type ChannelPolicy={login:LoginChannel[];registration:RegistrationChannel[];autoGrant:LoginChannel[]}
export function validateChannelPolicy(value:unknown):ChannelPolicy {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['login','registration','autoGrant'].includes(k)))throw new AccessError('INVALID_CONFIG')
  const input=value as Record<string,unknown>
  function channels(key:string){
    const list=input[key]
    if(!Array.isArray(list)||list.length>LOGIN_CHANNELS.length||new Set(list).size!==list.length||list.some(c=>!LOGIN_CHANNELS.includes(c)))throw new AccessError('INVALID_CONFIG')
    return LOGIN_CHANNELS.filter(c=>list.includes(c))
  }
  const login=channels('login'),registration=channels('registration'),autoGrant=channels('autoGrant')
  if(!login.length||registration.some(c=>!authenticationRegistry.channel(c)?.registration)||registration.some(c=>!login.includes(c))||autoGrant.some(c=>!login.includes(c)))throw new AccessError('INVALID_CONFIG')
  return {login,registration:registration as RegistrationChannel[],autoGrant}
}
type Db=Database|Transaction
type App={id:bigint;status:string;registrationPolicy:string;authConfig:unknown}
// A creation default, never a fallback for reading persisted data.
export function defaultChannelPolicy():ChannelPolicy{
  return {login:['password','sso'],registration:['password'],autoGrant:['password','sso']}
}
// The same profile describes the UI and enforces system-application limits.
export function centerInteractiveChannel(id:string){return authenticationRegistry.browser(id)||id==='wecom_workbench'}
export function channelPolicyProfile(system=false){
  const requiredLogin=system?['password','sso']:[]
  const allowedLogin=authenticationRegistry.channels().filter(c=>!system||requiredLogin.includes(c.id)||centerInteractiveChannel(c.id)).map(c=>c.id)
  const operations: (keyof ChannelPolicy)[]=system?['login','registration']:['login','registration','autoGrant']
  return {allowedLogin,requiredLogin,operations,defaultPolicy:system?{login:requiredLogin,registration:[],autoGrant:[]}:defaultChannelPolicy()}
}
export function validateCenterChannelPolicy(value:unknown):ChannelPolicy{
  const policy=validateChannelPolicy(value),profile=channelPolicyProfile(true)
  if(profile.requiredLogin.some(c=>!policy.login.includes(c))||policy.login.some(c=>!profile.allowedLogin.includes(c))||policy.autoGrant.length)throw new AccessError('INVALID_CONFIG')
  return policy
}
export const REGISTRATION_METHODS=[
  ...authenticationRegistry.channels().filter(c=>c.registration).map(c=>c.id)
]
export const CREATION_METHODS=['registration','application','administrator','system']
export function readChannelPolicy(config:unknown):ChannelPolicy{
  return validateChannelPolicy((config as {channelPolicy?:unknown}|null)?.channelPolicy)
}
export function providerKind(channel:LoginChannel){return authenticationRegistry.channel(channel)?.providerKind??channel}
export async function channelState(db:Db,app:App){
  const policy=readChannelPolicy(app.authConfig)
  const links=await db.orm.public.ApplicationAuthProvider.where({appId:app.id}).all()
  const enabled:RegistrationChannel[]=[]
  for(const link of links){
    const provider=await db.orm.public.AuthProvider.where({id:link.providerId}).first()
    if(provider?.enabled)enabled.push(...authenticationRegistry.channelsFor(provider.kind).map(c=>c.id))
  }
  return {policy,available:['password','sso',...enabled] as LoginChannel[]}
}
export async function permitsChannel(db:Db,app:App,channel:LoginChannel,operation:'login'|'registration'|'autoGrant'){
  if(app.status!=='active'||(operation==='registration'&&app.registrationPolicy!=='open'))return false
  const state=await channelState(db,app)
  return state.available.includes(channel)&&(state.policy[operation] as LoginChannel[]).includes(channel)
}
