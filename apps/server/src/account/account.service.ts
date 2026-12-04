import { Injectable } from '@nestjs/common'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService, type Transaction } from '#src/common/audit.service'
import { SnowflakeService } from '#src/common/snowflake.service'
import { OperationSource } from '#src/common/operation-source'
import { serializeId } from '#src/common/id'
import { lockAccess } from '#src/access/lock'
import {explicitPolicy,permitsChannel,providerKind,type RegistrationChannel} from '#src/access/channel-policy'
import { hashPassword, verifyPassword, validatePassword, isInitialPassword, hashInitialPassword, verifyInitialPassword } from '#src/account/password'
import {normalizeEmail,normalizeLogin,normalizePhone} from '#src/account/email'
import {digest,ProtocolSecrets,portalProviderStamp} from '#src/oidc/secrets'
import {PersonVault} from '#src/person/person-vault'
import { PersonService } from '#src/person/person.service'
import {AccountError,external,usernameOf,dto,account,initialRegistrationHash,type ExternalIdentity} from '#src/account/model'
export {AccountError} from '#src/account/model'
import {IdentityResolver,type FederatedProof,type IdentityOptions} from '#src/account/identity-resolver'
import {authenticationRegistry} from '#src/authentication/registry'
import {verifyPersonalPassword} from '#src/authentication/adapters/password'
import type {VerifiedIdentity} from '#src/authentication/contracts'
@Injectable()
export class AccountService {
  constructor(private readonly db:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService){this.resolver=new IdentityResolver(ids,audit)}
  private readonly resolver:IdentityResolver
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
      if(requireOpenRegistration){if(!binding&&!email)throw new AccountError('INVALID_USERNAME');username=email}
      else if(normalizePhone(username))throw new AccountError('INVALID_USERNAME')
      else if(email&&username&&username!==email)throw new AccountError('INVALID_USERNAME')
      else if(email&&!username&&binding)username=email
      if(p.passwordHash||await tx.orm.public.LoginIdentity.where({accountId:id}).first())throw new AccountError('ACCOUNT_EXISTS')
      const found=username?await tx.orm.public.Person.where({username}).first():null
      if(found&&found.id!==id)throw new AccountError('USERNAME_EXISTS')
      if(binding&&await tx.orm.public.LoginIdentity.where(binding).first())throw new AccountError('IDENTITY_BOUND')
      const now=new Date()
      await tx.orm.public.Person.where({id}).update({username,passwordHash:passwordHash??(requireOpenRegistration&&binding?await initialRegistrationHash(tx):null),...source.updatedFields(now)})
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
      await persons.createForRegistration(tx,source,personId,input,{registrationMethod:!explicitPolicy(app.authConfig)&&registrationMethod?(authenticationRegistry.channel(registrationMethod)?.legacySource??registrationMethod):registrationMethod??binding.provider,passwordHash:await initialRegistrationHash(tx),requireEmail:false})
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
    const row=await verifyPersonalPassword(this.db.client,username,password)
    if(!row)throw new AccountError('INVALID_CREDENTIALS')
    return dto(row)
  }
  /** Internal administrative reset or independently verified account owner only. */
  async setPassword(source:OperationSource,id:bigint,usernameInput:string,password:string){
    const username=usernameOf(usernameInput),passwordHash=await hashPassword(password)
    await this.audit.mutate(source,{action:'account.password.set',resourceType:'account',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await account(tx,id)
      const email=normalizeEmail(new PersonVault().open(row).extraFields.email)
      if(normalizePhone(username)){if(!await tx.orm.public.LoginIdentity.where({accountId:id,provider:'phone',namespace:'e164',subject:username}).first())throw new AccountError('INVALID_USERNAME')}else if(email&&username!==email)throw new AccountError('INVALID_USERNAME')
      const found=await tx.orm.public.Person.where({username}).first()
      if(found&&found.id!==id)throw new AccountError('USERNAME_EXISTS')
      await tx.orm.public.Person.where({id}).update({username,passwordHash,...source.updatedFields(new Date())})
    })
  }
  /** Only from a fresh, browser-bound external verification interaction. Never a bearer-token-only reset. */
  async setInitialPasswordVerified(source:OperationSource,id:bigint,identity:ExternalIdentity,channel:RegistrationChannel,stamp:string,password:string){
    if(source.accountId!==id||!source.appId||!authenticationRegistry.browser(channel))throw new AccountError('FORBIDDEN')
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
        if(provider?.enabled&&provider.kind===providerKind(channel)&&authenticationRegistry.matches(provider.kind,provider.appId,value)&&digest(provider.id+':'+link.createdAt.toISOString()+':'+provider.updatedAt.toISOString()+':'+provider.secretCipher)===stamp)verified=true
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
      if(!provider?.enabled||!authenticationRegistry.browser(provider.kind)||!authenticationRegistry.matches(provider.kind,provider.appId,value)||portalProviderStamp(provider)!==stamp)throw new AccountError('FORBIDDEN')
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
  resolvePortalIdentity(providerId:bigint,stamp:string,identity:VerifiedIdentity){
    return this.resolver.portal(providerId,stamp,identity)
  }
  resolveFederated(source:OperationSource,persons:PersonService,proof:FederatedProof,options:IdentityOptions={}){
    return this.resolver.application(source,persons,proof,options)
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
      const removed=bindings.find(r=>r.id===loginId)!
      const remaining=bindings.filter(r=>r.id!==loginId)
      const username=removed.provider==='phone'&&row.username===removed.subject?normalizeEmail(new PersonVault().open(row).extraFields.email):row.username
      const conflict=username&&username!==row.username?await tx.orm.public.Person.where({username}).first():null
      const nextUsername=conflict&&conflict.id!==id?null:username
      const hasPersonalPassword=!!row.passwordHash&&!isInitialPassword(row.passwordHash)&&((nextUsername&&!normalizePhone(nextUsername))||remaining.some(r=>r.provider==='phone'))
      if(row.status==='active'&&!remaining.some(r=>r.provider!=='phone')&&!hasPersonalPassword)throw new AccountError('LAST_LOGIN_REQUIRED')
      await tx.orm.public.LoginIdentity.where({id:loginId}).delete()
      await tx.orm.public.Person.where({id}).update({username:nextUsername,...source.updatedFields(new Date())})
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
