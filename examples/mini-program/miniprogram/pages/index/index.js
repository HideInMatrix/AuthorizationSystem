const config = require('../../config')
const {createAuth, requireClientId, AuthError} = require('../../services/auth')

const STORAGE_KEY = 'authsys-mini-demo-client-id'
const auth = createAuth(wx, config.issuer)
function displayError(error) {
  return error instanceof AuthError ? error.message : '操作未成功，请重试。'
}
function profileRows(profile) {
  return [{label:'统一人员 ID (sub)',value:profile.sub},
    ...[['姓名','name'],['邮箱','email'],['手机号','mobile']].filter(([,key]) => typeof profile[key] === 'string' && profile[key])
      .map(([label,key]) => ({label,value:profile[key]}))]
}
function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString()
}
Page({
  data: {
    issuer:config.issuer, clientId:'', wechatAppId:'', configured:false,
    stage:'setup', busy:false, status:'等待配置', error:'',
    email:'', name:'', mobile:'', confirmed:false, bindUsername:'',bindPassword:'',newPassword:'',confirmPassword:'',
    rows:[], profileJson:'', expiresAt:'', expiresIn:0, receivedIdToken:false,
    events:[],
  },
  onLoad() {
    let id = config.clientId || ''
    try { id = wx.getStorageSync(STORAGE_KEY) || id } catch (_) {}
    let wechatAppId = ''
    try { wechatAppId = wx.getAccountInfoSync().miniProgram.appId || '' } catch (_) {}
    let configured = false
    try { id = requireClientId(id); configured = true } catch (_) {}
    this.setData({clientId:id,wechatAppId,configured,stage:configured?'ready':'setup',status:configured?'准备免登':'等待配置'})
    if (configured) this.login()
  },
  onShow() {
    // No bearer is persisted. Never silently reuse an expired session.
    if (this.session && Date.now() >= this.session.expiresAt) this.clearSession('会话已过期，请重新免登。')
  },
  inputClient(e) { this.setData({clientId:e.detail.value}) },
  inputEmail(e) { this.setData({email:e.detail.value}) },
  inputName(e) { this.setData({name:e.detail.value}) },
  inputMobile(e) { this.setData({mobile:e.detail.value}) },
  confirmRegistration(e) { this.setData({confirmed:e.detail.value.includes('agree')}) },
  event(message) {
    this.setData({events:[{time:formatTime(Date.now()),message},...this.data.events].slice(0,8)})
  },
  async saveConfig() {
    if (this.data.busy || this.session) return
    try {
      const clientId=requireClientId(this.data.clientId)
      wx.setStorageSync(STORAGE_KEY,clientId) // Public ID only.
      this.setData({clientId,configured:true,stage:'ready',error:'',status:'准备免登'})
      this.event('已保存公开客户端配置')
      await this.login()
    } catch (error) { this.setData({error:displayError(error)}) }
  },
  editConfig() {
    if (this.data.busy || this.session) return
    this.setData({configured:false,stage:'setup',error:'',status:'修改配置'})
  },
  async login() {
    if (this.data.busy || this.session || !this.data.configured) return
    await this.exchange()
  },
  inputBindUsername(e) { this.setData({bindUsername:e.detail.value}) },
  inputBindPassword(e) { this.setData({bindPassword:e.detail.value}) },
  inputNewPassword(e) { this.setData({newPassword:e.detail.value}) },
  inputConfirmPassword(e) { this.setData({confirmPassword:e.detail.value}) },
  showBind() {if(!this.data.busy&&!this.session)this.setData({stage:'bind',error:'',status:'绑定已有账号',bindUsername:'',bindPassword:'',newPassword:'',confirmPassword:''})},
  showRegister() {if(!this.data.busy&&!this.session)this.setData({stage:'register',error:'',status:'新用户注册',confirmed:false,bindPassword:''})},
  passwordValue() {
    const password=this.data.newPassword
    if(password!==this.data.confirmPassword||(password&&password.length<12))throw new AuthError('validation','两次个人密码必须一致，且至少 12 个字符。')
    return password||undefined
  },
  async register(phoneCode) {
    if(this.data.busy||this.data.stage!=='register'||!this.data.confirmed)return
    const email=this.data.email.trim(),name=this.data.name.trim()
    try{
      if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new AuthError('validation','请输入有效邮箱，或留空。')
      const newPassword=this.passwordValue()
      if(newPassword&&!phoneCode&&!email)throw new AuthError('validation','设置个人密码需要授权手机号或填写邮箱。')
      await this.exchange({...(email?{email}:{}),...(name?{name}:{})},{phoneCode:typeof phoneCode==='string'?phoneCode:undefined,newPassword})
    }catch(error){this.setData({error:displayError(error)})}
  },
  registerWithoutPhone(){return this.register()},
  registerWithPhone(e){
    if(typeof e.detail.code!=='string'||!e.detail.code){this.setData({error:'未获得手机号授权。可重新授权，或选择仅使用微信身份注册。'});return}
    return this.register(e.detail.code)
  },
  async bind(phoneCode){
    if(this.data.busy||this.data.stage!=='bind')return
    const username=this.data.bindUsername.trim(),password=this.data.bindPassword
    if(!username||!password){this.setData({error:'请输入已有账号及个人密码。'});return}
    await this.exchange(undefined,{bindUsername:username,bindPassword:password,phoneCode:typeof phoneCode==='string'?phoneCode:undefined})
  },
  bindWithoutPhone(){return this.bind()},
  bindWithPhone(e){
    if(typeof e.detail.code!=='string'||!e.detail.code){this.setData({error:'未获得手机号授权，请重试或直接绑定已有账号。'});return}
    return this.bind(e.detail.code)
  },
  async updateCredentials(phoneCode) {
    if(this.data.busy||!this.session)return
    try {
      const newPassword=this.passwordValue()
      if(!phoneCode&&!newPassword)throw new AuthError('validation','请输入新的个人密码，或授权手机号。')
      await this.exchange(undefined,{phoneCode:typeof phoneCode==='string'?phoneCode:undefined,newPassword,expectedSub:this.session.sub})
    }catch(error){this.setData({error:displayError(error)})}
  },
  activatePassword(){return this.updateCredentials()},
  authorizePhone(e){
    if(typeof e.detail.code!=='string'||!e.detail.code){this.setData({error:'未获得手机号授权。'});return}
    return this.updateCredentials(e.detail.code)
  },
  async exchange(registration,credentials={}) {
    if(this.data.busy)return
    const old=this.session,stage=this.data.stage
    this.setData({busy:true,error:'',status:registration?'注册并验证身份中':'正在验证微信身份'})
    this.event(registration?'提交注册，重新获取微信 code':'发起原生微信登录')
    try {
      const result=await auth.login(this.data.clientId,registration,credentials)
      if(old&&old.sub!==result.profile.sub){await auth.logout(result.session).catch(()=>{});throw new AuthError('identity_conflict','当前微信身份发生变化，请退出后重新登录。')}
      this.session=result.session
      if(old)await auth.logout(old).catch(()=>{})
      this.showProfile(result.profile,result.expiresIn,result.receivedIdToken)
      this.setData({email:'',name:'',mobile:'',confirmed:false,bindUsername:'',bindPassword:'',newPassword:'',confirmPassword:''})
      this.event('认证中心签发令牌并返回 UserInfo')
    }catch(error){
      if(old){this.setData({stage:'authenticated',status:'已登录',error:displayError(error)})}
      else if(error.code==='registration_required'){this.setData({stage:'register',status:'尚未绑定统一账号',error:'',confirmed:false});this.event('认证中心要求首次注册')}
      else if(error.code==='account_binding_required'){this.setData({stage:'bind',status:'需验证已有账号',error:displayError(error),bindPassword:''})}
      else{this.setData({stage:stage==='bind'?'bind':registration?'register':'ready',status:'操作未完成',error:displayError(error)});this.event('认证未完成：'+(error instanceof AuthError?error.code:'unknown'))}
    }finally{this.setData({busy:false,bindPassword:'',newPassword:'',confirmPassword:''})}
  },
  showProfile(profile,expiresIn,receivedIdToken=true) {
    this.setData({stage:'authenticated',status:'认证成功',rows:profileRows(profile),
      // Authorized UserInfo only; no bearer, code, nonce, ID Token or password.
      profileJson:JSON.stringify(profile,null,2),expiresAt:formatTime(this.session.expiresAt),
      expiresIn,receivedIdToken,error:''})
  },
  async refreshProfile() {
    if (this.data.busy || !this.session) return
    this.setData({busy:true,error:''})
    try {
      const profile=await auth.userinfo(this.session)
      this.showProfile(profile,Math.max(0,Math.floor((this.session.expiresAt-Date.now())/1000)))
      this.event('已重新读取 UserInfo')
    } catch (error) {
      if (['session_expired','access_denied','protocol'].includes(error.code)) this.clearSession(displayError(error))
      else this.setData({error:displayError(error)})
      this.event('读取人员信息未完成')
    } finally {this.setData({busy:false})}
  },
  clearSession(message='') {
    this.session=null
    this.setData({stage:this.data.configured?'ready':'setup',status:'尚未登录',error:message,rows:[],
      profileJson:'',expiresAt:'',expiresIn:0,receivedIdToken:false,email:'',name:'',mobile:'',confirmed:false,bindUsername:'',bindPassword:'',newPassword:'',confirmPassword:''})
  },
  async logout() {
    if (this.data.busy || !this.session) return
    this.setData({busy:true,error:''})
    try {
      await auth.logout(this.session)
      this.clearSession()
      this.event('认证中心已撤销当前会话')
    } catch (_) {
      this.clearSession('已清除本地会话，但服务端撤销未确认；原令牌将到期失效。')
      this.event('本地退出，服务端撤销未确认')
    } finally {this.setData({busy:false})}
  },
  // Reset registration without calling any account creation API.
  cancelRegistration() {
    if (this.data.busy) return
    this.clearSession()
    this.event('已取消注册')
  },
})
