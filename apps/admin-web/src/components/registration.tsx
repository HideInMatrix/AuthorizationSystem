import {useState} from 'react'
import {useData} from '../lib/api'
import type {RegistrationSource,SourceApp} from '../lib/types'
import {Field,Input,Select,fmt} from './layout'
export const methodLabel=(method:string|null|undefined)=>({wecom_web:'企业微信扫码 / 历史渠道',wecom_workbench:'企业微信工作台',wecom:'企业微信',wechat_web:'微信网页',wechat_mini:'微信小程序',wechat:'微信（历史渠道）',application:'应用建档',administrator:'管理员创建',system:'系统初始化',password:'密码注册 / 认证',sso:'统一会话'}[method??'']??(method||'未记录'))
export const grantLabel=(source:string,autoSource?:string|null)=>source==='automatic'?(autoSource?.startsWith('registration:')?'注册自动授权 · '+methodLabel(autoSource.slice(13)):'自动授权 · '+methodLabel(autoSource)):({manual:'人工允许',manual_deny:'人工禁止',organization:'组织继承',authenticated:'认证后访问',none:'未授权'}[source]??source)
export const sourceName=(source:SourceApp|null|undefined)=>source?source.name+(source.deleted?'（已删除）':''):'—'
export function SourceDetails({data}:{data:RegistrationSource}){
 return <dl className="kv mb-4"><dt>人员创建来源</dt><dd>{sourceName(data.createdSource)}{data.createdSource&&<small className="note block">{data.createdSource.id}</small>}</dd><dt>首次注册应用</dt><dd>{sourceName(data.registeredSource)}{data.registeredSource&&<small className="note block">{data.registeredSource.id}</small>}</dd><dt>注册渠道</dt><dd>{methodLabel(data.registrationMethod)}</dd><dt>账号注册时间</dt><dd>{fmt(data.registeredAt)}</dd></dl>
}
export function useRegistrationFilters(){
 const [registeredAppId,setRegisteredAppId]=useState(''),[createdAppId,setCreatedAppId]=useState(''),[registrationMethod,setRegistrationMethod]=useState(''),[status,setStatus]=useState(''),[registeredFrom,setRegisteredFrom]=useState(''),[registeredTo,setRegisteredTo]=useState('')
 const params=new URLSearchParams(Object.entries({registeredAppId,createdAppId,registrationMethod,status,registeredFrom,registeredTo}).filter(([,v])=>v))
 return {registeredAppId,setRegisteredAppId,createdAppId,setCreatedAppId,registrationMethod,setRegistrationMethod,status,setStatus,registeredFrom,setRegisteredFrom,registeredTo,setRegisteredTo,query:params.toString()}
}
export function SourceFilters({filters:f,resetPage,person=false}:{filters:ReturnType<typeof useRegistrationFilters>;resetPage:()=>void;person?:boolean}){
 const apps=useData<SourceApp[]>('/admin/registration-sources')
 const choices=apps.data?.map(a=><option key={a.id} value={a.id}>{sourceName(a)}</option>)
 const change=(set:(v:string)=>void)=>(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>{set(e.target.value);resetPage()}
 return <div className="form-grid mb-4"><Field label="首次注册应用"><Select aria-label="首次注册应用" name="registeredAppId" value={f.registeredAppId} onChange={change(f.setRegisteredAppId)}><option value="">全部来源应用</option>{choices}</Select></Field>{person&&<Field label="人员创建来源"><Select aria-label="人员创建来源" name="createdAppId" value={f.createdAppId} onChange={change(f.setCreatedAppId)}><option value="">全部创建来源</option>{choices}</Select></Field>}<Field label="注册渠道"><Select aria-label="注册渠道" name="registrationMethod" value={f.registrationMethod} onChange={change(f.setRegistrationMethod)}><option value="">全部渠道</option>{['wecom_workbench','wecom_web','wechat_web','wechat_mini','wecom','wechat','application','administrator','system','password','unknown'].map(m=><option key={m} value={m}>{m==='unknown'?'未记录':methodLabel(m)}</option>)}</Select></Field><Field label="状态"><Select aria-label="状态" name="status" value={f.status} onChange={change(f.setStatus)}><option value="">全部状态</option><option value="active">启用</option><option value="disabled">停用</option></Select></Field><Field label="注册起始日期（UTC）"><Input type="date" value={f.registeredFrom} onChange={change(f.setRegisteredFrom)}/></Field><Field label="注册截止日期（不含，UTC）"><Input type="date" value={f.registeredTo} onChange={change(f.setRegisteredTo)}/></Field></div>
}
