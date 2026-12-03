import {randomBytes,timingSafeEqual} from 'node:crypto'
import type {IncomingMessage,ServerResponse} from 'node:http'
import type {DatabaseService} from './prisma/database.module.js'
import {normalizeEmail} from './account/email.js'
import {initializeSystem} from './bootstrap.js'

export async function needsSetup(db:DatabaseService){
  const p=db.client.orm.public
  return !(await p.Organization.select('id').first()||await p.Person.select('id').first()||await p.Account.select('personId').first()||await p.Administrator.select('accountId').first()||await p.PersonField.select('id').first()||await p.Application.select('id').first())
}
type SetupInput={rootName:string;username:string;password:string}
type SetupHooks={required:()=>Promise<boolean>;initialize:(input:SetupInput)=>Promise<unknown>;description:string}
export class Setup {
  private token:string|null=null
  private expires=0
  private busy=false
  constructor(private readonly db:DatabaseService,private readonly origin:string,private readonly adminOrigin:string,private readonly hooks?:SetupHooks){}
  private required(){return this.hooks?this.hooks.required():needsSetup(this.db)}
  async issue(){
    if(!await this.required())return null
    this.token=randomBytes(32).toString('hex')
    this.expires=Date.now()+30*60*1000
    return this.origin+'/setup/'+this.token
  }
  private valid(token:string){
    return this.token!==null&&Date.now()<this.expires&&/^[a-f0-9]{64}$/.test(token)&&timingSafeEqual(Buffer.from(token),Buffer.from(this.token))
  }
  async handle(req:IncomingMessage,res:ServerResponse){
    const send=(status:number,html:string)=>{
      res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+this.adminOrigin+"; frame-ancestors 'none'; base-uri 'none'"})
      res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>系统初始化</title><style>body{margin:0;background:#f3f5f8;color:#203047;font:15px system-ui,sans-serif}main{max-width:420px;margin:8vh auto;padding:32px;background:white;border:1px solid #e1e6ed;border-radius:14px}h1{font-size:25px}p{line-height:1.7;color:#627083}label{display:block;margin:17px 0}input{box-sizing:border-box;width:100%;padding:11px;margin-top:7px;border:1px solid #bdc8d6;border-radius:7px;font:inherit}button{width:100%;padding:12px;background:#203b65;color:white;border:0;border-radius:7px;font:inherit}a{color:#203b65}</style><main>'+html+'</main></html>')
    }
    const form=(message='')=>send(200,'<h1>首次初始化</h1><p>'+ (this.hooks?.description??'创建集团根组织与超级管理员。') +'此链接仅能使用一次。</p>'+(message?'<p role="alert">'+message+'</p>':'')+'<form method="post"><label>集团名称<input name="rootName" required maxlength="200"></label><label>管理员邮箱（登录账号）<input name="username" type="email" required maxlength="254" autocomplete="username"></label><label>管理员密码<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><label>确认密码<input name="confirm" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><button type="submit">初始化系统</button></form>')
    try{
      const token=(req.url??'').match(/^\/([a-f0-9]{64})$/)?.[1]??''
      if(!this.valid(token)||!await this.required()){send(404,'<h1>初始化链接无效</h1><p>链接已失效或系统已经初始化。</p>');return}
      if(req.method==='GET'){form();return}
      if(req.method!=='POST'||req.headers.origin!==this.origin||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')){send(403,'<h1>请求被拒绝</h1>');return}
      if(this.busy){send(409,'<h1>正在初始化</h1>');return}
      this.busy=true
      try{
        let body=''
        for await(const chunk of req){body+=chunk.toString();if(Buffer.byteLength(body)>8192){send(413,'<h1>请求过大</h1>');return}}
        const data=new URLSearchParams(body)
        if(['rootName','username','password','confirm'].some(k=>data.getAll(k).length!==1)){form('请完整填写表单。');return}
        const rootName=data.get('rootName')!,username=data.get('username')!,password=data.get('password')!
        if(password!==data.get('confirm')||password.length<12||Buffer.byteLength(password)>512||!rootName.trim()||rootName.length>200||!normalizeEmail(username)){form('请检查集团名称、邮箱及密码，两次密码必须一致。');return}
        if(!this.valid(token)){send(404,'<h1>链接已失效</h1>');return}
        const input={rootName,username,password}
        if(this.hooks)await this.hooks.initialize(input)
        else await initializeSystem(this.db,input)
        this.token=null
        res.writeHead(303,{Location:this.adminOrigin+'/', 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end()
      }finally{this.busy=false}
    }catch{send(409,'<h1>初始化未完成</h1><p>请检查系统状态，必要时重启服务重新获取链接。</p>')}
  }
}
