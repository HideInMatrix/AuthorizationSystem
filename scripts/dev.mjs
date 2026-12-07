import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
import {checkPort,supervisor} from './dev-supervisor.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const backend=fileURLToPath(new URL('../apps/server/',import.meta.url))
const frontend=fileURLToPath(new URL('../apps/admin-web/',import.meta.url))
const serverOnly=process.argv.includes('--server-only')
const envFile=root+'.env'
if(existsSync(envFile))process.loadEnvFile(envFile)
const host=process.env.HOST??'127.0.0.1',port=Number(process.env.PORT??3100)
const admin=new URL(process.env.ADMIN_WEB_URL??'http://127.0.0.1:5173')
const webPort=Number(process.env.ADMIN_WEB_PORT??(admin.port||5173))
const webHost=admin.hostname==='localhost'?'127.0.0.1':admin.hostname
const tsc=['node_modules/typescript/bin/tsc','-p','tsconfig.json']
const dev=supervisor()
try{
  await checkPort(host,port,'后端')
  if(!serverOnly){
    if(admin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(admin.hostname)||Number(admin.port||80)!==webPort)
      throw new Error('本地 ADMIN_WEB_URL 必须是与 Vite 端口一致的 HTTP 回环地址。')
    await checkPort(webHost,webPort,'管理后台')
  }
  await dev.run('TypeScript 初始编译',tsc,{cwd:backend})
  dev.watch('TypeScript 监听',[...tsc,'--watch','--preserveWatchOutput'],{cwd:backend})
  dev.watch('后端',['--watch','dist/main.js'],{cwd:backend})
  if(!serverOnly){
    dev.watch('管理后台',['node_modules/vite/bin/vite.js','--host',webHost],{cwd:frontend,env:{...process.env,ADMIN_WEB_PORT:String(webPort)}})
    console.log('[dev] 管理后台：'+admin.origin+'/')
  }
  await dev.done
}catch(error){
  if(!dev.stopping){console.error('[dev] '+error.message);await dev.stop(1)}
  await dev.done
}
