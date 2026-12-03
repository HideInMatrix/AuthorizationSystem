import { Injectable } from '@nestjs/common'
import { DatabaseService } from '../prisma/database.module.js'
import { AuditService, type Transaction } from '../common/audit.service.js'
import { SnowflakeService } from '../common/snowflake.service.js'
import type { OperationSource } from '../common/operation-source.js'
import { serializeId } from '../common/id.js'
import { lockAccess } from '../access/lock.js'
import { hashPassword, verifyPassword } from './password.js'
import {normalizeEmail,normalizeLogin} from './email.js'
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
type AccountRow={personId:bigint;username:string|null;passwordHash:string|null;status:string;createdAt:Date;updatedAt:Date}
function dto(row:AccountRow){return {personId:serializeId(row.personId),username:row.username,hasPassword:!!row.passwordHash,status:row.status,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}}
async function account(tx:Transaction,id:bigint){
  serializeId(id)
  const row=await tx.orm.public.Account.where({personId:id}).first()
  if(!row)throw new AccountError('NOT_FOUND')
  return row
}
@Injectable()
export class AccountService {
  constructor(private readonly db:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService){}
  /** Caller must independently establish control of the person and external credential.
   * Never use createOrMatch result alone as evidence of identity. */
  async create(source:OperationSource,personId:bigint,input:{username?:string;password?:string;verifiedExternal?:ExternalIdentity},requireOpenRegistration=false,registrationMethod?:string){
    serializeId(personId)
    let username=input.username===undefined?null:usernameOf(input.username)
    if((username===null)!==(input.password===undefined))throw new AccountError('PASSWORD_PAIR_REQUIRED')
    const binding=input.verifiedExternal===undefined?null:external(input.verifiedExternal)
    if(!username&&!binding)throw new AccountError('LOGIN_REQUIRED')
    const passwordHash=input.password===undefined?null:await hashPassword(input.password)
    const id=personId, loginId=binding?await this.ids.next():null
    return this.audit.mutate(source,{action:'account.create',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx)
      if(requireOpenRegistration){const app=source.appId?await tx.orm.public.Application.where({id:source.appId}).first():null;if(app?.status!=='active'||app.registrationPolicy!=='open')throw new AccountError('REGISTRATION_CLOSED')}
      const p=await tx.orm.public.Person.where({id:personId}).first()
      if(!p||p.status!=='active')throw new AccountError('PERSON_UNAVAILABLE')
      const email=normalizeEmail(new PersonVault().open(p).extraFields.email)
      // Trusted server registration of an existing person uses their recorded email;
      // it never claims another person merely by matching email.
      if(requireOpenRegistration){if(!email)throw new AccountError('INVALID_USERNAME');username=email}
      else if(email&&username&&username!==email)throw new AccountError('INVALID_USERNAME')
      else if(email&&!username&&binding)username=email
      if(await tx.orm.public.Account.where({personId}).first())throw new AccountError('ACCOUNT_EXISTS')
      if(username&&await tx.orm.public.Account.where({username}).first())throw new AccountError('USERNAME_EXISTS')
      if(binding&&await tx.orm.public.LoginIdentity.where(binding).first())throw new AccountError('IDENTITY_BOUND')
      const now=new Date()
      const row=await tx.orm.public.Account.create({personId,username,passwordHash,registrationMethod:registrationMethod??(binding?binding.provider:source.accountId?'administrator':'system'),status:'active',...source.createdFields(now)})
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
      if(app?.status!=='active'||app.registrationPolicy!=='open')throw new AccountError('REGISTRATION_CLOSED')
      if(await tx.orm.public.LoginIdentity.where(binding).first())throw new AccountError('IDENTITY_BOUND')
      const username=await persons.createForRegistration(tx,source,personId,input)
      if(await tx.orm.public.Account.where({username}).first())throw new AccountError('USERNAME_EXISTS')
      const now=new Date()
      const row=await tx.orm.public.Account.create({personId,username,passwordHash:null,registrationMethod:registrationMethod??binding.provider,status:'active',...source.createdFields(now)})
      await tx.orm.public.LoginIdentity.create({id:loginId,accountId:id,...binding,createdAt:now,updatedAt:now})
      return dto(row)
    })
  }
  /** Public application registration, only when no external channel is configured. */
  async registerPassword(source:OperationSource,persons:PersonService,input:unknown,password:string){
    if(!source.appId)throw new AccountError('FORBIDDEN')
    const appId=source.appId,passwordHash=await hashPassword(password),personId=await this.ids.next()
    return this.audit.mutate(source,{action:'account.register',resourceType:'account',resourceId:personId,relatedResourceId:personId,authorizationSource:'password'},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(app?.status!=='active'||app.registrationPolicy!=='open'||(await tx.orm.public.ApplicationAuthProvider.where({appId}).first()))throw new AccountError('REGISTRATION_CLOSED')
      const username=await persons.createForRegistration(tx,source,personId,input)
      if(await tx.orm.public.Account.where({username}).first())throw new AccountError('USERNAME_EXISTS')
      const now=new Date()
      return dto(await tx.orm.public.Account.create({personId,username,passwordHash,registrationMethod:'password',status:'active',...source.createdFields(now)}))
    })
  }
  async get(id:bigint){serializeId(id);const row=await this.db.client.orm.public.Account.where({personId:id}).first();if(!row)throw new AccountError('NOT_FOUND');return dto(row)}
  async list(page=1,size=20){return (await this.db.client.orm.public.Account.orderBy(r=>r.personId.asc()).offset((page-1)*size).limit(size).all()).map(dto)}
  async forPerson(personId:bigint){serializeId(personId);const row=await this.db.client.orm.public.Account.where({personId}).first();return row?dto(row):null}
  async authenticate(username:string,password:string){
    const normalized=normalizeLogin(username)??''
    const row=normalized?await this.db.client.orm.public.Account.where({username:normalized}).first():null
    const valid=await verifyPassword(password,row?.passwordHash??null)
    if(!valid||!row||row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    const person=await this.db.client.orm.public.Person.where({id:row.personId}).first()
    if(!person||person.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    return dto(row)
  }
  /** Internal administrative reset or independently verified account owner only. */
  async setPassword(source:OperationSource,id:bigint,usernameInput:string,password:string){
    const username=usernameOf(usernameInput),passwordHash=await hashPassword(password)
    await this.audit.mutate(source,{action:'account.password.set',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);await account(tx,id)
      const found=await tx.orm.public.Account.where({username}).first()
      if(found&&found.personId!==id)throw new AccountError('USERNAME_EXISTS')
      await tx.orm.public.Account.where({personId:id}).update({username,passwordHash,...source.updatedFields(new Date())})
    })
  }
  async changePassword(source:OperationSource,id:bigint,oldPassword:string,newPassword:string){
    if(source.accountId!==id)throw new AccountError('FORBIDDEN')
    const passwordHash=await hashPassword(newPassword)
    await this.audit.mutate(source,{action:'account.password.change',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      if(row.status!=='active'||!row.username||!await verifyPassword(oldPassword,row.passwordHash))throw new AccountError('INVALID_CREDENTIALS')
      await tx.orm.public.Account.where({personId:id}).update({passwordHash,...source.updatedFields(new Date())})
    })
  }
  async bindVerified(source:OperationSource,id:bigint,input:ExternalIdentity){
    const value=external(input),loginId=await this.ids.next()
    return this.audit.mutate(source,{action:'account.identity.bind',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);await account(tx,id)
      const existing=await tx.orm.public.LoginIdentity.where(value).first()
      if(existing){if(existing.accountId!==id)throw new AccountError('IDENTITY_BOUND');return serializeId(existing.id)}
      const now=new Date()
      await tx.orm.public.LoginIdentity.create({id:loginId,accountId:id,...value,createdAt:now,updatedAt:now})
      await tx.orm.public.Account.where({personId:id}).update(source.updatedFields(now))
      return serializeId(loginId)
    })
  }
  async resolveVerified(input:ExternalIdentity){
    const binding=await this.db.client.orm.public.LoginIdentity.where(external(input)).first()
    if(!binding)return null
    const row=await this.db.client.orm.public.Account.where({personId:binding.accountId}).first()
    if(!row||row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    const person=await this.db.client.orm.public.Person.where({id:row.personId}).first()
    if(!person||person.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
    return dto(row)
  }
  async identities(id:bigint){
    await this.get(id)
    return (await this.db.client.orm.public.LoginIdentity.where({accountId:id}).all()).map(r=>({id:serializeId(r.id),provider:r.provider,namespace:r.namespace,createdAt:r.createdAt.toISOString()}))
  }
  async unbind(source:OperationSource,id:bigint,loginId:bigint){
    serializeId(loginId)
    await this.audit.mutate(source,{action:'account.identity.unbind',resourceType:'account',resourceId:id,relatedResourceId:loginId},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      const bindings=await tx.orm.public.LoginIdentity.where({accountId:id}).all()
      if(!bindings.some(r=>r.id===loginId))throw new AccountError('NOT_FOUND')
      if(row.status==='active'&&bindings.length===1&&!(row.username&&row.passwordHash))throw new AccountError('LAST_LOGIN_REQUIRED')
      await tx.orm.public.LoginIdentity.where({id:loginId}).delete()
      await tx.orm.public.Account.where({personId:id}).update(source.updatedFields(new Date()))
    })
  }
  async setStatus(source:OperationSource,id:bigint,status:'active'|'disabled'){
    if(!['active','disabled'].includes(status))throw new AccountError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'account.status',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      if(status==='active'&&!(row.username&&row.passwordHash)&&!await tx.orm.public.LoginIdentity.where({accountId:id}).first())throw new AccountError('LAST_LOGIN_REQUIRED')
      const admin=await tx.orm.public.Administrator.where({accountId:id}).first()
      if(status==='disabled'&&admin?.kind==='super'&&admin.enabled)throw new AccountError('SUPER_ADMIN_PROTECTED')
      await tx.orm.public.Account.where({personId:id}).update({status,...source.updatedFields(new Date())})
    })
  }
}
