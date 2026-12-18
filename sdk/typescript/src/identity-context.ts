import {AuthError,type AuthClient,type UserProfile,type UserSession} from './index.js'

export type NodeIdentity=Readonly<{organizationId:string;organizationName:string;code:string;name:string}>
export interface IdentityContext {
  readonly sub:string
  readonly organizationId:string
  readonly identityCode:string
  readonly identities:readonly NodeIdentity[]
}
export interface IdentityRequest {
  method?:string
  headers:Record<string,string|string[]|undefined>
  identityContext?:IdentityContext
}
export type IdentityOptions={allowAll?:boolean}

function deny(code:number):never{
  throw new AuthError('validation',code===400?'Invalid identity selection':code===401?'User session required':'Identity unavailable',code)
}
function id(value:unknown):value is string{
  return typeof value==='string'&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n
}
function code(value:unknown):value is string{
  return typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value)
}
function active(profile:UserProfile):NodeIdentity[]{
  if(!id(profile?.sub)||!Array.isArray(profile.identities))deny(403)
  const seen=new Set<string>()
  return profile.identities.map(item=>{
    if(!item||!id(item.organizationId)||!code(item.code)||item.code==='all'||
      typeof item.organizationName!=='string'||typeof item.name!=='string'||
      ('enabled' in item&&item.enabled!==true))deny(403)
    const {organizationId,organizationName,code:identityCode,name}=item
    const key=organizationId+':'+identityCode
    if(seen.has(key))deny(403)
    seen.add(key)
    return Object.freeze({organizationId,organizationName,code:identityCode,name})
  })
}

/** Use only with verified UserInfo. Does not include ancestors or descendants. */
export function identitiesForOrganization(profile:UserProfile,organizationId:string):readonly NodeIdentity[]{
  if(!id(organizationId))deny(400)
  return Object.freeze(active(profile).filter(item=>item.organizationId===organizationId))
}
function header(request:IdentityRequest,name:string){
  const values=Object.entries(request.headers).filter(([key])=>key.toLowerCase()===name)
  if(!values.length)return undefined
  const value=values[0][1]
  if(values.length!==1||typeof value!=='string')deny(400)
  return value
}

/** The request selects a pair. The subject and identity data come exclusively from verified UserInfo. */
export function resolveIdentityContext(profile:UserProfile,request:IdentityRequest,options:IdentityOptions={}):IdentityContext{
  let org=header(request,'x-organization-id'),selected=header(request,'x-identity-code')
  const available=active(profile)
  if(!available.length)deny(403)
  if(org===undefined&&selected===undefined&&available.length===1){
    org=available[0].organizationId
    selected=available[0].code
  }
  if(!id(org)||!code(selected))deny(400)
  if(selected==='all'&&!(options.allowAll===true&&request.method==='GET'))deny(403)
  const identities=available.filter(i=>i.organizationId===org&&(selected==='all'||i.code===selected))
  if(!identities.length)deny(403)
  return Object.freeze({sub:profile.sub,organizationId:org,identityCode:selected,identities:Object.freeze(identities)})
}

/** Express-compatible. Mount after server-side session authentication, before business authorization. */
export function createIdentityMiddleware<R extends IdentityRequest>(
  client:Pick<AuthClient,'user'>,session:(request:R)=>UserSession|undefined|Promise<UserSession|undefined>,options:IdentityOptions={}
){
  return async(request:R,_response:unknown,next:(error?:unknown)=>void)=>{
    try{
      delete request.identityContext
      const user=await session(request)
      if(!user)deny(401)
      const profile=await client.user.profile(user)
      request.identityContext=resolveIdentityContext(profile,request,options)
    }catch(error){next(error);return}
    next()
  }
}
