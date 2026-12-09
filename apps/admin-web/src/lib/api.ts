import {useCallback,useEffect,useRef,useState} from 'react'
import {clearLogin,validUser} from './auth'

export type ResultVO<T>={code:number;msg:string;data:T|null}
export class ApiError extends Error{
  constructor(readonly status:number,readonly code:number,msg:string){super(msg)}
}
export async function invalidateLogin(msg:string){
  await clearLogin(msg,true)
}
export async function api<T=unknown>(path:string,method='GET',body?:unknown):Promise<T>{
  const user=await validUser()
  if(!user||user.expired){const msg='登录已失效，请重新登录。';await invalidateLogin(msg);throw new ApiError(401,401,msg)}
  const response=await fetch('/api/v1'+path,{method,headers:{Authorization:'Bearer '+user.access_token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})})
  if([502,503,504].includes(response.status))throw new ApiError(response.status,response.status,'暂时无法连接服务')
  let result:ResultVO<T>
  try{result=await response.json()}catch{throw new ApiError(response.status,response.status,'服务响应格式不正确。')}
  if(!result||typeof result.code!=='number'||typeof result.msg!=='string'||!Object.hasOwn(result,'data'))throw new ApiError(response.status,response.status,'服务响应格式不正确。')
  if(result.code===401)await clearLogin(result.msg,true,user.access_token)
  if(result.code!==0)throw new ApiError(response.status,result.code,result.msg)
  if(!response.ok)throw new ApiError(response.status,response.status,'服务响应异常。')
  return result.data as T
}
export function useData<T>(path:string|null,retainOnReload=false){
  const previousPath=useRef<string|null>(null)
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[errorCode,setErrorCode]=useState<number|null>(null),[loading,setLoading]=useState(!!path),[version,setVersion]=useState(0)
  const reload=useCallback(()=>setVersion(v=>v+1),[])
  useEffect(()=>{
    const samePath=previousPath.current===path;previousPath.current=path
    if(!path){setData(null);setLoading(false);setError('');setErrorCode(null);return}
    let active=true
    setLoading(true);if(!retainOnReload||!samePath)setData(null);setError('');setErrorCode(null)
    api<T>(path).then(value=>{if(active)setData(value)}).catch(e=>{if(active){setData(null);setErrorCode(e instanceof ApiError?e.code:null);setError(e instanceof ApiError?e.message:e instanceof TypeError?'暂时无法连接服务':e instanceof Error?e.message:'加载失败')}}).finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[path,version,retainOnReload])
  return {data,error,errorCode,loading,reload}
}
export type Load<T>=ReturnType<typeof useData<T>>
