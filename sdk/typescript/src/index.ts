import {Buffer} from 'node:buffer'
import {performance} from 'node:perf_hooks'
import {routes,type Operations} from './contract.js'
import {createUserAuth,type UserAuth} from './user-auth.js'
export type {LoginChallenge,UserSession,MiniLoginInput,UserProfile,WorkbenchChallenge} from './user-auth.js'
export type {PersonProjection,PersonMatch,PersonPatch,AppField,Organization,IdentityType,Identity,RelationType,Relation,RelationInput,RelationMatch,Ok,Operations} from './contract.js'

export type Id=string
export type PersonInput=Operations['app_person_create']['args']['body']
export type PageQuery=NonNullable<Operations['app_person_list']['args']['query']>
export type RelationQuery=NonNullable<Operations['app_relation_read']['args']['query']>
export type WorkbenchInput=Operations['wecom_workbench_start']['args']['body']
export interface AuthClientOptions {
  /** AuthorizationSystem origin, e.g. https://auth.example.com. */
  baseUrl:string
  clientId:Id
  clientSecret:string
  /** Per HTTP attempt (including body read). Defaults to 15000 ms. */
  timeoutMs?:number
  /** Explicit opt-in for local integration tests. Never enables remote HTTP. */
  allowInsecureLocalhost?:boolean
}
export type ErrorKind='configuration'|'validation'|'network'|'timeout'|'oauth'|'http'|'protocol'|'business'
export class AuthError extends Error {
  readonly name='AuthError'
  constructor(readonly kind:ErrorKind,message:string,readonly code?:number,readonly httpStatus?:number,readonly reason?:string){super(message)}
}
type Token={value:string;refreshAt:number}
type Operation=keyof Operations
function fail(kind:ErrorKind,message:string,code?:number,httpStatus?:number):never{throw new AuthError(kind,message,code,httpStatus)}
function validateId(value:unknown):string{
  if(typeof value!=='string'||! /^[1-9][0-9]{0,18}$/.test(value)||BigInt(value)>9223372036854775807n)fail('validation','ID must be a positive BIGINT decimal string')
  return value
}
function origin(value:string,allowLocal:boolean){
  let url:URL
  try{url=new URL(value)}catch{fail('configuration','Invalid authorization center URL')}
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/')fail('configuration','baseUrl must be an origin without credentials, path, query or fragment')
  if(url.protocol!=='https:'&&!(allowLocal&&url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))fail('configuration','HTTPS is required (HTTP loopback is opt-in)')
  return url.origin
}
function encodeCredential(value:string){return new URLSearchParams({v:value}).toString().slice(2)}
function record(value:unknown):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value)}
/** Server-only OAuth Client Credentials client. Keep one instance per app. */
export class AuthClient {
  readonly user:UserAuth
  readonly #origin:string
  readonly #authorization:string
  readonly #timeoutMs:number
  #token:Token|undefined
  #pending:Promise<Token>|undefined
  constructor(options:AuthClientOptions){
    this.#origin=origin(options.baseUrl,options.allowInsecureLocalhost===true)
    validateId(options.clientId)
    if(typeof options.clientSecret!=='string'||!options.clientSecret.trim())fail('configuration','Client secret is required')
    this.#authorization='Basic '+Buffer.from(encodeCredential(options.clientId)+':'+encodeCredential(options.clientSecret),'utf8').toString('base64')
    this.user=createUserAuth({...options,baseUrl:this.#origin},this.wecom.startWorkbench)
    this.#timeoutMs=options.timeoutMs??15000
    if(!Number.isSafeInteger(this.#timeoutMs)||this.#timeoutMs<1||this.#timeoutMs>120000)fail('configuration','timeoutMs must be 1–120000')
  }
  async #json(path:string,init:RequestInit){
    const signal=AbortSignal.timeout(this.#timeoutMs)
    let response:Response
    try{response=await fetch(this.#origin+path,{...init,signal,redirect:'error',cache:'no-store'})}
    catch{fail(signal.aborted?'timeout':'network',signal.aborted?'Authorization center request timed out':'Authorization center connection failed')}
    let data:unknown
    try{data=await response.json()}
    catch{if(signal.aborted)fail('timeout','Authorization center response timed out');fail(response.ok?'protocol':'http',response.ok?'Invalid JSON response':'Authorization center HTTP error',response.ok?undefined:response.status,response.status)}
    return {status:response.status,ok:response.ok,data}
  }
  async #issue():Promise<Token>{
    const started=performance.now()
    const {status,ok,data}=await this.#json('/oidc/token',{method:'POST',headers:{Authorization:this.#authorization,'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'client_credentials'})})
    if(!ok)fail('oauth','Client credentials token request rejected',status,status)
    if(!record(data)||typeof data.access_token!=='string'||!data.access_token||/[\s\u0000-\u001f\u007f]/.test(data.access_token)||typeof data.token_type!=='string'||data.token_type.toLowerCase()!=='bearer'||typeof data.expires_in!=='number'||!Number.isFinite(data.expires_in)||data.expires_in<=0)fail('protocol','Invalid token response',undefined,status)
    const ttl=data.expires_in*1000
    const refreshAt=started+ttl-Math.min(30000,ttl/10)
    if(refreshAt<=performance.now())fail('protocol','Received token has insufficient remaining lifetime')
    const token={value:data.access_token,refreshAt}
    this.#token=token
    return token
  }
  async #getToken():Promise<Token>{
    if(this.#token&&performance.now()<this.#token.refreshAt)return this.#token
    if(!this.#pending){
      const pending=this.#issue()
      this.#pending=pending
      // Release the single flight after either success or failure.
      void pending.then(()=>{if(this.#pending===pending)this.#pending=undefined},()=>{if(this.#pending===pending)this.#pending=undefined})
    }
    return this.#pending
  }
  async #send(path:string,method:string,body:string|undefined,token:Token):Promise<unknown>{
    const {status,ok,data}=await this.#json(path,{method,headers:{Authorization:'Bearer '+token.value,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},body})
    if(record(data)&&Number.isInteger(data.code)&&typeof data.msg==='string'&&Object.hasOwn(data,'data')){
      if(data.code===0&&ok)return data.data
      if(typeof data.code==='number'&&data.code>=400&&data.code<=599&&data.data===null)fail('business',data.msg,data.code,status)
    }
    if(!ok)fail('http','Authorization center HTTP error',status,status)
    fail('protocol','Invalid business response',undefined,status)
  }
  /** Generated operation contract; no arbitrary URL or administrator endpoints. */
  async execute<K extends Operation>(operation:K,args:Operations[K]['args']):Promise<Operations[K]['result']>{
    if(!Object.hasOwn(routes,operation))fail('validation','Unknown SDK operation')
    const route=routes[operation]
    const input=args as {params?:Record<string,unknown>;query?:Record<string,unknown>;body?:unknown}
    let path:string=route.path
    for(const key of route.params)path=path.replace('{'+key+'}',validateId(input.params?.[key]))
    const query=new URLSearchParams()
    for(const key of route.query){
      const value=input.query?.[key]
      if(value===undefined)continue
      if(key==='page'||key==='pageSize'){
        if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>(key==='page'?1000000:100))fail('validation','Invalid pagination')
      }else if(key==='direction'){
        if(value!=='in'&&value!=='out')fail('validation','Invalid relation direction')
      }else validateId(value)
      query.set(key,String(value))
    }
    if(query.size)path+='?'+query
    if((operation==='app_person_create'||operation==='app_person_update')&&record(input.body)&&Object.hasOwn(input.body,'extraFields')){
      if(typeof input.body.expectedFields!=='string'||!input.body.expectedFields||operation==='app_person_update'&&(typeof input.body.expectedRevision!=='string'||!input.body.expectedRevision))fail('validation','Dynamic field writes require current field revision and, for updates, person revision')
    }
    if(operation==='app_relation_create'&&record(input.body)){validateId(input.body.relationTypeId);validateId(input.body.relatedPersonId)}
    let body:string|undefined
    try{body=input.body===undefined?undefined:JSON.stringify(input.body)}catch{fail('validation','Request body is not JSON serializable')}
    // Writes are never replayed automatically, even after a 401.
    for(let attempt=0;attempt<2;attempt++){
      const token=await this.#getToken()
      try{return await this.#send(path,route.method,body,token) as Operations[K]['result']}
      catch(error){
        if(error instanceof AuthError&&(error.kind==='business'||error.kind==='http')&&error.code===401){
          if(this.#token===token)this.#token=undefined
          if(route.method==='GET'&&attempt===0)continue
        }
        throw error
      }
    }
    return fail('protocol','Unreachable request state')
  }
  readonly persons={
    list:(query:PageQuery={})=>this.execute('app_person_list',{query}),
    get:(id:Id)=>this.execute('app_person_read',{params:{id}}),
    createOrMatch:(body:PersonInput)=>this.execute('app_person_create',{body}),
    update:(id:Id,body:Operations['app_person_update']['args']['body'])=>this.execute('app_person_update',{params:{id},body}),
    fields:()=>this.execute('app_person_field_read',{}),
  }
  readonly organizations={
    list:()=>this.execute('app_organization_list',{}),
    get:(id:Id)=>this.execute('app_organization_read',{params:{id}}),
    memberships:(id:Id)=>this.execute('app_membership_read',{params:{id}}),
    bind:(id:Id,org:Id)=>this.execute('app_membership_add',{params:{id,org}}),
    unbind:(id:Id,org:Id)=>this.execute('app_membership_remove',{params:{id,org}}),
  }
  readonly identities={
    types:()=>this.execute('app_identity_type_read',{}),
    list:(id:Id)=>this.execute('app_identity_read',{params:{id}}),
    bind:(id:Id,type:Id,org:Id)=>this.execute('app_identity_add',{params:{id,type,org}}),
    unbind:(id:Id,type:Id,org:Id)=>this.execute('app_identity_remove',{params:{id,type,org}}),
  }
  readonly relations={
    types:()=>this.execute('app_relation_type_read',{}),
    list:(id:Id,query:RelationQuery={})=>this.execute('app_relation_read',{params:{id},query}),
    create:(id:Id,body:Operations['app_relation_create']['args']['body'])=>this.execute('app_relation_create',{params:{id},body}),
    remove:(id:Id,relation:Id)=>this.execute('app_relation_remove',{params:{id,relation}}),
  }
  readonly wecom={
    startWorkbench:(body:WorkbenchInput)=>this.execute('wecom_workbench_start',{body}),
  }
}
