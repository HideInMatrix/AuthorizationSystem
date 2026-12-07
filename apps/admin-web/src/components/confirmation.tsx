import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import {Button} from './ui/button'
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogCancel,AlertDialogAction} from './ui/alert-dialog'
import {Input} from './ui/input'

type Options={expected?:string;danger?:boolean}
type Request={message:string;expected?:string;danger:boolean;resolve:(accepted:boolean)=>void;trigger:HTMLElement|null}
const ConfirmContext=createContext<(message:string,options?:Options)=>Promise<boolean>>(async()=>false)
export const useConfirmAction=()=>useContext(ConfirmContext)

export function ConfirmationProvider({children}:{children:ReactNode}){
 const [request,setRequest]=useState<Request|null>(null),[typed,setTyped]=useState('')
 const current=useRef<Request|null>(null),restore=useRef<HTMLElement|null>(null)
 useEffect(()=>{
   const cancel=()=>{const next=current.current;if(!next)return;current.current=null;setRequest(null);setTyped('');next.resolve(false)}
   window.addEventListener('hashchange',cancel)
   return()=>{window.removeEventListener('hashchange',cancel);current.current?.resolve(false);current.current=null}
 },[])
 function ask(message:string,options:Options={}){
   if(current.current)return Promise.resolve(false)
   return new Promise<boolean>(resolve=>{
     const next:Request={message,expected:options.expected,danger:options.danger??true,resolve,trigger:document.activeElement instanceof HTMLElement?document.activeElement:null}
     current.current=next;setTyped('');setRequest(next)
   })
 }
 function finish(accepted:boolean){
   const next=current.current
   if(!next)return
   if(accepted&&next.expected!==undefined&&typed!==next.expected)return
   current.current=null;restore.current=next.trigger;setRequest(null);setTyped('');next.resolve(accepted)
 }
 return <ConfirmContext.Provider value={ask}>{children}{request&&<AlertDialog open onOpenChange={open=>{if(!open)finish(false)}}><AlertDialogContent onCloseAutoFocus={e=>{e.preventDefault();restore.current?.focus();restore.current=null}}>
   <AlertDialogTitle>确认操作</AlertDialogTitle><AlertDialogDescription>{request.message}</AlertDialogDescription>
   {request.expected!==undefined&&<label className="field"><span>输入完整确认值</span><Input autoComplete="off" name="confirmation" value={typed} onChange={e=>setTyped(e.target.value)}/><small className="mono">{request.expected}</small></label>}
   <div className="dialog-actions"><AlertDialogCancel asChild><Button type="button" variant="outline" onClick={()=>finish(false)}>取消</Button></AlertDialogCancel><AlertDialogAction asChild><Button type="button" variant={request.danger?'destructive':'default'} disabled={request.expected!==undefined&&typed!==request.expected} onClick={()=>finish(true)}>确认</Button></AlertDialogAction></div>
 </AlertDialogContent></AlertDialog>}</ConfirmContext.Provider>
}
