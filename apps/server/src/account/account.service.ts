import { Injectable } from '@nestjs/common'
import { DatabaseService } from '../prisma/database.module.js'
import { AuditService, type Transaction } from '../common/audit.service.js'
import { SnowflakeService } from '../common/snowflake.service.js'
import type { OperationSource } from '../common/operation-source.js'
import { serializeId } from '../common/id.js'
import { lockAccess } from '../access/lock.js'
import {explicitPolicy,permitsChannel,providerKind,type RegistrationChannel} from '../access/channel-policy.js'
import { hashPassword, verifyPassword, validatePassword, isInitialPassword, hashInitialPassword, verifyInitialPassword } from './password.js'
import {normalizeEmail,normalizeLogin} from './email.js'
import {digest,ProtocolSecrets,portalProviderStamp} from '../oidc/secrets.js'
import {PersonVault} from '../person/person-vault.js'
import { PersonService } from '../person/person.service.js'
export class AccountError extends Error {constructor(readonly code:string){super(code)}}
type ExternalIdentity={provider:string;namespace:string;subject:string}
function external(value:ExternalIdentity){
  if(!value||!['provider','namespace','subject'].every(k=>typeof value[k as keyof ExternalIdentity]==='string'&&value[k as keyof ExternalIdentity].length>0&&value[k as keyof ExternalIdentity].length<=512&&!value[k as keyof ExternalIdentity].includes('\u0000')))throw new AccountError('INVALID_IDENTITY')
  if(!/^[a-z][a-z0-9_-]{0,63}$/.test(value.provider)||value.provider==='password')throw new AccountError('INVALID_IDENTITY')
  return {provider:value.provider,namespace:value.namespace,subject:value.subject}
}
function usernameOf(value:string){
  const username=normalizeLogin(value)
  if(!username)throw new AccountError('INVALID_USERNAME')
  return username
}
type AccountRow={id:bigint;username:string|null;passwordHash:string|null;status:string;createdAt:Date;updatedAt:Date}
function dto(row:AccountRow){return {personId:serializeId(row.id),username:row.username,hasPassword:!!row.passwordHash,initialPassword:isInitialPassword(row.passwordHash),status:row.status,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}}
async function account(tx:Transaction,id:bigint){
  serializeId(id)
  const row=await tx.orm.public.Person.where({id}).first()
  if(!row)throw new AccountError('NOT_FOUND')
  return row
}
@Injectable()
export class AccountService {
  constructor(private readonly db:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService){}
  async registrationSettings(){
    const row=await this.db.client.orm.public.RegistrationSettings.where({id:1}).first()
    return {configured:!!row,updatedAt:row?.updatedAt.toISOString()??null}
  }
  async setRegistrationPassword(source:OperationSource,password:unknown){
    if(password!==null)validatePassword(password as string)
    const cipher=password===null?null:new ProtocolSecrets().seal(password,'registration-default-password')
    await this.audit.mutate(source,{action:'registration.password.configure',resourceType:'registration_settings',decision:cipher?'enabled':'disabled'},async tx=>{
      await lockAccess(tx)
      const old=await tx.orm.public.RegistrationSettings.where({id:1}).first()
      if(cipher===null){if(old)await tx.orm.public.RegistrationSettings.where({id:1}).delete()}
      else if(old)await tx.orm.public.RegistrationSettings.where({id:1}).update({defaultPasswordCipher:cipher,updatedAt:new Date()})
      else await tx.orm.public.RegistrationSettings.create({id:1,defaultPasswordCipher:cipher,updatedAt:new Date()})
    })
  }
  private async initialRegistrationHash(tx:Transaction){
    const setting=await tx.orm.public.RegistrationSettings.where({id:1}).first()
    return setting?hashInitialPassword(new ProtocolSecrets().open<string>(setting.defaultPasswordCipher,'registration-default-password')):null
  }
  /** Caller must independently establish control of the person and external credential.
   * Never use createOrMatch result alone as evidence of identity. */
  async create(source:OperationSource,personId:bigint,input:{username?:string;password?:string;verifiedExternal?:ExternalIdentity},requireOpenRegistration=false,channel?:RegistrationChannel){
    serializeId(personId)
    let username=input.username===undefined?null:usernameOf(input.username)
    if((username===null)!==(input.password===undefined))throw new AccountError('PASSWORD_PAIR_REQUIRED')
    const binding=input.verifiedExternal===undefined?null:external(input.verifiedExternal)
    if(!username&&!binding)throw new AccountError('LOGIN_REQUIRED')
    const passwordHash=input.password===undefined?null:await hashPassword(input.password)
    const id=personId, loginId=binding?await this.ids.next():null
    return this.audit.mutate(source,{action:'account.create',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx)
      if(requireOpenRegistration){const app=source.appId?await tx.orm.public.Application.where({id:source.appId}).first():null;if(!app||app.status!=='active'||app.registrationPolicy!=='open'||(explicitPolicy(app.authConfig)&&(!channel||!await permitsChannel(tx,app,channel,'registration'))))throw new AccountError('REGISTRATION_CLOSED')}
      const p=await tx.orm.public.Person.where({id:personId}).first()
      if(!p||p.status!=='active')throw new AccountError('PERSON_UNAVAILABLE')
      const email=normalizeEmail(new PersonVault().open(p).extraFields.email)
      // Trusted server registration of an existing person uses their recorded email;
      // it never claims another person merely by matching email.
      if(requireOpenRegistration){if(!email)throw new AccountError('INVALID_USERNAME');username=email}
      else if(email&&username&&username!==email)throw new AccountError('INVALID_USERNAME')
      else if(email&&!username&&binding)username=email
      if(p.passwordHash||await tx.orm.public.LoginIdentity.where({accountId:id}).first())throw new AccountError('ACCOUNT_EXISTS')
      const found=username?await tx.orm.public.Person.where({username}).first():null
      if(found&&found.id!==id)throw new AccountError('USERNAME_EXISTS')
      if(binding&&await tx.orm.public.LoginIdentity.where(binding).first())throw new AccountError('IDENTITY_BOUND')
      const now=new Date()
      await tx.orm.public.Person.where({id}).update({username,passwordHash:passwordHash??(requireOpenRegistration&&binding?await this.initialRegistrationHash(tx):null),...source.updatedFields(now)})
      const row=await account(tx,id)
      if(binding&&loginId!==null)await tx.orm.public.LoginIdentity.create({id:loginId,accountId:id,...binding,createdAt:now,updatedAt:now})
      return dto(row)
    })
  }
  /** Atomic new-person registration. Existing matched people require an independently verified claim. */
  async registerExternal(source:OperationSource,persons:PersonService,input:unknown,verified:ExternalIdentity,registrationMethod?:string){
    if(!source.appId)throw new AccountError('FORBIDDEN')
    const appId=source.appId,binding=external(verified)
    const [personId,loginId]=await Promise.all([this.ids.next(),this.ids.next()])
    const id=personId
    return this.audit.mutate(source,{action:'account.register',resourceType:'account',resourceId:id,relatedResourceId:personId,authorizationSource:registrationMethod??binding.provider},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||app.status!=='active'||app.registrationPolicy!=='open'||(explicitPolicy(app.authConfig)&&(!registrationMethod||!await permitsChannel(tx,app,registrationMethod as RegistrationChannel,'registration'))))throw new AccountError('REGISTRATION_CLOSED')
      if(await tx.orm.public.LoginIdentity.where(binding).first())throw new AccountError('IDENTITY_BOUND')
      await persons.createForRegistration(tx,source,personId,input,{registrationMethod:registrationMethod==='wecom_workbench'&&!explicitPolicy(app.authConfig)?'wecom_web':registrationMethod??binding.provider,passwordHash:await this.initialRegistrationHash(tx)})
      const now=new Date()
      const row=await account(tx,id)
      await tx.orm.public.LoginIdentity.create({id:loginId,accountId:id,...binding,createdAt:now,updatedAt:now})
      return dto(row)
    })
  }
  /** Public application registration according to the application's password registration policy. */
  async registerPassword(source:OperationSource,persons:PersonService,input:unknown,password:string){
    if(!source.appId)throw new AccountError('FORBIDDEN')
    const appId=source.appId,passwordHash=await hashPassword(password),personId=await this.ids.next()
    return this.audit.mutate(source,{action:'account.register',resourceType:'account',resourceId:personId,relatedResourceId:personId,authorizationSource:'password'},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||!await permitsChannel(tx,app,'password','registration'))throw new AccountError('REGISTRATION_CLOSED')
      await persons.createForRegistration(tx,source,personId,input,{registrationMethod:'password',passwordHash})
      return dto(await account(tx,personId))
    })
  }
  async get(id:bigint){serializeId(id);const row=await this.db.client.orm.public.Person.where({id}).first();if(!row)throw new AccountError('NOT_FOUND');return dto(row)}
  async list(page=1,size=20){return (await this.db.client.orm.public.Person.orderBy(r=>r.id.asc()).offset((page-1)*size).limit(size).all()).map(dto)}
  async forPerson(personId:bigint){serializeId(personId);const row=await this.db.client.orm.public.Person.where({id:personId}).first();return row?dto(row):null}
  async authenticate(username:string,password:string){
    const normalized=normalizeLogin(username)??''
    const row=normalized?await this.db.client.orm.public.Person.where({username:normalized}).first():null
    const valid=await verifyPassword(password,isInitialPassword(row?.passwordHash??null)?null:row?.passwordHash??null)
    if(!valid||!row||row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    return dto(row)
  }
  /** Internal administrative reset or independently verified account owner only. */
  async setPassword(source:OperationSource,id:bigint,usernameInput:string,password:string){
    const username=usernameOf(usernameInput),passwordHash=await hashPassword(password)
    await this.audit.mutate(source,{action:'account.password.set',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      const email=normalizeEmail(new PersonVault().open(row).extraFields.email)
      if(email&&username!==email)throw new AccountError('INVALID_USERNAME')
      const found=await tx.orm.public.Person.where({username}).first()
      if(found&&found.id!==id)throw new AccountError('USERNAME_EXISTS')
      await tx.orm.public.Person.where({id}).update({username,passwordHash,...source.updatedFields(new Date())})
    })
  }
  /** Only from a fresh, browser-bound external verification interaction. Never a bearer-token-only reset. */
  async setInitialPasswordVerified(source:OperationSource,id:bigint,identity:ExternalIdentity,channel:RegistrationChannel,stamp:string,password:string){
    if(source.accountId!==id||!source.appId||!['wecom_web','wechat_web'].includes(channel))throw new AccountError('FORBIDDEN')
    const appId=source.appId,value=external(identity),passwordHash=await hashPassword(password)
    return this.audit.mutate(source,{action:'account.password.initialize',resourceType:'account',resourceId:id,authorizationSource:channel},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||!await permitsChannel(tx,app,'password','login')||!await permitsChannel(tx,app,channel,'login'))throw new AccountError('FORBIDDEN')
      const row=await account(tx,id)
      if(row.status!=='active'||(row.passwordHash&&!isInitialPassword(row.passwordHash)))throw new AccountError('FORBIDDEN')
      if(isInitialPassword(row.passwordHash)&&await verifyInitialPassword(password,row.passwordHash))throw new AccountError('INITIAL_PASSWORD_REUSE')
      if(!(await tx.orm.public.LoginIdentity.where({accountId:id,...value}).first()))throw new AccountError('FORBIDDEN')
      let verified=false
      for(const link of await tx.orm.public.ApplicationAuthProvider.where({appId}).all()){
        const provider=await tx.orm.public.AuthProvider.where({id:link.providerId}).first()
        if(provider?.enabled&&provider.kind===providerKind(channel)&&provider.appId===value.namespace&&digest(provider.id+':'+link.createdAt.toISOString()+':'+provider.updatedAt.toISOString()+':'+provider.secretCipher)===stamp)verified=true
      }
      if(!verified)throw new AccountError('FORBIDDEN')
      const username=row.username??normalizeEmail(new PersonVault().open(row).extraFields.email)
      if(!username)throw new AccountError('INVALID_USERNAME')
      const existing=await tx.orm.public.Person.where({username}).first()
      if(existing&&existing.id!==id)throw new AccountError('USERNAME_EXISTS')
      await tx.orm.public.Person.where({id}).update({username,passwordHash,...source.updatedFields(new Date())})
    })
  }
  /** No business admission or caller-supplied identity is used for the
   * center-owned password activation. The runtime supplies fresh proof,
   * and the provider revision and exact binding are rechecked under lock. */
  async setPortalPasswordVerified(source:OperationSource,id:bigint,identity:ExternalIdentity,providerId:bigint,stamp:string,password:string){
    if(source.accountId!==id||source.appId!==null)throw new AccountError('FORBIDDEN')
    const value=external(identity),passwordHash=await hashPassword(password)
    return this.audit.mutate(source,{action:'account.password.initialize',resourceType:'account',resourceId:id,authorizationSource:'personal_center'},async tx=>{
      await lockAccess(tx)
      const row=await account(tx,id)
      if(row.status!=='active'||(row.passwordHash&&!isInitialPassword(row.passwordHash)))throw new AccountError('FORBIDDEN')
      if(isInitialPassword(row.passwordHash)&&await verifyInitialPassword(password,row.passwordHash))throw new AccountError('INITIAL_PASSWORD_REUSE')
      const provider=await tx.orm.public.AuthProvider.where({id:providerId}).first()
      if(!provider?.enabled||!['wecom_web','wechat_web'].includes(provider.kind)||provider.appId!==value.namespace||value.provider!==(provider.kind==='wecom_web'?'wecom':'wechat')||portalProviderStamp(provider)!==stamp)throw new AccountError('FORBIDDEN')
      if(!await tx.orm.public.LoginIdentity.where({accountId:id,...value}).first())throw new AccountError('FORBIDDEN')
      const username=row.username??normalizeEmail(new PersonVault().open(row).extraFields.email)
      if(!username)throw new AccountError('INVALID_USERNAME')
      const existing=await tx.orm.public.Person.where({username}).first()
      if(existing&&existing.id!==id)throw new AccountError('USERNAME_EXISTS')
      await tx.orm.public.Person.where({id}).update({username,passwordHash,...source.updatedFields(new Date())})
    })
  }
  async changePassword(source:OperationSource,id:bigint,oldPassword:string,newPassword:string){
    if(source.accountId!==id)throw new AccountError('FORBIDDEN')
    const passwordHash=await hashPassword(newPassword)
    await this.audit.mutate(source,{action:'account.password.change',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      if(row.status!=='active'||!row.username||!(isInitialPassword(row.passwordHash)?await verifyInitialPassword(oldPassword,row.passwordHash):await verifyPassword(oldPassword,row.passwordHash)))throw new AccountError('INVALID_CREDENTIALS')
      if(isInitialPassword(row.passwordHash)&&await verifyInitialPassword(newPassword,row.passwordHash))throw new AccountError('INITIAL_PASSWORD_REUSE')
      await tx.orm.public.Person.where({id}).update({passwordHash,...source.updatedFields(new Date())})
    })
  }
  async bindVerified(source:OperationSource,id:bigint,input:ExternalIdentity){
    const value=external(input),loginId=await this.ids.next()
    return this.audit.mutate(source,{action:'account.identity.bind',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);if((await account(tx,id)).status!=='active')throw new AccountError('PERSON_UNAVAILABLE')
      const existing=await tx.orm.public.LoginIdentity.where(value).first()
      if(existing){if(existing.accountId!==id)throw new AccountError('IDENTITY_BOUND');return serializeId(existing.id)}
      const now=new Date()
      await tx.orm.public.LoginIdentity.create({id:loginId,accountId:id,...value,createdAt:now,updatedAt:now})
      await tx.orm.public.Person.where({id}).update(source.updatedFields(now))
      return serializeId(loginId)
    })
  }
  async resolveVerified(input:ExternalIdentity){
    const binding=await this.db.client.orm.public.LoginIdentity.where(external(input)).first()
    if(!binding)return null
    const row=await this.db.client.orm.public.Person.where({id:binding.accountId}).first()
    if(!row||row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    return dto(row)
  }
  async identities(id:bigint){
    await this.get(id)
    return (await this.db.client.orm.public.LoginIdentity.where({accountId:id}).all()).map(r=>({id:serializeId(r.id),provider:r.provider,namespace:r.namespace,createdAt:r.createdAt.toISOString()}))
  }
  async unbind(source:OperationSource,id:bigint,loginId:bigint,revoke?:(tx:Transaction)=>Promise<boolean>){
    serializeId(loginId)
    return this.audit.mutate(source,{action:'account.identity.unbind',resourceType:'account',resourceId:id,relatedResourceId:loginId},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      const bindings=await tx.orm.public.LoginIdentity.where({accountId:id}).all()
      if(!bindings.some(r=>r.id===loginId))throw new AccountError('NOT_FOUND')
      if(row.status==='active'&&bindings.length===1&&!(row.username&&row.passwordHash&&!isInitialPassword(row.passwordHash)))throw new AccountError('LAST_LOGIN_REQUIRED')
      await tx.orm.public.LoginIdentity.where({id:loginId}).delete()
      await tx.orm.public.Person.where({id}).update(source.updatedFields(new Date()))
      return revoke?await revoke(tx):false
    })
  }
  async setStatus(source:OperationSource,id:bigint,status:'active'|'disabled'){
    if(!['active','disabled'].includes(status))throw new AccountError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'account.status',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);await account(tx,id)
      const admin=await tx.orm.public.Administrator.where({accountId:id}).first()
      if(status==='disabled'&&admin?.kind==='super'&&admin.enabled)throw new AccountError('SUPER_ADMIN_PROTECTED')
      await tx.orm.public.Person.where({id}).update({status,...source.updatedFields(new Date())})
    })
  }
}
