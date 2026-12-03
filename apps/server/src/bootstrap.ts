import { DatabaseService } from './prisma/database.module.js'
import { SnowflakeService } from './common/snowflake.service.js'
import { AuditService } from './common/audit.service.js'
import { OperationSource } from './common/operation-source.js'
import {normalizeEmail} from './account/email.js'
import { hashPassword } from './account/password.js'
import {PersonVault} from './person/person-vault.js'
import { BASE_FIELDS,BASE_FIELD_NAMES,UniqueKeys } from './person/person-fields.js'

/** First installation only. All business records are created in one transaction. */
export async function initializeSystem(db:DatabaseService,input:{rootName:string;username:string;password:string}) {
  const rootName=input.rootName.trim(), username=normalizeEmail(input.username)
  if(!rootName||rootName.length>200||rootName.includes('\u0000'))throw new Error('INVALID_ROOT_NAME')
  if(!username)throw new Error('INVALID_USERNAME')
  const passwordHash=await hashPassword(input.password)
  const ids=new SnowflakeService(db), audit=new AuditService(db,ids),source=OperationSource.system()
  const [rootId,personId,...fieldIds]=await Promise.all(Array.from({length:2+BASE_FIELDS.length},()=>ids.next()))
  const accountId=personId
  return audit.mutate(source,{action:'system.initialize',resourceType:'account',resourceId:accountId},async tx=>{
    for(const key of [1,3,2])await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,${key}::int)`.returnsRow({locked:'pg/int4@1'}).build())
    if(await tx.orm.public.Organization.select('id').first()||await tx.orm.public.Person.select('id').first()||await tx.orm.public.Account.select('personId').first()||await tx.orm.public.Administrator.select('accountId').first()||await tx.orm.public.PersonField.select('id').first()||await tx.orm.public.Application.select('id').first())throw new Error('ALREADY_INITIALIZED_OR_NONEMPTY')
    const now=new Date(),names=BASE_FIELD_NAMES
    await tx.orm.public.Organization.create({id:rootId,parentId:null,name:rootName,createdAt:now,updatedAt:now})
    for(const [i,code] of BASE_FIELDS.entries())await tx.orm.public.PersonField.create({id:fieldIds[i],code,name:names[i],type:'text',required:false,uniqueEnabled:code==='email',enabled:true,options:null,sort:i,createdAt:now,updatedAt:now})
    await tx.orm.public.Person.create({id:personId,...new PersonVault().seal(personId,{name:'系统管理员',mobile:null,idCard:null,extraFields:{email:username}}),status:'active',...source.createdFields(now)})
    const emailRule={id:fieldIds[BASE_FIELDS.indexOf('email')],code:'email',name:'邮箱',type:'text',required:false,uniqueEnabled:true,enabled:true,options:null,sort:3}
    await tx.orm.public.PersonUniqueValue.create({fieldId:emailRule.id,personId,valueKey:new UniqueKeys(process.env.PERSON_UNIQUE_KEY).value(emailRule,username)})
    await tx.orm.public.Account.create({personId,username,passwordHash,registrationMethod:'system',status:'active',...source.createdFields(now)})
    await tx.orm.public.PersonOrganization.create({personId,organizationId:rootId,createdAt:now})
    await tx.orm.public.Administrator.create({accountId,kind:'super',enabled:true,capabilities:[],createdAt:now,updatedAt:now})
    return {rootId:String(rootId),personId:String(personId),username}
  })
}
