import {Component,Suspense,type ReactNode} from 'react'
import {LoaderCircle} from 'lucide-react'
import {Button} from './ui/button'
class LoadBoundary extends Component<{children:ReactNode;label:string},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<div className="empty" role="alert"><span>{this.props.label}加载失败，请重新加载页面。</span><Button variant="outline" onClick={()=>window.location.reload()}>重新加载</Button></div>:this.props.children}
}
export function LazyView({children,label='页面'}:{children:ReactNode;label?:string}){
 return <LoadBoundary label={label}><Suspense fallback={<div className="empty" role="status"><LoaderCircle size={18} className="animate-spin"/>正在加载{label}…</div>}>{children}</Suspense></LoadBoundary>
}
