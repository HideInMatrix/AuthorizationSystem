import {normalizeLogin,normalizePhone} from '#src/account/email'
import {isInitialPassword,verifyPassword} from '#src/account/password'
import type {Database} from '#src/prisma/database'
import type {Transaction} from '#src/common/audit.service'
/** Built-in credential strategy. Resolves only a verified login alias, never profile mobile. */
export async function verifyPersonalPassword(db:Database|Transaction,username:string,password:string){
  const login=normalizeLogin(username),number=normalizePhone(login)
  const binding=number?await db.orm.public.LoginIdentity.where({provider:'phone',namespace:'e164',subject:number}).first():null
  const row=number?(binding?await db.orm.public.Person.where({id:binding.accountId}).first():null):login?await db.orm.public.Person.where({username:login}).first():null
  const valid=await verifyPassword(password,isInitialPassword(row?.passwordHash??null)?null:row?.passwordHash??null)
  return valid&&row?.status==='active'?row:null
}
