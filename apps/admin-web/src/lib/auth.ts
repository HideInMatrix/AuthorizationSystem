import { UserManager, type User } from 'oidc-client-ts'
import {protocolStore,useAuthStore} from '../stores/auth.store'

export const authority = new URL(import.meta.env.VITE_OIDC_ISSUER || (import.meta.env.DEV?'http://127.0.0.1:3100/oidc':'/oidc'),window.location.origin).href
export const auth = new UserManager({
  authority,
  client_id: 'authsys-admin',
  redirect_uri: window.location.origin + '/callback',
  post_logout_redirect_uri: window.location.origin + '/',
  response_type: 'code',
  scope: 'openid profile',
  stateStore: protocolStore('state'),
  userStore: protocolStore('user'),
  // Renewal is single-flight and coordinated with logout in this module.
  automaticSilentRenew: false,
  silent_redirect_uri: window.location.origin + '/callback',
  silentRequestTimeoutInSeconds: 8,
  accessTokenExpiringNotificationTimeInSeconds: 60,
  monitorSession: false,
  loadUserInfo: true,
})


let renewing:Promise<User>|null=null
let generation=0
let clearing=false
const definitiveErrors=new Set(['login_required','interaction_required','consent_required','access_denied','invalid_grant','account_selection_required'])

export async function clearLogin(message:string,forceLogin=false,expectedAccessToken?:string){
  if(expectedAccessToken&&useAuthStore.getState().user?.access_token!==expectedAccessToken)return
  generation++
  clearing=true
  try{
    await renewing?.catch(()=>{})
    await auth.removeUser()
    useAuthStore.setState({user:null,error:message,forceLogin})
  }finally{clearing=false}
}

/** Renew through the existing server-side SSO session. */
export function renewLogin():Promise<User>{
  if(renewing)return renewing
  if(clearing||!useAuthStore.getState().user)return Promise.reject(new Error('登录已失效，请重新登录。'))
  const epoch=generation
  renewing=(async()=>{
    try{
      const user=await auth.signinSilent({forceIframeAuth:true})
      if(!user||user.expired||epoch!==generation)throw new Error('登录续期未完成。')
      useAuthStore.setState({user,error:''})
      return user
    }catch(e){
      const reason=(e as {error?:string}|null)?.error
      if(epoch===generation&&reason&&definitiveErrors.has(reason)){
        generation++
        await auth.removeUser()
        useAuthStore.setState({user:null,error:'登录已失效，请重新登录。',forceLogin:true})
        throw new Error('登录已失效，请重新登录。')
      }
      throw new Error('暂时无法续期登录，请重试。')
    }
  })().finally(()=>{renewing=null})
  return renewing
}

export async function validUser(){
  if(clearing)return null
  const user=useAuthStore.getState().user
  if(!user)return null
  if(user.expired)return renewLogin()
  return user
}

export function renewIfNeeded(){
  const user=useAuthStore.getState().user
  if(!clearing&&user&&typeof user.expires_in==='number'&&user.expires_in<=60){
    void renewLogin().catch(()=>{/* Keep valid credentials on a transient failure; retry on next focus/API. */})
  }
}
