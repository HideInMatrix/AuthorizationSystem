import {createServer} from 'node:http'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import * as oidc from 'openid-client'

// Independent reference RP. No database access or platform credentials.
export async function createWorkbenchClient({issuer,origin,clientId,clientSecret,basePath=""}){
  issuer=new URL(issuer)
  const base=new URL(origin)
  if(issuer.protocol!=='https:'||issuer.pathname!=='/oidc'||issuer.search||issuer.hash||issuer.username||issuer.password||base.protocol!=='https:'||base.href!==base.origin+'/'||base.username||base.password||!/^[1-9][0-9]{0,18}$/.test(clientId??'')||!clientSecret)throw Error('Invalid reference client configuration')
  origin=base.origin
  // Preserve the public prefix end-to-end; do not strip it at the reverse proxy.
  if(typeof basePath!=='string'||(basePath!==''&&!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(basePath))||(origin===issuer.origin&&(!basePath||/^\/(?:api|oidc|assets|callback)(?:\/|$)/.test(basePath))))throw Error('Invalid reference client base path')
  const home=basePath+'/',route=path=>basePath+path
  const config=await oidc.discovery(issuer,clientId,clientSecret,oidc.ClientSecretBasic(clientSecret),{execute:[oidc.enableNonRepudiationChecks]})
  const callback=origin+route('/callback'),pending=new Map(),sessions=new Map()
  const random=()=>randomBytes(32).toString('base64url')
  const cookie=(name,value,age)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age
  const getCookie=(req,name)=>(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)
  const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  function send(res,status,body,location){
    res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':location?'no-referrer':'same-origin','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",...(location?{Location:location}:{})})
    res.end(body)
  }
  const redirect=(res,url)=>send(res,303,'',url)
  function page(res,session,message=''){
    send(res,200,'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>统一认证多渠道测试</title><style>body{font:16px system-ui;background:#f5f7fa;color:#182433;margin:0}main{max-width:560px;margin:12vh auto;padding:24px;background:white;border:1px solid #ddd;border-radius:12px}p,pre{overflow-wrap:anywhere;white-space:pre-wrap}button,a{font:inherit;padding:8px}label{display:block}</style><main><h1>统一认证多渠道测试</h1>'+ (message?'<p role="alert">'+esc(message)+'</p>':'')+(session?'<p>认证成功 · 已建立独立业务会话</p><p>统一人员 ID（sub）：<strong>'+esc(session.sub)+'</strong></p><p>授权中心 UserInfo：</p><pre>'+esc(JSON.stringify(session.info,null,2))+'</pre><p>Access Token 已在业务服务端保存，不在浏览器中展示。</p><form method="post" action="'+esc(route('/logout'))+'"><input type="hidden" name="csrf" value="'+session.csrf+'"><button>退出测试会话</button></form>':'<p>尚未登录。可从 PC 或企业微信工作台进入同一应用。</p><p><a href="'+esc(route('/auth/pc'))+'">普通 PC 登录（密码 / 扫码 / SSO）</a></p><a href="'+esc(route('/auth/wecom/start'))+'">发起工作台免登</a><p>首次打开工作台时，统一授权中心会引导完成绑定。电脑浏览器也可使用企业微信授权。</p><a href="'+esc(route('/auth/login'))+'">企业微信首次绑定</a><p><a href="'+esc(route('/auth/password/setup'))+'">已绑定第三方身份，首次设置密码</a></p>')+'</main></html>')
  }
  function cleanup(){const now=Date.now();for(const map of [pending,sessions])for(const [k,v] of map)if(v.expires<=now)map.delete(k)}
  return createServer(async(req,res)=>{
    try{
      cleanup()
      const u=new URL(req.url??'/',origin)
      if(u.origin!==origin||req.headers.host!==base.host)return send(res,400,'Invalid host')
      if(basePath&&req.method==='GET'&&u.pathname===basePath)return redirect(res,home)
      if(!u.pathname.startsWith(home))return send(res,404,'Not found')
      const path=u.pathname.slice(basePath.length)
      const sid=getCookie(req,'__Host-authsys_demo_session'),session=sessions.get(sid)
      if(req.method==='GET'&&['/auth/wecom/start','/auth/login','/auth/pc','/auth/password/setup'].includes(path)){
        const workbench=path==='/auth/wecom/start',binding=path==='/auth/login',setup=path==='/auth/password/setup'
        // Direct entry has no query parameters. Legacy hosted entry supplies both fixed hints.
        if(workbench&&u.searchParams.size!==0&&(u.searchParams.size!==2||u.searchParams.getAll('iss').length!==1||u.searchParams.getAll('client_id').length!==1||u.searchParams.get('iss')!==issuer.href||u.searchParams.get('client_id')!==clientId))return send(res,400,'Invalid issuer or client')
        if(pending.size>=1000)return send(res,429,'Too many pending logins')
        sessions.delete(sid)
        const verifier=oidc.randomPKCECodeVerifier(),state=oidc.randomState(),nonce=oidc.randomNonce(),key=random()
        pending.set(key,{verifier,state,nonce,expires:Date.now()+600000})
        res.setHeader('Set-Cookie',[cookie('__Host-authsys_demo_login',key,600),cookie('__Host-authsys_demo_session','',0)])
        return redirect(res,oidc.buildAuthorizationUrl(config,{redirect_uri:callback,response_type:'code',scope:'openid profile',state,nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',...(workbench?{prompt:'login',authsys_workbench:'1'}:binding?{prompt:'login',authsys_bind:'wecom'}:setup?{prompt:'login',authsys_setup_password:'1'}:{})}).href)
      }
      if(req.method==='GET'&&path==='/callback'){
        const key=getCookie(req,'__Host-authsys_demo_login'),p=pending.get(key)
        if(!p||u.searchParams.getAll('state').length!==1||!equal(u.searchParams.get('state'),p.state))return send(res,400,'无效的登录回调')
        pending.delete(key)
        res.setHeader('Set-Cookie',cookie('__Host-authsys_demo_login','',0))
        try{
          const tokens=await oidc.authorizationCodeGrant(config,u,{expectedState:p.state,expectedNonce:p.nonce,pkceCodeVerifier:p.verifier})
          const claims=tokens.claims()
          if(!claims?.sub)throw Error('Missing subject')
          const info=await oidc.fetchUserInfo(config,tokens.access_token,claims.sub)
          if(sessions.size>=1000)throw Error('Too many sessions')
          sessions.delete(sid)
          const id=random(),age=Math.min(600,Math.max(1,Math.floor(tokens.expires_in??600)))
          sessions.set(id,{sub:claims.sub,info,token:tokens.access_token,csrf:random(),expires:Date.now()+age*1000})
          res.setHeader('Set-Cookie',[cookie('__Host-authsys_demo_login','',0),cookie('__Host-authsys_demo_session',id,age)])
          return redirect(res,home)
        }catch(error){
          const code=error?.error??error?.cause?.error??error?.code
          const message=code==='invalid_client'?'应用密钥无效，请联系应用管理员。':code==='invalid_grant'?'授权码无效或已过期，请重新发起登录。':code==='access_denied'?'认证或应用准入被拒绝，请联系管理员。':'认证未完成。请重新发起登录；如仍失败，请联系管理员。'
          return page(res,null,message)
        }
      }
      if(req.method==='GET'&&path==='/')return page(res,session)
      if(req.method==='POST'&&path==='/logout'){
        if(!session||req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return send(res,403,'Forbidden')
        let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>2048)return send(res,400,'Invalid form')}
        if(!equal(new URLSearchParams(body).get('csrf'),session.csrf))return send(res,403,'Forbidden')
        sessions.delete(sid)
        res.setHeader('Set-Cookie',cookie('__Host-authsys_demo_session','',0))
        return redirect(res,home)
      }
      return send(res,404,'Not found')
    }catch{if(!res.headersSent)send(res,400,'Request failed');else res.end()}
  })
}
