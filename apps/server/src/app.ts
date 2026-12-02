import 'reflect-metadata'
import { Controller, Get, Injectable, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import type {NestExpressApplication} from '@nestjs/platform-express'
import { FoundationModule } from './common/foundation.module.js'
import { OrganizationModule } from './organization/organization.module.js'
import { PersonModule } from './person/person.module.js'
import { AffiliationModule } from './affiliation/affiliation.module.js'
import { AccountModule } from './account/account.module.js'
import { AccessModule } from './access/access.module.js'
import { OidcModule } from './oidc/oidc.module.js'
import { OidcRuntime } from './oidc/runtime.js'
import { HttpModule } from './http/http.module.js'
import { Setup,needsSetup } from './setup.js'
import { DatabaseService } from './prisma/database.module.js'
import { docsHandler } from './http/openapi.js'
import { ResultInterceptor } from './vo/result.interceptor.js'
import { VOUtils } from './utils/vo-utils.js'
import { resultError } from './vo/result-errors.js'
import { SafeHttpErrors } from './http/http-authorization.js'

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
