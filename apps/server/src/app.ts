import 'reflect-metadata'
import { Controller, Get, Injectable, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import type {NestExpressApplication} from '@nestjs/platform-express'
import { FoundationModule } from '#src/common/foundation.module'
import { OrganizationModule } from '#src/organization/organization.module'
import { PersonModule } from '#src/person/person.module'
import { AffiliationModule } from '#src/affiliation/affiliation.module'
import { AccountModule } from '#src/account/account.module'
import { AccessModule } from '#src/access/access.module'
import { OidcModule } from '#src/oidc/oidc.module'
import { OidcRuntime } from '#src/oidc/runtime'
import { HttpModule } from '#src/http/http.module'
import { Setup,needsSetup } from '#src/setup'
import { DatabaseService } from '#src/prisma/database.module'
import { docsHandler } from '#src/http/openapi'
import { ResultInterceptor } from '#src/vo/result.interceptor'
import { VOUtils } from '#src/utils/vo-utils'
import { resultError } from '#src/vo/result-errors'
import { SafeHttpErrors } from '#src/http/http-authorization'

@Injectable()
class HealthService {
  check() { return { status: 'ok', service: 'authorization-system' } }
}
@Controller('health')
class HealthController {
  constructor(private readonly health: HealthService) {}
  @Get() check() { return this.health.check() }
}
@Module({ imports: [FoundationModule,OrganizationModule,PersonModule,AffiliationModule,AccountModule,AccessModule,OidcModule,HttpModule],controllers:[HealthController],providers:[HealthService] })
export class AppModule {}
const setups=new WeakMap<object,Setup>()
export function getSetup(app:object){const setup=setups.get(app);if(!setup)throw new Error("Setup unavailable");return setup}
export async function createApp(){
  const app=await NestFactory.create<NestExpressApplication>(AppModule,{abortOnError:false})
  const oidc=app.get(OidcRuntime)
  const db=app.get(DatabaseService)
  const setup=new Setup(db,new URL(oidc.issuer).origin,oidc.adminOrigin)
  app.use('/setup',(req:IncomingMessage,res:ServerResponse)=>{void setup.handle(req,res)})
  app.use('/api/setup-status',(req:IncomingMessage,res:ServerResponse)=>{
    if(req.method!=='GET'){const e=resultError('METHOD_NOT_ALLOWED');res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(VOUtils.error(e.code,e.msg)));return}
    void needsSetup(db).then(required=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(VOUtils.success({required})))}).catch(()=>{const e=resultError('SERVICE_UNAVAILABLE');res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(VOUtils.error(e.code,e.msg)))})
  })
  app.use('/api',(_req:IncomingMessage,res:ServerResponse,next:()=>void)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next()})
  if(process.env.API_DOCS_ENABLED!=='false')app.use('/api/docs',docsHandler)
  app.use('/oidc',(req:IncomingMessage,res:ServerResponse)=>{void oidc.handle(req,res)})
  // Optional bundled production console. Development still uses Vite.
  if(process.env.ADMIN_WEB_ROOT){
    const root=resolve(process.env.ADMIN_WEB_ROOT)
    const index=readFileSync(resolve(root,'index.html'))
    app.use((req:IncomingMessage,res:ServerResponse,next:()=>void)=>{
      const path=(req.url??'').split('?')[0]
      if((req.method==='GET'||req.method==='HEAD')&&(path==='/'||path==='/callback'||path==='/index.html')){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':path==='/callback'?'SAMEORIGIN':'DENY'})
        res.end(req.method==='HEAD'?undefined:index);return
      }
      next()
    })
    app.useStaticAssets(resolve(root,'assets'),{prefix:'/assets/',index:false,fallthrough:true,maxAge:'1y',immutable:true})
  }
  app.enableCors({origin:oidc.adminOrigin,methods:['GET','POST','PATCH','PUT','DELETE'],allowedHeaders:['Authorization','Content-Type']})
  app.useGlobalFilters(new SafeHttpErrors())
  app.useGlobalInterceptors(new ResultInterceptor())
  app.setGlobalPrefix('api')
  setups.set(app,setup)
  return app
}
