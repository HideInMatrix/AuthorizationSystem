import {useState} from 'react'
import {useData} from '../lib/api'
import type {RegistrationSource,SourceApp,AuthenticationCapabilities} from '../lib/types'
import {Field,Select,SelectItem,fmt} from './layout'
import {DatePicker} from './ui/date-picker'
const creationLabels:Record<string,string>={registration:'自主注册',application:'应用建档',administrator:'管理员创建',system:'系统初始化'}
const channelLabels:Record<string,string>={wecom_web:'企业微信扫码',wecom_workbench:'企业微信工作台',wechat_web:'微信网页',wechat_mini:'微信小程序',password:'密码注册 / 认证',sso:'统一会话'}
export const methodLabel=(method:string|null|undefined)=>method?(channelLabels[method]??'未识别渠道'):'未记录'

export const grantLabel=(source:string,autoSource?:string|null)=>source==='automatic'?(autoSource?.startsWith('registration:')?'注册自动授权 · '+methodLabel(autoSource.slice(13)):'自动授权 · '+methodLabel(autoSource)):({manual:'人工允许',manual_deny:'人工禁止',organization:'组织继承',authenticated:'认证后访问',none:'未授权'}[source]??source)
export const sourceName=(source:SourceApp|null|undefined)=>source?source.name+(source.deleted?'（已删除）':''):'—'
export function SourceDetails({data}:{data:RegistrationSource}){
 return <dl className="kv mb-4"><dt>人员创建方式</dt><dd>{data.creationMethod?creationLabels[data.creationMethod]??'未识别':'未记录'}</dd><dt>人员创建来源</dt><dd>{sourceName(data.createdSource)}{data.createdSource&&<small className="note block">{data.createdSource.id}</small>}</dd><dt>首次注册应用</dt><dd>{sourceName(data.registeredSource)}{data.registeredSource&&<small className="note block">{data.registeredSource.id}</small>}</dd><dt>注册渠道</dt><dd>{methodLabel(data.registrationMethod)}</dd><dt>账号注册时间</dt><dd>{fmt(data.registeredAt)}</dd></dl>
}
export function useRegistrationFilters(){
 const [registeredAppId,setRegisteredAppId]=useState(''),[createdAppId,setCreatedAppId]=useState(''),[creationMethod,setCreationMethod]=useState(''),[registrationMethod,setRegistrationMethod]=useState(''),[status,setStatus]=useState(''),[registeredFrom,setRegisteredFrom]=useState(''),[registeredTo,setRegisteredTo]=useState('')
 const params=new URLSearchParams(Object.entries({registeredAppId,createdAppId,creationMethod,registrationMethod,status,registeredFrom,registeredTo}).filter(([,v])=>v))
 const clear=()=>{setRegisteredAppId('');setCreatedAppId('');setCreationMethod('');setRegistrationMethod('');setRegisteredFrom('');setRegisteredTo('')}
 return {clear,count:[registeredAppId,createdAppId,creationMethod,registrationMethod,registeredFrom,registeredTo].filter(Boolean).length,registeredAppId,setRegisteredAppId,createdAppId,setCreatedAppId,creationMethod,setCreationMethod,registrationMethod,setRegistrationMethod,status,setStatus,registeredFrom,setRegisteredFrom,registeredTo,setRegisteredTo,query:params.toString()}
}
export function SourceFilters({filters:f,resetPage,person=false,showStatus=true}:{filters:ReturnType<typeof useRegistrationFilters>;resetPage:()=>void;person?:boolean;showStatus?:boolean}){
 const apps=useData<SourceApp[]>('/admin/registration-sources')
 const capabilities=useData<AuthenticationCapabilities>('/admin/authentication-capabilities')
 const choices=apps.data?.map(a=><SelectItem key={a.id} value={a.id}>{sourceName(a)}</SelectItem>)
 const change=(set:(v:string)=>void)=>(v:string)=>{set(v);resetPage()}
 return <div className="source-filters mb-4"><Field label="首次注册应用"><Select aria-label="首次注册应用" name="registeredAppId" value={f.registeredAppId} onValueChange={change(f.setRegisteredAppId)}><SelectItem value="">全部来源应用</SelectItem>{choices}</Select></Field>{person&&<Field label="人员创建来源"><Select aria-label="人员创建来源" name="createdAppId" value={f.createdAppId} onValueChange={change(f.setCreatedAppId)}><SelectItem value="">全部创建来源</SelectItem>{choices}</Select></Field>}<Field label="创建方式"><Select aria-label="创建方式" value={f.creationMethod} onValueChange={change(f.setCreationMethod)}><SelectItem value="">全部创建方式</SelectItem>{Object.entries(creationLabels).map(([id,label])=><SelectItem key={id} value={id}>{label}</SelectItem>)}</Select></Field><Field label="注册渠道"><Select aria-label="注册渠道" name="registrationMethod" value={f.registrationMethod} onValueChange={change(f.setRegistrationMethod)}><SelectItem value="">全部渠道</SelectItem>{capabilities.data?.channels.filter(c=>c.registration).map(c=><SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</Select></Field>{showStatus&&<Field label="状态"><Select aria-label="状态" name="status" value={f.status} onValueChange={change(f.setStatus)}><SelectItem value="">全部状态</SelectItem><SelectItem value="active">启用</SelectItem><SelectItem value="disabled">停用</SelectItem></Select></Field>}<Field label="注册起始日期（UTC）"><DatePicker utc value={f.registeredFrom} onValueChange={change(f.setRegisteredFrom)}/></Field><Field label="注册截止日期（不含，UTC）"><DatePicker utc value={f.registeredTo} onValueChange={change(f.setRegisteredTo)}/></Field></div>
}
