import { Injectable, Catch, type ExceptionFilter,type ArgumentsHost,HttpException } from '@nestjs/common'
import { OidcRuntime,type BearerPrincipal } from '#src/oidc/runtime'
import {AccessService} from '#src/access/access.service'
import {AccessError} from '#src/common/errors'
import { PersonService } from '#src/person/person.service'
import { parseId } from '#src/common/id'
import { AuditService } from '#src/common/audit.service'
import {VOUtils} from '#src/utils/vo-utils'
import {resultError,resultHttpError,RESULT_ERRORS} from '#src/vo/result-errors'
import type { ServerResponse } from 'node:http'
export function bodyObject(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw new AccessError('INVALID_REQUEST')
  return value as Record<string,unknown>
}
export function only(value:unknown,keys:string[]){
  const body=bodyObject(value)
  if(Object.keys(body).some(k=>!keys.includes(k)))throw new AccessError('INVALID_REQUEST')
  return body
}
export function ids(value:unknown):bigint[]{
  if(!Array.isArray(value)||value.length>500)throw new AccessError('INVALID_REQUEST')
  return value.map(parseId)
}
export function pageNumber(input:unknown,fallback:number,max:number){
  if(input===undefined)return fallback
  if(typeof input!=='string'||!/^\d{1,9}$/.test(input))throw new AccessError('INVALID_REQUEST')
  const n=Number(input)
  if(n<1||n>max)throw new AccessError('INVALID_REQUEST')
  return n
}
export function relationFilter(query:Record<string,unknown>){
  const direction=query.direction
  if(direction!==undefined&&direction!=='in'&&direction!=='out')throw new AccessError('INVALID_REQUEST')
  return {direction:direction as 'in'|'out'|undefined,relationTypeId:query.relationTypeId===undefined?undefined:parseId(query.relationTypeId),organizationId:query.organizationId===undefined?undefined:parseId(query.organizationId),page:pageNumber(query.page,1,1000000),pageSize:pageNumber(query.pageSize,20,100)}
}
@Injectable()
export class HttpAuthorization{
  constructor(readonly runtime:OidcRuntime,readonly access:AccessService,readonly persons:PersonService,private readonly audit:AuditService){}
  async principal(header:unknown){return this.runtime.principal(header)}
  async admin(header:unknown,capability?:string,target?:{personId?:bigint;organizationId?:bigint}){
    const p=await this.principal(header)
    if(p.kind!=='administrator')throw new AccessError('FORBIDDEN')
    try{await this.access.requireAdministrator(p.accountId,capability,target)}catch(error){if(error instanceof AccessError&&error.code==='FORBIDDEN')await this.audit.denied(this.runtime.source(p),{action:capability??'administrator.manage',resourceType:target?.personId?'person':target?.organizationId?'organization':'administrator',resourceId:target?.personId??target?.organizationId});throw error}
    return {principal:p,source:this.runtime.source(p)}
  }
  async adminIdentity(header:unknown){
    const p=await this.principal(header)
    if(p.kind!=='administrator')throw new AccessError('FORBIDDEN')
    const admin=await this.access.administrator(p.accountId)
    if(!admin)throw new AccessError('FORBIDDEN')
    return {principal:p,admin,source:this.runtime.source(p)}
  }
  async application(header:unknown,operation:string){
    const p=await this.principal(header)
    if(p.kind==='administrator'||p.kind==='personal')throw new AccessError('FORBIDDEN')
    try{await this.access.requireOperation(p.appId,operation,p.kind==='user'?p.accountId:undefined)}catch(error){if(error instanceof AccessError&&error.code==='FORBIDDEN')await this.audit.denied(this.runtime.source(p),{action:operation,resourceType:'application',resourceId:p.appId});throw error}
    return {appId:p.appId,principal:p,source:this.runtime.source(p)}
  }
  async matchingFields(appId:bigint,input:unknown){
    await this.access.requireWriteFields(appId,input)
    const value=bodyObject(input)
    const submitted=new Set([...Object.keys(value).filter(k=>k!=='extraFields'),...Object.keys(value.extraFields===undefined?{}:bodyObject(value.extraFields))])
    const readable=await this.access.fieldCodes(appId,'read')
    const rules=await this.persons.listFields()
    // A write-only unique field must not become a presence/identity oracle.
    if(rules.some(f=>f.enabled&&f.uniqueEnabled&&submitted.has(f.code)&&!readable.has(f.code)))throw new AccessError('FORBIDDEN')
  }
}
@Catch()
export class SafeHttpErrors implements ExceptionFilter{
  catch(error:unknown,host:ArgumentsHost){
    const res=host.switchToHttp().getResponse<ServerResponse>()
    if(res.headersSent){res.end();return}
    let result:{code:number;msg:string}=resultError('INTERNAL_ERROR')
    if(error instanceof RangeError)result=resultError('INVALID_REQUEST')
    else if(error instanceof HttpException)result=resultHttpError(error.getStatus())
    else if(error instanceof Error){
      const candidate=(error as Error&{code?:string}).code??error.message
      if(Object.hasOwn(RESULT_ERRORS,candidate))result=resultError(candidate)
      else {
        // Nest/Express request parsing can fail before the controller executes.
        const status=(error as Error&{status?:number;statusCode?:number}).status??(error as Error&{statusCode?:number}).statusCode
        if(typeof status==='number'&&[400,413,415].includes(status))result=resultHttpError(status)
      }
    }
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
    res.end(JSON.stringify(VOUtils.error(result.code,result.msg)))
  }
}
