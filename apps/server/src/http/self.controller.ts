import {CENTER_APP_ID} from '#src/access/center-application'
import {isBase} from '#src/person/person-fields'
import {Controller,Get,Post,Delete,Headers,Body,Param} from '@nestjs/common'
import {HttpAuthorization,only} from '#src/http/http-authorization'
import {OPERATIONS,ADMIN_CAPABILITIES} from '#src/access/access.service'
import {AccessError} from '#src/common/errors'
import {OidcStorage} from '#src/oidc/storage'
import {parseId} from '#src/common/id'
import {AccountService} from '#src/account/account.service'
@Controller('v1/me')
export class SelfController{
  constructor(private readonly auth:HttpAuthorization,private readonly storage:OidcStorage,private readonly accounts:AccountService){}
  @Get('profile')
  async profile(@Headers('authorization') h:string){
    const p=await this.auth.principal(h)
    if(p.kind!=='administrator'&&p.kind!=='personal')throw new AccessError('FORBIDDEN')
    const account=await this.accounts.get(p.accountId)
    const person=await this.auth.persons.get(p.accountId)
    const admin=await this.auth.access.administrator(p.accountId)
    return {personId:account.personId,kind:admin?.kind??'personal',capabilities:admin?.capabilities??[],organizationIds:admin?.organizationIds??[],operations:admin?.kind==='super'?OPERATIONS:[],availableCapabilities:admin?.kind==='super'?ADMIN_CAPABILITIES:[],name:person.name,account,bindings:await this.accounts.identities(p.accountId)}
  }
  @Get('person-fields')
  async personFields(@Headers('authorization') h:string){
    const p=await this.auth.principal(h)
    if(p.kind!=='administrator'&&p.kind!=='personal')throw new AccessError('FORBIDDEN')
    return this.auth.persons.snapshot(async tx=>{
    const person=await this.auth.persons.get(p.accountId,tx)
    if(person.status!=='active')throw new AccessError('FORBIDDEN')
    const readable=await this.auth.access.fieldCodes(CENTER_APP_ID,'read',tx)
    // Name is already visible in the authenticated workspace; all other
    // profile values require explicit center application read permission.
    return (await this.auth.persons.listFields(tx))
      .filter(f=>f.enabled&&(f.code==='name'||readable.has(f.code)))
      .sort((a,b)=>a.sort-b.sort)
      .map(f=>({id:f.id,code:f.code,name:f.name,type:f.type,options:f.options,value:(isBase(f.code)?person[f.code]:person.extraFields[f.code])??null}))
    })
  }
  @Get('identities')
  async identities(@Headers('authorization') h:string){return this.auth.runtime.selfIdentities(h)}
  @Post('identities/start')
  async startIdentity(@Headers('authorization') h:string,@Body() input:unknown){
    const body=only(input,['providerId'])
    return this.auth.runtime.startSelfBinding(h,parseId(body.providerId))
  }
  @Post('identities/finish')
  async finishIdentity(@Headers('authorization') h:string,@Body() input:unknown){
    const body=only(input,['ticket','verifier'])
    return this.auth.runtime.finishSelfBinding(h,body.ticket,body.verifier)
  }
  @Delete('identities/:id')
  async unbindIdentity(@Headers('authorization') h:string,@Param('id') id:string){
    const {principal,sessionId}=await this.auth.runtime.currentSession(h)
    if(principal.kind!=='personal'&&principal.kind!=='administrator')throw new AccessError('FORBIDDEN')
    const revoked=await this.accounts.unbind(this.auth.runtime.source(principal),principal.accountId,parseId(id),tx=>this.storage.revokeAfterUnbind(tx,principal.accountId,sessionId))
    return {ok:true,reauthRequired:revoked}
  }
  @Get('sessions')
  async sessions(@Headers('authorization') h:string){const p=await this.auth.principal(h);if(p.kind==='application')throw new AccessError('FORBIDDEN');return this.storage.sessions(p.accountId)}
  @Post('sessions/revoke')
  async revoke(@Headers('authorization') h:string,@Body() input:unknown){
    const p=await this.auth.principal(h);if(p.kind==='application')throw new AccessError('FORBIDDEN')
    const body=only(input,['sessionId'])
    return {revoked:await this.storage.revoke(this.auth.runtime.source(p),p.accountId,body.sessionId as string|undefined)}
  }
  @Post('logout')
  async logout(@Headers('authorization') h:string){
    const {principal,sessionId}=await this.auth.runtime.currentSession(h)
    return {revoked:await this.storage.revoke(this.auth.runtime.source(principal),principal.accountId,sessionId)}
  }
  @Post('password')
  async change(@Headers('authorization') h:string,@Body() input:unknown){
    const p=await this.auth.principal(h);if(p.kind==='application')throw new AccessError('FORBIDDEN')
    const body=only(input,['oldPassword','newPassword']),source=this.auth.runtime.source(p)
    await this.accounts.changePassword(source,p.accountId,body.oldPassword as string,body.newPassword as string)
    await this.storage.revoke(source,p.accountId);return {ok:true}
  }
}
