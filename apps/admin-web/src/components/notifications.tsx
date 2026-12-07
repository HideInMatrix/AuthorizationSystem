import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import {CheckCircle2,AlertCircle,X} from 'lucide-react'
import {Button} from './ui/button'
import {useConfirmAction} from './confirmation'
type Notice={text:string;error:boolean}
const LatestNoticeContext=createContext<Notice|null>(null)
export const useLatestNotice=()=>useContext(LatestNoticeContext)
const NoticeContext=createContext<(notice:Notice)=>void>(()=>{})
export function Notifications({children}:{children:ReactNode}){
  const [notice,setNotice]=useState<Notice|null>(null),[latest,setLatest]=useState<Notice|null>(null)
  function notify(next:Notice){setNotice(next);setLatest(next)}
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(null),5000);return()=>clearTimeout(timer)},[notice])
  return <NoticeContext.Provider value={notify}><LatestNoticeContext.Provider value={latest}>{children}</LatestNoticeContext.Provider>{notice&&<div role={notice.error?'alert':'status'} className={'toast '+(notice.error?'toast-error':'')}><span>{notice.error?<AlertCircle size={19}/>:<CheckCircle2 size={19}/>}</span><span>{notice.text}</span><Button variant="ghost" size="icon-xs" aria-label="关闭提示" onClick={()=>setNotice(null)}><X size={16}/></Button></div>}</NoticeContext.Provider>
}
export function useActions(){
  const notify=useContext(NoticeContext),confirm=useConfirmAction()
  const [busy,setBusy]=useState(false),pending=useRef(false)
  return {busy,confirm,async run(task:()=>Promise<unknown>,success='操作成功'){
    if(pending.current)return false
    pending.current=true;setBusy(true)
    try{if(await task()===false)return false;notify({text:success,error:false});return true}
    catch(e){notify({text:e instanceof Error?e.message:'操作失败',error:true});return false}
    finally{pending.current=false;setBusy(false)}
  }}
}
