import 'reflect-metadata'
import {Body,Controller,Get,Headers,HttpCode,HttpException,Injectable,Module,Post,type DynamicModule} from '@nestjs/common'
import {AuthClient,AuthError,type AuthClientOptions,type MiniLoginInput,type UserSession} from '@authsys/sdk'
import {AuthModule} from '@authsys/sdk/nestjs'
import {randomBytes} from 'node:crypto'

function invalid():never{throw new HttpException({code:'validation',message:'请求参数无效'},400)}
function expired():never{throw new HttpException({code:'session_expired',message:'业务会话已失效'},401)}
function inputOf(raw:unknown):Record<string,unknown>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid()
 const value=raw as Record<string,unknown>
 if(Object.keys(value).some(key=>!['code','phoneCode','registration','newPassword','bindUsername','bindPassword'].includes(key)))return invalid()
 return value
}
function text(value:unknown,max=512):string{
 if(typeof value!=='string'||!value||value.length>max)return invalid()
 return value
}
function translate(error:unknown):never{
 if(error instanceof HttpException)throw error
 if(error instanceof AuthError){
  const code=error.reason==='invalid_token'?'session_expired':error.reason??(error.code===401?'session_expired':error.code===403?'access_denied':error.kind==='validation'?'validation':'request_failed')
  throw new HttpException({code,message:'认证未完成，请重新发起或检查配置'},code==='session_expired'?401:code==='access_denied'?403:400)
 }
 throw new HttpException({code:'request_failed',message:'认证请求未完成'},502)
}
@Injectable()
export class MiniSessionService{
 private readonly sessions=new Map<string,UserSession>()
 constructor(private readonly auth:AuthClient){}
 private clean(){for(const [key,value] of this.sessions)if(value.expiresAt<=Date.now())this.sessions.delete(key)}
 private key(header:string|undefined){const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(header??'');return match?.[1]}
 private current(header:string|undefined){this.clean();const key=this.key(header),user=key&&this.sessions.get(key);if(!key||!user)return expired();return {key,user}}
 async login(raw:unknown,header?:string){
  this.clean()
  const body=inputOf(raw),code=text(body.code)
  const phoneCode=body.phoneCode===undefined?undefined:text(body.phoneCode)
  let previous:ReturnType<MiniSessionService['current']>|undefined
  let input:MiniLoginInput
  if(header!==undefined){
   previous=this.current(header)
   if(!phoneCode||body.registration!==undefined||body.newPassword!==undefined||body.bindUsername!==undefined||body.bindPassword!==undefined)return invalid()
   input={code,phoneCode,expectedSub:previous.user.sub}
  }else if(body.registration!==undefined){
   if(!body.registration||typeof body.registration!=='object'||Array.isArray(body.registration)||body.bindUsername!==undefined||body.bindPassword!==undefined)return invalid()
   const registration=body.registration as Record<string,unknown>
   if(Object.keys(registration).some(k=>!['name','email','mobile','idCard','extraFields','expectedFields'].includes(k)))return invalid()
   input={code,phoneCode,registration:registration as Extract<MiniLoginInput,{registration:object}>['registration'],newPassword:text(body.newPassword)}
  }else if(body.bindUsername!==undefined||body.bindPassword!==undefined){
   if(body.newPassword!==undefined)return invalid()
   input={code,phoneCode,bindUsername:text(body.bindUsername,254),bindPassword:text(body.bindPassword)}
  }else{
   if(body.newPassword!==undefined||phoneCode!==undefined)return invalid()
   input={code}
  }
  if(this.sessions.size>=1000)throw new HttpException({code:'busy',message:'业务会话容量已满'},429)
  const user=await this.auth.user.mini(input)
  if(previous&&(previous.user.sub!==user.sub||this.sessions.get(previous.key)!==previous.user)){
   await this.auth.user.revoke(user).catch(()=>{})
   return expired()
  }
  const key=randomBytes(32).toString('base64url')
  this.sessions.set(key,user)
  if(previous){this.sessions.delete(previous.key);await this.auth.user.revoke(previous.user).catch(()=>{})}
  return {sessionToken:key,expiresAt:user.expiresAt,profile:user.profile}
 }
 async profile(header?:string){const {user}=this.current(header);return this.auth.user.profile(user)}
 async logout(header?:string){const {key,user}=this.current(header);this.sessions.delete(key);await this.auth.user.revoke(user);return {ok:true}}
}
@Controller('auth')
class MiniController{
 constructor(private readonly sessions:MiniSessionService){}
 @Post('login') @HttpCode(200)
 async login(@Body() body:unknown,@Headers('authorization') header?:string){try{return await this.sessions.login(body,header)}catch(error){translate(error)}}
 @Get('profile')
 async profile(@Headers('authorization') header?:string){try{return await this.sessions.profile(header)}catch(error){translate(error)}}
 @Post('logout') @HttpCode(200)
 async logout(@Headers('authorization') header?:string){try{return await this.sessions.logout(header)}catch(error){translate(error)}}
}
@Module({})
export class MiniDemoModule{
 static register(options:AuthClientOptions):DynamicModule{return {module:MiniDemoModule,imports:[AuthModule.register(options)],controllers:[MiniController],providers:[MiniSessionService]}}
}
