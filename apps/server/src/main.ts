import 'reflect-metadata'
import {createServer,type Server,type RequestListener,type IncomingMessage,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {createApp,getSetup} from '#src/app'
import {DatabaseService} from '#src/prisma/database.module'
import {Setup,needsSetup} from '#src/setup'
import {initializeSystem} from '#src/bootstrap'
import {emptyDatabase,prismaInstallation,checkInstallationRedis,withInstallationLock} from '#src/installation'
import {publicOrigins} from '#src/oidc/proxy'
import {VOUtils} from '#src/utils/vo-utils'

const port=Number(process.env.PORT??3100)
const host=process.env.HOST??'127.0.0.1'
const origins=publicOrigins()
const probe=new DatabaseService()
const abort=new AbortController()
let app:Awaited<ReturnType<typeof createApp>>|undefined
let server:Server|undefined
let stopping=false
let probeOpen=true
async function closeProbe(){
  if(probeOpen){probeOpen=false;await probe.onModuleDestroy()}
}
async function shutdown(){
  if(stopping)return
  stopping=true
  abort.abort()
  const drain=setTimeout(()=>server?.closeAllConnections(),2000)
  const deadline=setTimeout(()=>{console.error('Shutdown deadline exceeded');process.exit(1)},8000)
  try{
    const closed=server?.listening?new Promise<void>((resolve,reject)=>server!.close(error=>error?reject(error):resolve())):Promise.resolve()
    server?.closeIdleConnections()
    await closed
    await app?.close()
    await closeProbe()
    clearTimeout(drain);clearTimeout(deadline)
    process.exit(0)
  }catch{
    clearTimeout(drain);clearTimeout(deadline)
    console.error('Backend shutdown failed');process.exit(1)
  }
}
process.once('SIGTERM',()=>void shutdown())
process.once('SIGINT',()=>void shutdown())
const assertRunning=()=>{if(stopping)throw new Error('SHUTTING_DOWN')}
function announce(url:string|null){
  if(url)console.log('\n首次初始化链接（30分钟有效，仅限可信操作者）：\n'+url+'\n')
}
function json(res:ServerResponse,data:unknown){
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(JSON.stringify(data))
}
function landing(req:IncomingMessage,res:ServerResponse){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"})
  res.end(req.method==='HEAD'?undefined:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>系统初始化</title><style>body{font:16px system-ui,sans-serif;background:#f3f5f8;color:#203047}main{max-width:500px;margin:12vh auto;padding:32px;background:white;border:1px solid #ddd;border-radius:12px}p{line-height:1.7}</style><main><h1>系统尚未初始化</h1><p>数据库连接已建立，尚未创建数据表。请在容器日志中获取一次性初始化链接，打开后填写集团名称和超级管理员信息，即可完成数据库和系统初始化。</p><p>初始化链接仅供可信管理员使用，30 分钟有效。过期后请重启容器获取新链接。</p></main></html>')
}
async function start(){
  const blank=await emptyDatabase(probe)
  assertRunning()
  if(!blank){
    await closeProbe()
    // Existing databases must match the shipped contract. Upgrades stay explicit.
    await prismaInstallation('verify',abort.signal)
    assertRunning()
    app=await createApp()
    server=app.getHttpServer() as Server
    await app.listen(port,host)
    announce(await getSetup(app).issue())
    return
  }
  // Do not construct the Nest application until all required tables exist.
  let ready=false
  let active:RequestListener|undefined
  const setup=new Setup(probe,origins.origin,origins.adminOrigin,{
    description:'初始化数据库结构，并创建集团根组织与超级管理员。',
    required:async()=>!ready,
    initialize:async input=>{
      assertRunning()
      let candidate:Awaited<ReturnType<typeof createApp>>|undefined
      try{
        await checkInstallationRedis()
        // Serialize fresh migrations across processes and recheck emptiness.
        // A non-empty database can only proceed if its schema verifies.
        await withInstallationLock(probe,async()=>{
          assertRunning()
          if(await emptyDatabase(probe))await prismaInstallation('migrate',abort.signal)
          await prismaInstallation('verify',abort.signal)
        })
        assertRunning()
        if(!await needsSetup(probe))throw new Error('ALREADY_INITIALIZED_OR_NONEMPTY')
        candidate=await createApp()
        await candidate.init()
        assertRunning()
        await initializeSystem(candidate.get(DatabaseService),input)
        assertRunning()
        app=candidate
        active=candidate.getHttpAdapter().getInstance() as RequestListener
        ready=true
        await closeProbe().catch(()=>{})
        console.log('数据库与系统初始化完成')
      }catch(error){
        await candidate?.close().catch(()=>{})
        console.error('首次初始化未完成；请检查数据库迁移、Redis 和持久密钥配置',error instanceof Error&&/^DATABASE_(MIGRATE_FAILED|VERIFY_FAILED|INSTALL_BUSY)$/.test(error.message)?error.message:'')
        throw error
      }
    },
  })
  server=createServer((req,res)=>{
    if(active){active(req,res);return}
    const path=req.url??'/'
    if(path==='/api/setup-status'){json(res,req.method==='GET'?VOUtils.success({required:true}):VOUtils.error(405,'请求方法不受支持。'));return}
    if(path==='/api/health'&&req.method==='GET'){json(res,VOUtils.success({status:'setup_required',service:'authorization-system'}));return}
    if(path.startsWith('/setup/')){
      req.url=path.slice('/setup'.length)
      void setup.handle(req,res)
      return
    }
    if((path==='/'||path==='/setup')&&(req.method==='GET'||req.method==='HEAD')){landing(req,res);return}
    if(path.startsWith('/api/')){json(res,VOUtils.error(503,'请先完成系统初始化。'));return}
    res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'})
    res.end('请先完成系统初始化。')
  })
  const url=await setup.issue()
  assertRunning()
  server.listen(port,host)
  await once(server,'listening')
  announce(url)
}
try{await start()}catch(error){
  if((error as NodeJS.ErrnoException)?.code==='EADDRINUSE'){
    console.error('应用启动失败：端口 '+host+':'+port+' 已被占用，请先停止旧开发服务。')
  }else{
    console.error('应用启动失败：请确认 PostgreSQL 连接、数据库契约及运行配置。',error instanceof Error&&/^DATABASE_(MIGRATE|VERIFY)_FAILED$/.test(error.message)?error.message:'')
  }
  await closeProbe().catch(()=>{})
  await app?.close().catch(()=>{})
  process.exit(1)
}
