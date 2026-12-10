class AuthError extends Error {
  constructor(code,message){super(message);this.code=code}
}
const messages={
  registration_required:'微信身份尚未绑定统一账号，请注册或绑定已有账号。',
  account_binding_required:'该手机号已关联账号，请验证已有个人密码。',
  identity_conflict:'身份关联存在冲突，请联系管理员。',
  binding_credentials_invalid:'已有账号或个人密码错误。',
  login_identifier_required:'注册需要授权手机号或填写有效邮箱。',
  registration_fields_changed:'字段配置已变化，请重新填写。',
  access_denied:'未获应用准入或注册授权，请联系管理员。',
  invalid_client:'业务后台应用凭证配置无效。',
  unauthorized_client:'业务后台认证渠道未启用。',
  invalid_grant:'微信凭证验证失败，请重新登录。',
  session_expired:'业务会话已失效，请重新登录。',
  validation:'请求参数无效。',
}
function createAuth(wx,backendUrl){
  if(typeof backendUrl!=='string'||!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(backendUrl))throw new AuthError('configuration','请配置业务后台 HTTPS 地址。')
  const request=(path,method,data,session)=>new Promise((resolve,reject)=>{
    wx.request({url:backendUrl+path,method,data,header:{Accept:'application/json','Content-Type':'application/json',...(session?{Authorization:'Bearer '+session.sessionToken}:{})},timeout:15000,enableCache:false,
      success:res=>{
        if(res.statusCode>=200&&res.statusCode<300)return resolve(res.data)
        const code=typeof res.data?.code==='string'?res.data.code:'request_failed'
        reject(new AuthError(code,messages[code]||'业务后台认证请求未完成。'))
      },fail:()=>reject(new AuthError('network','无法连接业务后台，请检查 HTTPS 合法域名。'))})
  })
  const freshCode=()=>new Promise((resolve,reject)=>wx.login({timeout:10000,success:res=>typeof res.code==='string'&&res.code.length&&res.code.length<=512?resolve(res.code):reject(new AuthError('wechat_login','微信登录凭证无效。')),fail:()=>reject(new AuthError('wechat_login','微信登录失败。'))}))
  async function login(registration,credentials={},previous){
    const code=await freshCode()
    const body={code,...(registration===undefined?{}:{registration}),...credentials}
    const result=await request('/auth/login','POST',body,previous)
    if(!result||!/^[A-Za-z0-9_-]{43}$/.test(result.sessionToken||'')||!Number.isFinite(result.expiresAt)||result.expiresAt<=Date.now()||!result.profile||!(/^[1-9][0-9]{0,18}$/).test(result.profile.sub||''))throw new AuthError('protocol','业务会话响应无效。')
    return {session:{sessionToken:result.sessionToken,expiresAt:result.expiresAt,sub:result.profile.sub},profile:result.profile,expiresIn:Math.floor((result.expiresAt-Date.now())/1000)}
  }
  async function userinfo(session){
    if(!session||session.expiresAt<=Date.now())throw new AuthError('session_expired',messages.session_expired)
    const profile=await request('/auth/profile','GET',undefined,session)
    if(profile?.sub!==session.sub)throw new AuthError('protocol','业务会话身份不一致。')
    return profile
  }
  async function logout(session){if(session)await request('/auth/logout','POST',{},session)}
  return {login,userinfo,logout}
}
module.exports={createAuth,AuthError}
