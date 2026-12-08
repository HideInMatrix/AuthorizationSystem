import {TableRow,TableCell} from './ui/table'
import {api,useData} from '../lib/api'
import {clearLogin} from '../lib/auth'
import type {Session} from '../lib/types'
import {SectionHeading,Refresh,InlineAction,DataState,Table,Id,fmt,useActions} from './layout'
export function SessionList({load,revokePath,own=false}:{load:ReturnType<typeof useData<Session[]>>;revokePath:string;own?:boolean}){
  const actions=useActions()
  async function revoke(sessionId?:string){
    if(!await actions.confirm(sessionId?'撤销此登录会话？':'撤销全部登录会话？'))return false
    await actions.run(async()=>{await api(revokePath,'POST',sessionId?{sessionId}:{});load.reload();if(own&&!sessionId){await clearLogin('会话已撤销或凭证已变更，请重新登录。',true)}},'会话已撤销')
  }
  return <><SectionHeading title="在线会话" action={<><Refresh onClick={load.reload}/><InlineAction danger disabled={actions.busy||!load.data?.length} onClick={()=>void revoke()}>全部下线</InlineAction></>}/><DataState load={load} empty="当前没有在线会话">{rows=><Table headers={['会话 ID','创建时间','过期时间','已授权应用','操作']}>{rows.map(r=><TableRow key={r.id}><TableCell><Id value={r.id}/></TableCell><TableCell>{fmt(r.createdAt)}</TableCell><TableCell>{fmt(r.expiresAt)}</TableCell><TableCell>{r.clients.length?<div className="flex flex-col gap-1 whitespace-normal min-w-28">{r.clients.map(client=><span key={client.clientId} title={client.clientId} className="break-all">{client.name??("未知应用（"+client.clientId+"）")}</span>)}</div>:<span className="text-muted-foreground">—</span>}</TableCell><TableCell><InlineAction danger onClick={()=>void revoke(r.id)}>下线</InlineAction></TableCell></TableRow>)}</Table>}</DataState></>
}
