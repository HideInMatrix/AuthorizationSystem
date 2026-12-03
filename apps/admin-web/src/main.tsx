import {useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import type {User} from 'oidc-client-ts'
import { ShieldCheck, FolderTree, Users, Settings2, AppWindow, KeyRound, Shield, ScrollText, UserRound, LogOut, ChevronRight, LoaderCircle } from 'lucide-react'
import {Button} from './components/ui/button'
import {Notifications,DataState,can} from './components/layout'
import {auth,clearLogin,renewLogin,renewIfNeeded} from './lib/auth'
import {useAuthStore} from './stores/auth.store'
import {api,useData} from './lib/api'
import type {PersonalProfile} from './lib/types'
import {OrganizationPage} from './pages/organization'
import {PersonPage} from './pages/persons'
import {ConfigPage} from './pages/config'
import {AuthProvidersPage} from './pages/auth-providers'
import {ApplicationsPage} from './pages/applications'
import {AdministratorsPage,AuditPage,MySessionsPage} from './pages/security'
import './index.css'
import 'virtual:uno.css'

const boot=async()=>{
  if(window.location.pathname==='/callback'){
    try{
      const user=await auth.signinRedirectCallback()
      sessionStorage.removeItem('authsys-login-recovery')
      return user
    }catch(error){
      const reason=(error as {error?:string}|null)?.error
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
  const user=await auth.getUser()
  if(user?.expired){
    useAuthStore.setState({user})
    try{return await renewLogin()}catch{return useAuthStore.getState().user}
  }
  return user
}
function Brand(){return <div className="brand"><div className="brand-mark"><ShieldCheck size={23}/></div><div className="brand-text"><strong>统一授权中心</strong><small>AuthorizationSystem</small></div></div>}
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
      catch{if(active){setBusy(false);setMessage('无法连接认证服务，请重试。')}}
    }
    async function check(){
      setSetup('checking')
      // Only retry this read-only startup request, never retry mutations.
      for(let i=0;i<4&&active;i++){
        try{
          const r=await fetch('/api/setup-status',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)]),cache:'no-store'})
          if(!r.ok)throw Error('暂时无法连接用户中心，请重试。')
          const result=await r.json()
          if(result.code!==0)throw Error(result.msg)
          if(typeof result.data?.required!=='boolean')throw Error('服务响应格式不正确。')
          if(!active)return
          setSetup(result.data.required?'required':'ready')
          if(!result.data.required&&!error)await start()
          return
        }catch(e){
          if(!active)return
          if(i===3){setSetup('failed');setMessage(e instanceof Error&&e.message?e.message:'无法检查系统状态，请重试。');return}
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
    catch{setBusy(false);setMessage('无法连接认证服务，请重试。')}
  }
  return <div className="login"><div className="login-card"><div className="brand-mark" style={{width:48,height:48}}><ShieldCheck size={29}/></div><h1>统一认证与授权中心</h1><p>使用统一账号登录，管理个人账号；管理员可按权限访问管理功能。</p>{message&&<p role="alert" className="text-red-700! mt-3">{message}</p>}{setup==='failed'?<Button className="login-button" onClick={()=>{setMessage('');setAttempt(v=>v+1)}}>重新连接</Button>:setup==='ready'&&!busy?<Button className="login-button" onClick={()=>void signIn()}><KeyRound size={17}/>重新登录</Button>:null}{(setup==='checking'||busy)&&<p className="note flex items-center gap-2" role="status"><LoaderCircle className="animate-spin" size={17}/>{busy?'正在进入认证服务…':'正在检查系统状态…'}</p>}{setup==='required'&&<p className="note">系统尚未初始化，请访问后端启动时输出的一次性初始化链接。</p>}</div></div>
}
const routes=[
  {id:'organizations',name:'组织管理',icon:FolderTree,cap:'organization.read',group:'人员与组织'},
  {id:'persons',name:'人员管理',icon:Users,cap:'person.read',group:'人员与组织'},
  {id:'config',name:'基础配置',icon:Settings2,super:true,group:'人员与组织'},
  {id:'applications',name:'应用管理',icon:AppWindow,super:true,group:'应用与安全'},
  {id:'auth-providers',name:'认证管理',icon:KeyRound,super:true,group:'应用与安全'},
  {id:'administrators',name:'管理员',icon:Shield,super:true,group:'应用与安全'},
  {id:'audit',name:'操作审计',icon:ScrollText,super:true,group:'应用与安全'},
  {id:'me',name:'我的账号',icon:UserRound,group:'个人'},
]
function Workspace({user,me,onLogout}:{user:User;me:PersonalProfile;onLogout:()=>void}){
  const allowed=routes.filter(r=>r.super?me.kind==='super':!r.cap||can(me,r.cap))
  const [route,setRoute]=useState(()=>location.hash.slice(1)||allowed[0]?.id||'me')
  const active=allowed.find(r=>r.id===route)??allowed[0]??routes[routes.length-1]
  useEffect(()=>{const listener=()=>setRoute(location.hash.slice(1));window.addEventListener('hashchange',listener);return()=>window.removeEventListener('hashchange',listener)},[])
  function navigate(id:string){location.hash=id;setRoute(id)}
  return <div className="app-shell"><aside className="sidebar"><Brand/>{['人员与组织','应用与安全','个人'].map(group=>{const rows=allowed.filter(r=>r.group===group);return rows.length>0&&<div key={group}><div className="nav-label">{group}</div><nav className="nav" aria-label={group}>{rows.map(r=><button key={r.id} aria-current={active.id===r.id?'page':undefined} aria-label={r.name} title={r.name} onClick={()=>navigate(r.id)}><r.icon size={18}/><span className="nav-text">{r.name}</span></button>)}</nav></div>})}<div className="side-foot">统一认证中心 · v0.2</div></aside><div className="workspace"><header className="topbar"><div className="crumb">{me.kind==='personal'?'个人中心':'管理后台'} <ChevronRight size={14}/><span className="text-slate-700">{active.name}</span></div><div className="top-actions"><div className="who"><strong>{typeof user.profile.name==='string'?user.profile.name:'当前账号'}</strong> · {me.kind==='super'?'超级管理员':me.kind==='normal'?'普通管理员':'普通用户'}</div><Button className="secondary" onClick={onLogout}><LogOut size={15}/>退出</Button></div></header><main className="main-content" key={active.id}>{active.id==='organizations'?<OrganizationPage me={me}/>:active.id==='persons'?<PersonPage me={me}/>:active.id==='config'?<ConfigPage/>:active.id==='applications'?<ApplicationsPage me={me}/>:active.id==='auth-providers'?<AuthProvidersPage/>:active.id==='administrators'?<AdministratorsPage me={me}/>:active.id==='audit'?<AuditPage/>:<MySessionsPage profile={me}/>}</main></div></div>
}
function Authenticated({user,onLogout}:{user:User;onLogout:()=>void}){
  const me=useData<PersonalProfile>('/me/profile')
  if(me.error)return <div className="login"><div className="login-card"><h1>无法进入账号中心</h1><p>{me.error}</p><Button className="login-button" onClick={me.reload}>重试</Button><Button className="login-button secondary" onClick={onLogout}>退出</Button></div></div>
  return <DataState load={me}>{data=><Workspace user={user} me={data} onLogout={onLogout}/>}</DataState>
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
  return <Notifications>{!ready?<div className="login"><LoaderCircle className="animate-spin" size={28}/></div>:user?<Authenticated user={user} onLogout={()=>void logout()}/>:<Login error={error} forceLogin={forceLogin}/>}</Notifications>
}
if(window.parent!==window&&window.location.pathname==='/callback'){
  void auth.signinSilentCallback()
}else{
  createRoot(document.getElementById('root')!).render(<App/>)
}
