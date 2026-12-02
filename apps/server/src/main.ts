import type {Server} from 'node:http'
import {createApp,getSetup} from './app.js'

const app=await createApp()
await app.listen(Number(process.env.PORT??3100),'127.0.0.1')
const server=app.getHttpServer() as Server
let stopping=false
async function shutdown(){
  if(stopping)return
  stopping=true
  // Node --watch sends SIGTERM when compiled files change. An open keep-alive
  // or stalled proxy request must not block the next development process.
  const drain=setTimeout(()=>server.closeAllConnections(),2000)
  const deadline=setTimeout(()=>{console.error('Shutdown deadline exceeded');process.exit(1)},8000)
  try{
    server.closeIdleConnections()
    await app.close()
    clearTimeout(drain);clearTimeout(deadline)
    process.exit(0)
  }catch{
    clearTimeout(drain);clearTimeout(deadline)
    console.error('Backend shutdown failed');process.exit(1)
  }
}
process.once('SIGTERM',()=>void shutdown())
process.once('SIGINT',()=>void shutdown())

const setupUrl=await getSetup(app).issue()
if(setupUrl)console.log('\n首次初始化链接（30分钟有效，仅限可信操作者）：\n'+setupUrl+'\n')
