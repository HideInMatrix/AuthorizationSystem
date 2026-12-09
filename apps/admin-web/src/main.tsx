import {lazy,useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import type {User} from 'oidc-client-ts'
import {KeyRound,RefreshCw} from 'lucide-react'
import {AccessCard,ViewState} from './components/view-state'
import {Button} from './components/ui/button'
import {ConfirmationProvider} from './components/confirmation'
import {Notifications} from './components/notifications'
import {LazyView} from './components/lazy-view'
import {auth,clearLogin,renewLogin,renewIfNeeded} from './lib/auth'
import {useAuthStore} from './stores/auth.store'
import {api} from './lib/api'
import '@fontsource-variable/geist'
import '@fontsource-variable/noto-sans-sc'
import 'virtual:uno.css'
import './index.css'

const Authenticated=lazy(()=>import('./authenticated').then(m=>({default:m.Authenticated})))

const boot=async()=>{
  if(window.location.pathname==='/callback'){
    try{
      const user=await auth.signinRedirectCallback()
      sessionStorage.removeItem('authsys-login-recovery')
      sessionStorage.removeItem('authsys-workbench-entry')
      return user
    }catch(error){
      const reason=(error as {error?:string}|null)?.error
      if(sessionStorage.getItem('authsys-workbench-entry')){
        sessionStorage.removeItem('authsys-workbench-entry')
        await clearLogin('工作台认证未完成，请重新打开企业微信工作台。',true)
        return null
      }
      // One fresh interactive retry after a revoked/stale SSO callback.
      // Never retry explicit denial or an actual missing administrator role.
      if(!['access_denied','unauthorized_client'].includes(reason??'')&&!sessionStorage.getItem('authsys-login-recovery')){
        sessionStorage.setItem('authsys-login-recovery','1')
        await clearLogin('',true)
        return null
      }
      await clearLogin(reason==='access_denied'?'认证被拒绝，请重新登录。':'登录未完成，请重新登录。',true)
      return null
    }finally{window.history.replaceState(null,'','/')}
  }
  const entry=new URL(window.location.href)
  if(entry.pathname==='/'&&entry.searchParams.get('authsys_workbench')==='1'){
    entry.searchParams.delete('authsys_workbench')
    window.history.replaceState(null,'',entry.pathname+entry.search+entry.hash)
    await auth.removeUser()
    sessionStorage.setItem('authsys-workbench-entry','1')
    try{await auth.signinRedirect({prompt:'login',nonce:crypto.randomUUID(),extraQueryParams:{authsys_workbench:'1'}})}
    catch{sessionStorage.removeItem('authsys-workbench-entry');useAuthStore.setState({error:'工作台认证未完成，请重新打开企业微信工作台。',forceLogin:true})}
    return null
  }
  const user=await auth.getUser()
  if(user?.expired){
    useAuthStore.setState({user})
    try{return await renewLogin()}catch{return useAuthStore.getState().user}
  }
  return user
}
type SetupState='checking'|'required'|'ready'|'failed'
function Login({error,forceLogin}:{error:string;forceLogin:boolean}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(error)
  const [setup,setSetup]=useState<SetupState>('checking'),[attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    async function start(){
      setBusy(true);setMessage('')
      try{await auth.signinRedirect(forceLogin?{prompt:'login'}:undefined)}
      catch{if(active){setBusy(false);setMessage('暂时无法连接服务')}}
    }
    async function check(){
      setSetup('checking')
      // Only retry this read-only startup request, never retry mutations.
      for(let i=0;i<4&&active;i++){
        try{
          const r=await fetch('/api/setup-status',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)]),cache:'no-store'})
          if(!r.ok)throw Error('暂时无法连接服务')
          const result=await r.json()
          if(result.code!==0)throw Error(result.msg)
          if(typeof result.data?.required!=='boolean')throw Error('服务响应格式不正确。')
          if(!active)return
          setSetup(result.data.required?'required':'ready')
          if(!result.data.required&&!error)await start()
          return
        }catch{
          if(!active)return
          if(i===3){setSetup('failed');setMessage('暂时无法连接服务');return}
          await new Promise(resolve=>setTimeout(resolve,500*(i+1)))
        }
      }
    }
    void check()
    return()=>{active=false;controller.abort()}
  },[attempt,error,forceLogin])
  async function signIn(){
    sessionStorage.removeItem('authsys-login-recovery')
    setBusy(true);setMessage('')
    try{await auth.signinRedirect(forceLogin?{prompt:'login'}:undefined)}
    catch{setBusy(false);setMessage('暂时无法连接服务')}
  }
  return <AccessCard>
    {setup==='checking'||busy?<ViewState kind="loading" message={busy?'正在登录…':'正在连接…'} compact/>:
      setup==='failed'?<ViewState kind="connection" compact/>:
      setup==='required'?<ViewState kind="selection" message="系统尚未初始化，请访问后端启动时输出的一次性初始化链接。" compact/>:
      message?<ViewState kind="error" message={message} compact/>:null}
    {setup==='failed'?<Button className="login-button" onClick={()=>{setMessage('');setAttempt(v=>v+1)}}><RefreshCw size={16} aria-hidden="true"/>重新连接</Button>:
      setup==='ready'&&!busy?<Button className="login-button" onClick={()=>void signIn()}><KeyRound size={16} aria-hidden="true"/>重新登录</Button>:null}
  </AccessCard>
}
function App(){
  const user=useAuthStore(s=>s.user),ready=useAuthStore(s=>s.ready),error=useAuthStore(s=>s.error),forceLogin=useAuthStore(s=>s.forceLogin)
  useEffect(()=>{
    let active=true
    const onVisible=()=>{if(document.visibilityState==='visible')renewIfNeeded()}
    const expiring=auth.events.addAccessTokenExpiring(renewIfNeeded)
    const expired=auth.events.addAccessTokenExpired(renewIfNeeded)
    window.addEventListener('focus',renewIfNeeded)
    document.addEventListener('visibilitychange',onVisible)
    boot().then(u=>{if(active){useAuthStore.setState({user:u??null});renewIfNeeded()}}).catch(()=>{if(active)useAuthStore.setState({error:'登录未完成，请重新登录。'})}).finally(()=>{if(active)useAuthStore.setState({ready:true})})
    return()=>{active=false;expiring();expired();window.removeEventListener('focus',renewIfNeeded);document.removeEventListener('visibilitychange',onVisible)}
  },[])
  async function logout(){
    try{await api('/me/logout','POST')}catch{/* Local credentials must still be removed. */}
    await clearLogin('',true);location.hash=''
  }
  return <Notifications key={user?.profile.sub??'signed-out'}><ConfirmationProvider>{!ready?<div className="login"><ViewState kind="loading"/></div>:user?<LazyView label="管理工作区"><Authenticated user={user} onLogout={()=>void logout()}/></LazyView>:<Login error={error} forceLogin={forceLogin}/>}</ConfirmationProvider></Notifications>
}
if(window.parent!==window&&window.location.pathname==='/callback'){
  void auth.signinSilentCallback()
}else{
  createRoot(document.getElementById('root')!).render(<App/>)
}
