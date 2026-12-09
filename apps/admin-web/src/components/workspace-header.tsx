import {useEffect,useState,type ReactNode} from 'react'
import {Bell,Search,HelpCircle,LogOut,ChevronRight,UserRound,type LucideIcon} from 'lucide-react'
import {Button} from './ui/button'
import {Avatar} from './ui/avatar'
import {Dialog,DialogContent,DialogTitle,DialogDescription,DialogClose} from './ui/dialog'
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from './ui/dropdown-menu'
import {Input,useLatestNotice,ViewState} from './layout'
import type {PersonalProfile} from '../lib/types'

type Route={id:string;name:string;group:string;icon:LucideIcon}
export function WorkspaceHeader({sidebarControl,active,routes,profile,name,navigate,onLogout}:{sidebarControl:ReactNode;active:Route;routes:Route[];profile:PersonalProfile;name:string;navigate:(id:string)=>void;onLogout:()=>void}){
  const [searchOpen,setSearchOpen]=useState(false),[query,setQuery]=useState(''),[help,setHelp]=useState(false)
  const [health,setHealth]=useState<'checking'|'online'|'offline'>('checking')
  const notice=useLatestNotice()
  useEffect(()=>{
    let alive=true
    const controller=new AbortController()
    async function check(){
      try{
        const response=await fetch('/api/setup-status',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])})
        const result=await response.json()
        if(alive)setHealth(response.ok&&result.code===0&&result.data?.required===false?'online':'offline')
      }catch{if(alive)setHealth('offline')}
    }
    void check()
    const timer=setInterval(()=>void check(),60000)
    return()=>{alive=false;controller.abort();clearInterval(timer)}
  },[])
  useEffect(()=>{
    function key(e:KeyboardEvent){if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setSearchOpen(true);setQuery('')}}
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[])
  const results=routes.filter(r=>(r.name+' '+r.group+' '+r.id).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const role=profile.kind==='super'?'超级管理员':profile.kind==='normal'?'普通管理员':'普通用户'
  return <header className="topbar">
    <div className="crumb">{sidebarControl}<span className="crumb-group">{active.group}</span><ChevronRight size={14} aria-hidden="true"/><span className="crumb-current">{active.id==='applications'?'应用':active.name}</span></div>
    <div className="top-actions">
      <div className="environment" title={health==='online'?'系统初始化状态接口响应正常':health==='offline'?'系统状态暂不可用':'正在检查系统状态'}><i className={'health-dot '+health}/><span>{import.meta.env.DEV?'开发环境':'部署环境'} · {health==='online'?'已连接':health==='offline'?'未连接':'检查中'}</span></div>
      <div className="header-separator"/>
      <Button variant="ghost" size="icon" aria-label="搜索页面" title="搜索页面 (Ctrl / ⌘ + K)" onClick={()=>{setQuery('');setSearchOpen(true)}}><Search size={16}/></Button>
      <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="操作通知" title="操作通知"><Bell size={16}/></Button></DropdownMenuTrigger><DropdownMenuContent><div className="menu-profile"><strong>操作通知</strong><small role="status" className={notice?.error?'danger-text':undefined}>{notice?.text??'暂无本次会话的操作通知'}</small></div></DropdownMenuContent></DropdownMenu>
      <Button variant="ghost" size="icon" className="header-help" aria-label="帮助" title="帮助" onClick={()=>setHelp(true)}><HelpCircle size={16}/></Button>
      <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="avatar" aria-label="账户菜单" title={name}><Avatar name={name}/></Button></DropdownMenuTrigger><DropdownMenuContent><div className="menu-profile"><strong>{name}</strong><small>{role}</small></div><DropdownMenuSeparator/><DropdownMenuItem onSelect={()=>navigate('me')}><UserRound size={16}/>我的账号</DropdownMenuItem><DropdownMenuItem onSelect={onLogout}><LogOut size={16}/>退出</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
    </div>
    <Dialog open={searchOpen} onOpenChange={setSearchOpen}><DialogContent><DialogTitle>搜索页面</DialogTitle><DialogDescription>查找当前账号有权访问的管理功能。</DialogDescription><Input autoFocus aria-label="搜索导航" placeholder="输入页面名称" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&results.length){navigate(results[0].id);setSearchOpen(false)}}}/><div className="search-results">{results.map(r=><Button variant="tree-item" size="tree" key={r.id} type="button" onClick={()=>{navigate(r.id);setSearchOpen(false)}}><r.icon size={16}/>{r.name}<span className="note ml-auto">{r.group}</span></Button>)}{!results.length&&<ViewState message="暂无匹配页面" compact/>}</div></DialogContent></Dialog>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent><DialogTitle>使用帮助</DialogTitle><DialogDescription>统一认证授权中心管理说明</DialogDescription><div className="form"><p>人员 ID 是所有业务应用唯一的人员标识。认证管理统一配置第三方身份提供方，应用管理独立配置登录渠道、准入、接口和字段权限。</p><p className="note">可使用顶部搜索快速切换有权访问的页面。个人密码与会话管理位于「我的账号」。</p>{profile.kind==='super'&&<Button asChild variant="inline" size="compact"><a href="/api/docs/" target="_blank" rel="noopener noreferrer">API 接入文档（部署启用时可访问）</a></Button>}</div><div className="dialog-actions"><DialogClose asChild><Button variant="outline">关闭</Button></DialogClose></div></DialogContent></Dialog>
  </header>
}
