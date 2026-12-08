import {nextRevisionDate} from '#src/person/field-transaction'
import {CENTER_APP_ID,centerProviderBinding} from '#src/access/center-application'
import type {AuditService,Transaction} from '#src/common/audit.service'
import type {SnowflakeService} from '#src/common/snowflake.service'
import {OperationSource} from '#src/common/operation-source'
import {lockAccess} from '#src/access/lock'
import {lockStorage} from '#src/oidc/application-records'
import {permitsChannel,providerKind,type RegistrationChannel} from '#src/access/channel-policy'
import {authenticationRegistry} from '#src/authentication/registry'
import {verifyPersonalPassword} from '#src/authentication/adapters/password'
import type {VerifiedIdentity,IdentityKey} from '#src/authentication/contracts'
import {AccountError,external,account,dto,initialRegistrationHash,type ExternalIdentity} from '#src/account/model'
import {normalizePhone,normalizeEmail} from '#src/account/email'
import {hashPassword,isInitialPassword,verifyInitialPassword} from '#src/account/password'
import {digest,ProtocolSecrets} from '#src/oidc/secrets'
import {readProfileField} from '#src/person/person-vault'
import type {PersonService} from '#src/person/person.service'
export type FederatedProof={identity:VerifiedIdentity;channel:RegistrationChannel;stamp:string;phone?:string;centerProviderId?:bigint}
export type IdentityOptions={registration?:unknown;formRevision?:string;bindUsername?:string;bindPassword?:string;newPassword?:string;lookupOnly?:boolean;expectedSub?:string;knownPersonId?:bigint}
/** Correlation keys can resolve a person; a phone match alone never can. */
async function resolveIdentityKeys(tx:Transaction,keys:readonly IdentityKey[]){
  let id:bigint|undefined
  for(const key of keys){
    const binding=await tx.orm.public.LoginIdentity.where(key).first()
    if(!binding)continue
    if(id!==undefined&&id!==binding.accountId)throw new AccountError('IDENTITY_CONFLICT')
    id=binding.accountId
  }
  return id
}
/** Transactional identity resolution; no upstream HTTP calls or token issuance. */
export class IdentityResolver{
  constructor(private readonly ids:SnowflakeService,private readonly audit:AuditService){}
  async portal(providerId:bigint,stamp:string,verified:VerifiedIdentity,channel?:string,own?:{accountId:bigint;sessionId:string}){
    const primary=external(verified),aliases=(verified.aliases??[]).map(external),keys=[primary,...aliases]
    const ids=await Promise.all(keys.map(()=>this.ids.next()))
    return this.audit.mutate(own?OperationSource.fromVerifiedPrincipal({kind:'personal',accountId:own.accountId}):OperationSource.system(),{action:own?'account.identity.bind':'account.identity.portal',resourceType:'account',authorizationSource:'personal_center'},async tx=>{
      await lockAccess(tx)
      const {provider,stamp:currentStamp}=await centerProviderBinding(tx,providerId,channel)
      if(!authenticationRegistry.matches(provider.kind,provider.appId,primary)||!authenticationRegistry.validAliases(provider.kind,provider.unionScope,aliases)||currentStamp!==stamp)throw new AccountError('FORBIDDEN')
      const matched=await resolveIdentityKeys(tx,keys)
      if(own){
        await lockStorage(tx)
        const session=await tx.orm.public.OidcRecord.where({model:'Session',accountId:String(own.accountId),uid:own.sessionId}).first()
        if(!session||session.expiresAt.getTime()<=Date.now())throw new AccountError('FORBIDDEN')
        if(matched!==undefined&&matched!==own.accountId)throw new AccountError('IDENTITY_BOUND')
      }
      const id=own?.accountId??matched
      if(id===undefined)return {account:null,changed:false}
      const row=await account(tx,id)
      if(row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
      const now=new Date()
      let changed=false
      for(const [i,key] of keys.entries()){
        if(!await tx.orm.public.LoginIdentity.where(key).first()){
          await tx.orm.public.LoginIdentity.create({id:ids[i],accountId:id,...key,createdAt:now,updatedAt:now});changed=true
        }
      }
      return {account:dto(row),changed}
    },result=>result.account?BigInt(result.account.personId):null,result=>result.changed).then(r=>r.account)
  }
  async application(source:OperationSource,persons:PersonService,proof:FederatedProof,options:IdentityOptions){
    if(!source.appId)throw new AccountError('FORBIDDEN')
    const appId=source.appId,identity=external(proof.identity),channel=proof.channel
    const aliases=(proof.identity.aliases??[]).map(external)
    const phone=proof.phone?normalizePhone(proof.phone):null
    if(proof.phone&&!phone)throw new AccountError('INVALID_IDENTITY')
    const phoneAlias=phone?{provider:'phone',namespace:'e164',subject:phone}:null
    const passwordHash=options.newPassword===undefined?undefined:await hashPassword(options.newPassword)
    const [personId,identityId,phoneId,...aliasIds]=await Promise.all([this.ids.next(),this.ids.next(),this.ids.next(),...aliases.map(()=>this.ids.next())])
    return this.audit.mutate(source,{action:options.knownPersonId!==undefined?'account.create':options.registration!==undefined?'account.register':'account.identity.authenticate',resourceType:'account',authorizationSource:channel},async tx=>{
      await lockAccess(tx)
      const app=await tx.orm.public.Application.where({id:appId}).first()
      if(!app||!await permitsChannel(tx,app,channel,'login'))throw new AccountError('FORBIDDEN')
      if(passwordHash){
        const setting=await tx.orm.public.RegistrationSettings.where({id:1}).first()
        if(setting&&new ProtocolSecrets().open<string>(setting.defaultPasswordCipher,'registration-default-password')===options.newPassword)throw new AccountError('INITIAL_PASSWORD_REUSE')
      }
      let verified=false
      if(appId===CENTER_APP_ID){
        if(proof.centerProviderId===undefined||phone||options.knownPersonId!==undefined)throw new AccountError('FORBIDDEN')
        const {provider,stamp}=await centerProviderBinding(tx,proof.centerProviderId,channel)
        verified=stamp===proof.stamp&&authenticationRegistry.matches(provider.kind,provider.appId,identity)&&authenticationRegistry.validAliases(provider.kind,provider.unionScope,aliases)
      }else{
        if(proof.centerProviderId!==undefined)throw new AccountError('FORBIDDEN')
      for(const link of await tx.orm.public.ApplicationAuthProvider.where({appId}).all()){
        const provider=await tx.orm.public.AuthProvider.where({id:link.providerId}).first()
        if(provider?.enabled&&provider.kind===providerKind(channel)&&authenticationRegistry.matches(provider.kind,provider.appId,identity)&&authenticationRegistry.validAliases(provider.kind,provider.unionScope,aliases)&&(!phone||!!authenticationRegistry.find(provider.kind)?.verifyPhone)&&digest(provider.id+':'+link.createdAt.toISOString()+':'+provider.updatedAt.toISOString()+':'+provider.secretCipher)===proof.stamp)verified=true
      }
      }
      if(!verified)throw new AccountError('FORBIDDEN')
      const matched=await resolveIdentityKeys(tx,[identity,...aliases])
      if(appId===CENTER_APP_ID&&options.registration!==undefined&&matched!==undefined)throw new AccountError('IDENTITY_CONFLICT')
      if(options.expectedSub!==undefined&&String(matched)!==options.expectedSub)throw new AccountError('IDENTITY_CONFLICT')
      const phoneBinding=phoneAlias?await tx.orm.public.LoginIdentity.where(phoneAlias).first():null
      let id=matched,registered=false,changed=false
      if(options.bindUsername!==undefined){
        const row=await verifyPersonalPassword(tx,options.bindUsername,options.bindPassword??'')
        if(!row||(source.accountId!==null&&source.accountId!==row.id)||(matched!==undefined&&matched!==row.id))throw new AccountError('INVALID_CREDENTIALS')
        id=row.id
      }
      if(options.knownPersonId!==undefined){
        if(source.accountId!==null||options.registration!==undefined||options.bindUsername!==undefined||options.newPassword!==undefined||phone||options.lookupOnly||options.expectedSub!==undefined)throw new AccountError('FORBIDDEN')
        if(!await permitsChannel(tx,app,channel,'registration'))throw new AccountError('REGISTRATION_CLOSED')
        if(matched!==undefined)throw new AccountError(matched===options.knownPersonId?'ACCOUNT_EXISTS':'IDENTITY_CONFLICT')
        const known=await account(tx,options.knownPersonId)
        if(known.status!=='active')throw new AccountError('PERSON_UNAVAILABLE')
        if(known.passwordHash||await tx.orm.public.LoginIdentity.where({accountId:known.id}).first())throw new AccountError('ACCOUNT_EXISTS')
        const username=normalizeEmail(readProfileField(known,'email'))
        if(username){
          const existing=await tx.orm.public.Person.where({username}).first()
          if(existing&&existing.id!==known.id)throw new AccountError('USERNAME_EXISTS')
        }
        await tx.orm.public.Person.where({id:known.id}).update({username,passwordHash:await initialRegistrationHash(tx),...source.updatedFields(nextRevisionDate(known.updatedAt))})
        id=known.id;registered=true
      }
      if(id===undefined){
        if(options.lookupOnly)throw new AccountError('IDENTITY_NOT_BOUND')
        if(!await permitsChannel(tx,app,channel,'registration'))throw new AccountError('REGISTRATION_CLOSED')
        if(options.registration===undefined)throw new AccountError('REGISTRATION_REQUIRED')
        if(phoneBinding)throw new AccountError('PHONE_BINDING_REQUIRED')
        if(phone&&await tx.orm.public.Person.where({username:phone}).first())throw new AccountError('PHONE_BINDING_REQUIRED')
        await persons.createForRegistration(tx,source,personId,options.registration,{registrationMethod:channel,verifiedMobile:phone,formRevision:options.formRevision,passwordHash:passwordHash??await initialRegistrationHash(tx)})
        id=personId;registered=true
      }
      const row=await account(tx,id)
      if(row.status!=='active')throw new AccountError('INVALID_CREDENTIALS')
      if(phoneBinding&&phoneBinding.accountId!==id)throw new AccountError('PHONE_BINDING_REQUIRED')
      const now=new Date()
      const put=async(value:ExternalIdentity,aliasId:bigint)=>{
        const existing=await tx.orm.public.LoginIdentity.where(value).first()
        if(existing&&existing.accountId!==id)throw new AccountError('IDENTITY_CONFLICT')
        if(!existing){await tx.orm.public.LoginIdentity.create({id:aliasId,accountId:id,...value,createdAt:now,updatedAt:now});changed=true}
      }
      await put(identity,identityId)
      for(const [i,alias] of aliases.entries())await put(alias,aliasIds[i])
      if(phoneAlias){
        // A phone alias requires a new platform authorization, never a typed mobile field.
        const other=await tx.orm.public.Person.where({username:phone!}).first()
        if(other&&other.id!==id)throw new AccountError('PHONE_BINDING_REQUIRED')
        const existingPhones=await tx.orm.public.LoginIdentity.where({accountId:id,provider:'phone',namespace:'e164'}).all()
        if(existingPhones.some(p=>p.subject!==phone))throw new AccountError('PHONE_CHANGE_REQUIRES_ADMIN')
        if(await persons.syncVerifiedMobile(tx,source,id,phone!))changed=true
        await put(phoneAlias,phoneId)
      }
      const username=(phone&&normalizePhone(row.username)?phone:row.username)??phone??(passwordHash?normalizeEmail(readProfileField(row,'email')):null)
      if(username&&username!==row.username){
        const other=await tx.orm.public.Person.where({username}).first()
        if(other&&other.id!==id)throw new AccountError('USERNAME_EXISTS')
      }
      if(passwordHash&&!registered){
        if(!username||(row.passwordHash&&!isInitialPassword(row.passwordHash)))throw new AccountError('FORBIDDEN')
        if(isInitialPassword(row.passwordHash)&&await verifyInitialPassword(options.newPassword!,row.passwordHash))throw new AccountError('INITIAL_PASSWORD_REUSE')
      }
      if(username!==row.username||passwordHash&&!registered)await tx.orm.public.Person.where({id}).update({username,...(passwordHash&&!registered?{passwordHash}:{}),...source.updatedFields(nextRevisionDate((await account(tx,id)).updatedAt))})
      return {account:dto(await account(tx,id)),registered,changed:changed||username!==row.username||passwordHash!==undefined}
    },result=>BigInt(result.account.personId),result=>result.registered||result.changed)
  }
}
