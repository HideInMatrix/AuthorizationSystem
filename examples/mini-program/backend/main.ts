import 'reflect-metadata'
import {NestFactory} from '@nestjs/core'
import {MiniDemoModule} from './module.js'
async function main(){
 const app=await NestFactory.create(MiniDemoModule.register({baseUrl:process.env.AUTH_URL!,clientId:process.env.AUTH_CLIENT_ID!,clientSecret:process.env.AUTH_CLIENT_SECRET!}),{logger:['error','warn']})
 app.use((_req:unknown,res:{setHeader:(k:string,v:string)=>void},next:()=>void)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next()})
 app.enableShutdownHooks()
 await app.listen(Number(process.env.PORT??5190),process.env.HOST??'127.0.0.1')
}
void main().catch(()=>{console.error('小程序业务后台启动失败，请检查服务端配置。');process.exitCode=1})
