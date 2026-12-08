import {readProfileField} from '#src/person/person-vault'
import {normalizeLogin,normalizePhone,normalizeMobileLogin} from '#src/account/email'
import {isInitialPassword,verifyPassword} from '#src/account/password'
import type {Database} from '#src/prisma/database'
import type {Transaction} from '#src/common/audit.service'
/** Resolve an explicit password login index or verified alias, never search raw profile data. */
export async function verifyPersonalPassword(db:Database|Transaction,username:string,password:string){
  const login=normalizeLogin(username),number=normalizePhone(login)
  const binding=number?await db.orm.public.LoginIdentity.where({provider:'phone',namespace:'e164',subject:number}).first():null
  const indexed=login?await db.orm.public.Person.where({username:login}).first():null
  const row=binding&&indexed&&binding.accountId!==indexed.id?null:indexed??(binding?await db.orm.public.Person.where({id:binding.accountId}).first():null)
  const valid=await verifyPassword(password,isInitialPassword(row?.passwordHash??null)?null:row?.passwordHash??null)
  return valid&&row?.status==='active'&&(!number||normalizeMobileLogin(readProfileField(row,'mobile'))===number)?row:null
}
