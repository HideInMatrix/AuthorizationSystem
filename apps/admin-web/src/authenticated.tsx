import {lazy,useEffect,useState} from 'react'
import type {User} from 'oidc-client-ts'
import {Grip,FolderTree,Users,Settings2,AppWindow,KeyRound,Shield,ScrollText,UserRound} from 'lucide-react'
import {Button} from './components/ui/button'
import {WorkspaceShell} from './components/workspace-shell'
import {WorkspaceHeader} from './components/workspace-header'
import {DataState,can,ViewState} from './components/layout'
import {useData} from './lib/api'
import type {PersonalProfile} from './lib/types'
import {LazyView} from './components/lazy-view'
import {AccessCard} from './components/view-state'
const OrganizationPage=lazy(()=>import('./pages/organization').then(m=>({default:m.OrganizationPage})))
const PersonPage=lazy(()=>import('./pages/persons').then(m=>({default:m.PersonPage})))
const ConfigPage=lazy(()=>import('./pages/config').then(m=>({default:m.ConfigPage})))
const AuthProvidersPage=lazy(()=>import('./pages/auth-providers').then(m=>({default:m.AuthProvidersPage})))
const ApplicationsPage=lazy(()=>import('./pages/applications').then(m=>({default:m.ApplicationsPage})))
const AdministratorsPage=lazy(()=>import('./pages/administrators').then(m=>({default:m.AdministratorsPage})))
const AuditPage=lazy(()=>import('./pages/audit').then(m=>({default:m.AuditPage})))
const MySessionsPage=lazy(()=>import('./pages/my-account').then(m=>({default:m.MySessionsPage})))
function Brand(){return <div className="brand"><div className="brand-mark"><Grip size={24}/></div><div className="brand-text"><strong>统一认证</strong><small>授权管理平台</small></div></div>}
const routes=[
  {id:'organizations',name:'组织管理',icon:FolderTree,cap:'organization.read',group:'身份管理'},
  {id:'persons',name:'人员管理',icon:Users,cap:'person.read',group:'身份管理'},
  {id:'config',name:'基础配置',icon:Settings2,super:true,group:'平台设置'},
  {id:'applications',name:'应用管理',icon:AppWindow,super:true,group:'访问控制'},
  {id:'auth-providers',name:'认证管理',icon:KeyRound,super:true,group:'访问控制'},
  {id:'administrators',name:'管理员',icon:Shield,super:true,group:'访问控制'},
  {id:'audit',name:'操作审计',icon:ScrollText,super:true,group:'安全运营'},
  {id:'me',name:'我的账号',icon:UserRound,group:'个人'},
]
function Workspace({user,me,onLogout}:{user:User;me:PersonalProfile;onLogout:()=>void}){
  const allowed=routes.filter(r=>r.super?me.kind==='super':!r.cap||can(me,r.cap))
  const [route,setRoute]=useState(()=>location.hash.slice(1)||allowed[0]?.id||'me'),[navigationVersion,setNavigationVersion]=useState(0)
  const active=allowed.find(r=>r.id===route)??allowed[0]??routes[routes.length-1]
  useEffect(()=>{const listener=()=>setRoute(location.hash.slice(1));window.addEventListener('hashchange',listener);return()=>window.removeEventListener('hashchange',listener)},[])
  function navigate(id:string){if(id===active.id)setNavigationVersion(v=>v+1);location.hash=id;setRoute(id)}
  const groups=['身份管理','访问控制','安全运营','个人']
  function groupNav(group:string){const rows=allowed.filter(r=>r.group===group);return rows.length>0&&<div className="nav-group" key={group}><div className="nav-label">{group}</div><nav className="nav" aria-label={group}>{rows.map(r=><Button variant="navigation" size="navigation" key={r.id} aria-current={active.id===r.id?'page':undefined} aria-label={r.name} title={r.name} onClick={()=>navigate(r.id)}><r.icon size={16}/><span className="nav-text">{r.name}</span></Button>)}</nav></div>}
  return <WorkspaceShell navigationKey={active.id+':'+navigationVersion} sidebar={<><Brand/>{groups.map(groupNav)}<div className="side-foot">{groupNav('平台设置')}<div className="side-version">AuthorizationSystem · v0.2.16</div></div></>} header={control=><WorkspaceHeader sidebarControl={control} active={active} routes={allowed} profile={me} name={me.name??(typeof user.profile.name==='string'?user.profile.name:'当前账号')} navigate={navigate} onLogout={onLogout}/>}><LazyView key={active.id+':'+navigationVersion} label={active.name}>{active.id==='organizations'?<OrganizationPage me={me}/>:active.id==='persons'?<PersonPage me={me}/>:active.id==='config'?<ConfigPage/>:active.id==='applications'?<ApplicationsPage me={me}/>:active.id==='auth-providers'?<AuthProvidersPage/>:active.id==='administrators'?<AdministratorsPage me={me}/>:active.id==='audit'?<AuditPage/>:<MySessionsPage profile={me}/>}</LazyView></WorkspaceShell>
}
export function Authenticated({user,onLogout}:{user:User;onLogout:()=>void}){
  const me=useData<PersonalProfile>('/me/profile')
  if(me.error)return <AccessCard><ViewState kind={me.errorCode===403?'forbidden':me.error==='暂时无法连接服务'?'connection':'error'} message={me.errorCode===403?undefined:me.error} compact/><Button className="login-button" onClick={me.reload}>重试</Button><Button variant="outline" className="login-button" onClick={onLogout}>退出</Button></AccessCard>
  return <DataState load={me}>{data=><Workspace user={user} me={data} onLogout={onLogout}/>}</DataState>
}
