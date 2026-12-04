import type {TokenEndpointGrantContext} from 'oidc-provider'
import type {IncomingMessage} from 'node:http'
import type {AccountService} from '#src/account/account.service'
import type {AccessService} from '#src/access/access.service'
import type {PersonService} from '#src/person/person.service'
import type {ExternalLoginService} from '#src/oidc/external.service'
import type {VerifiedIdentity,IdentityKey} from '#src/authentication/contracts'
export interface GrantServices{
  accounts:AccountService
  access:AccessService
  persons:PersonService
  external:ExternalLoginService
  issuer:string
  prefix:string
  redis:{set(key:string,value:string,options:{NX:true;EX:number}):Promise<string|null>;getDel(key:string):Promise<string|null>}
  requestIp(req:IncomingMessage):string
  limit(key:string,max:number,seconds:number):Promise<boolean>
  lookupFederated(appId:bigint,channel:string,stamp:string,identity:VerifiedIdentity):Promise<Awaited<ReturnType<AccountService['resolvePortalIdentity']>>>
  admitLogin(accountId:string,clientId:string,method:string,identity?:IdentityKey,registered?:boolean):Promise<boolean>
  issueExternalSession(ctx:TokenEndpointGrantContext,accountId:string,nonce:string,grantType:string):Promise<void>
}
