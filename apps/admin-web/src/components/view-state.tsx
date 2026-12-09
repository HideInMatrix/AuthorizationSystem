import type {ReactNode} from 'react'
import {AlertCircle,Inbox,LoaderCircle,LockKeyhole,MousePointer2,RefreshCw,ShieldCheck,WifiOff} from 'lucide-react'
import {Button} from './ui/button'

type State='loading'|'empty'|'error'|'forbidden'|'selection'|'connection'
const icons={loading:LoaderCircle,empty:Inbox,error:AlertCircle,forbidden:LockKeyhole,selection:MousePointer2,connection:WifiOff}
const labels={loading:'加载中…',empty:'暂无记录',error:'加载失败',forbidden:'无访问权限',selection:'请选择一项',connection:'暂时无法连接服务'}

export function ViewState({kind='empty',message,action,onRetry,retryLabel='重试',compact=false}:{kind?:State;message?:string;action?:ReactNode;onRetry?:()=>void;retryLabel?:string;compact?:boolean}){
  const Icon=icons[kind],alert=kind==='error'||kind==='forbidden'||kind==='connection'
  return <div className={'empty view-state'+(compact?' view-state-compact':'')} data-state={kind} role={alert?'alert':'status'}>
    <Icon size={20} aria-hidden="true" className={kind==='loading'?'animate-spin':undefined}/>
    <span>{message||labels[kind]}</span>
    {onRetry&&<Button variant="outline" size="sm" onClick={onRetry}><RefreshCw size={14} aria-hidden="true"/>{retryLabel}</Button>}
    {action}
  </div>
}
export function AccessCard({children}:{children:ReactNode}){
  return <div className="login"><section className="login-card" aria-label="统一认证中心"><div className="brand-mark"><ShieldCheck size={26} aria-hidden="true"/></div><h1>统一认证中心</h1>{children}</section></div>
}
