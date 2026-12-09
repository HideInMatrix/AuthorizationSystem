import {Component,Suspense,type ReactNode} from 'react'
import {ViewState} from './view-state'
class LoadBoundary extends Component<{children:ReactNode;label:string},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<ViewState kind="error" message={this.props.label+'加载失败'} onRetry={()=>window.location.reload()} retryLabel="重新加载"/>:this.props.children}
}
export function LazyView({children,label='页面'}:{children:ReactNode;label?:string}){
 return <LoadBoundary label={label}><Suspense fallback={<ViewState kind="loading"/>}>{children}</Suspense></LoadBoundary>
}
