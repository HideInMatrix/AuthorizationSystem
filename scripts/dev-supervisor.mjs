import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'

export async function checkPort(host,port,label){
  const probe=createServer()
  await new Promise((resolve,reject)=>{
    probe.once('error',error=>reject(new Error(error.code==='EADDRINUSE'
      ? label+' 端口 '+host+':'+port+' 已被占用，请先停止旧开发服务（lsof -nP -iTCP:'+port+' -sTCP:LISTEN）。'
      : label+' 无法绑定 '+host+':'+port+' ('+error.code+')')))
    probe.listen({host,port,exclusive:true},()=>probe.close(error=>error?reject(error):resolve()))
  })
}

// Each child owns a POSIX process group, including any watch-mode descendants.
// Never discover or kill unrelated processes by name or port.
export function supervisor(){
  const children=new Map()
  const groups=process.platform!=='win32'
  let stopping=false
  let finish
  const done=new Promise(resolve=>{finish=resolve})
  function signal(entry,sig){
    try{
      if(groups)process.kill(-entry.child.pid,sig)
      else if(entry.child.exitCode===null&&entry.child.signalCode===null)entry.child.kill(sig)
    }catch(error){if(error.code!=='ESRCH')console.error('[dev] 停止进程失败:',error.code)}
  }
  function alive(entry){
    if(!groups)return entry.child.exitCode===null&&entry.child.signalCode===null
    try{process.kill(-entry.child.pid,0);return true}catch(error){return error.code!=='ESRCH'}
  }
  async function stop(code=0){
    if(stopping)return
    stopping=true
    process.exitCode=code
    for(const entry of children.values())signal(entry,'SIGTERM')
    const deadline=Date.now()+10000
    while([...children.values()].some(alive)&&Date.now()<deadline)await delay(100)
    for(const entry of children.values())if(alive(entry))signal(entry,'SIGKILL')
    // Let child exit events and pending stdio settle before the supervisor exits.
    process.removeListener('SIGINT',interrupt)
    process.removeListener('SIGTERM',terminate)
    finish()
  }
  const interrupt=()=>void stop(0),terminate=()=>void stop(0)
  process.on('SIGINT',interrupt)
  process.on('SIGTERM',terminate)
  function start(label,args,options={}){
    if(stopping)throw new Error('开发服务正在停止')
    const child=spawn(process.execPath,args,{stdio:'inherit',...options,detached:groups})
    const entry={child,label}
    if(child.pid)children.set(child.pid,entry)
    child.once('error',error=>{console.error('[dev] '+label+' 启动失败:',error.message);void stop(1)})
    return child
  }
  function watch(label,args,options){
    const child=start(label,args,options)
    child.once('exit',(code,signal)=>{
      if(!stopping){console.error('[dev] '+label+' 已退出 ('+(signal??code)+')，停止其余开发服务。');void stop(code||1)}
    })
    return child
  }
  function run(label,args,options){
    return new Promise((resolve,reject)=>{
      const child=start(label,args,options)
      child.once('error',reject)
      child.once('exit',(code,signal)=>{
        if(code===0&&!stopping)resolve()
        else reject(new Error(label+' 未完成 ('+(signal??code)+')'))
      })
    })
  }
  return {run,watch,stop,done,get stopping(){return stopping}}
}
