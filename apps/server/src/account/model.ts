import type {Transaction} from '#src/common/audit.service'
import {serializeId} from '#src/common/id'
import {normalizeLogin} from '#src/account/email'
import {isInitialPassword,hashInitialPassword} from '#src/account/password'
import {ProtocolSecrets} from '#src/oidc/secrets'
export class AccountError extends Error {constructor(readonly code:string){super(code)}}
export type ExternalIdentity={provider:string;namespace:string;subject:string}
export function external(value:ExternalIdentity){
  if(!value||!['provider','namespace','subject'].every(k=>typeof value[k as keyof ExternalIdentity]==='string'&&value[k as keyof ExternalIdentity].length>0&&value[k as keyof ExternalIdentity].length<=512&&!value[k as keyof ExternalIdentity].includes('\u0000')))throw new AccountError('INVALID_IDENTITY')
  if(!/^[a-z][a-z0-9_-]{0,63}$/.test(value.provider)||value.provider==='password')throw new AccountError('INVALID_IDENTITY')
  return {provider:value.provider,namespace:value.namespace,subject:value.subject}
}
export function usernameOf(value:string){
  const username=normalizeLogin(value)
  if(!username)throw new AccountError('INVALID_USERNAME')
  return username
}
type AccountRow={id:bigint;username:string|null;passwordHash:string|null;status:string;createdAt:Date;updatedAt:Date}
export function dto(row:AccountRow){return {personId:serializeId(row.id),username:row.username,hasPassword:!!row.passwordHash,initialPassword:isInitialPassword(row.passwordHash),status:row.status,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}}
export async function account(tx:Transaction,id:bigint){
  serializeId(id)
  const row=await tx.orm.public.Person.where({id}).first()
  if(!row)throw new AccountError('NOT_FOUND')
  return row
}
export async function initialRegistrationHash(tx:Transaction){
    const setting=await tx.orm.public.RegistrationSettings.where({id:1}).first()
    return setting?hashInitialPassword(new ProtocolSecrets().open<string>(setting.defaultPasswordCipher,'registration-default-password')):null
  }
