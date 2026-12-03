const GRANT = 'urn:authsys:grant-type:wechat-mini-code'
const CLIENT_ID = /^[1-9][0-9]{0,18}$/
const SUBJECT = CLIENT_ID
const TOKEN = /^[A-Za-z0-9_-]{20,512}$/

class AuthError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function requireClientId(value) {
  const id = String(value || '').trim()
  if (!CLIENT_ID.test(id) || (id.length === 19 && id > '9223372036854775807')) {
    throw new AuthError('configuration', '请填写认证中心生成的 Client ID（十进制字符串），不是微信 AppID。')
  }
  return id
}
function form(values) {
  return Object.keys(values).map(key => encodeURIComponent(key) + '=' + encodeURIComponent(values[key])).join('&')
}
function safeError(body, status) {
  const code = body && typeof body.error === 'string' ? body.error : ''
  if (code === 'invalid_grant' && body.error_description === 'registration_required') {
    return new AuthError('registration_required', '微信身份已验证，尚未绑定统一账号，请填写注册资料。')
  }
  if (code === 'invalid_grant') {
    const descriptions = {
      account_binding_required: '该已验证手机号已关联账号，请先验证已有账号密码，再绑定当前微信身份。',
      identity_conflict: '身份关联存在冲突，无法自动合并或变更手机号，请联系管理员。',
      binding_credentials_invalid: '已有账号或个人密码错误。共享初始密码不能用于绑定。',
      initial_password_reuse: '个人密码不得与管理员共享初始密码相同。',
      login_identifier_required: '设置个人密码前请授权手机号或填写有效邮箱。',
    }
    if (Object.prototype.hasOwnProperty.call(descriptions, body.error_description)) return new AuthError(body.error_description, descriptions[body.error_description])
  }
  if (code === 'access_denied' || status === 403 || (body && body.code === 403)) {
    return new AuthError('access_denied', '当前账号或注册渠道未获应用授权，请检查应用准入及字段权限。注册可能已完成，可重新免登确认。')
  }
  if (code === 'invalid_client' || code === 'unauthorized_client' || code === 'unsupported_grant_type') {
    return new AuthError('configuration', '客户端配置未就绪：检查 Client ID、公开客户端、启用的小程序提供方及小程序登录渠道。')
  }
  if (code === 'invalid_grant') {
    return new AuthError('invalid_grant', '微信凭证验证或注册失败。请重新登录，检查微信 AppID / Secret、注册字段；已有邮箱不会自动绑定。')
  }
  if (status === 401 || (body && body.code === 401)) {
    return new AuthError('session_expired', '登录会话已失效，请重新登录。')
  }
  if (status === 429) return new AuthError('rate_limited', '操作过于频繁，请稍后重试。')
  if (status >= 500) return new AuthError('server_error', '认证中心暂时不可用，请稍后重试。')
  return new AuthError('request_failed', '认证请求未成功，请检查应用配置及填写资料。')
}
function createAuth(wx, issuer) {
  // Trust a fixed issuer. The only accepted discovered endpoints are this
  // deployment's own HTTPS endpoints. Do not send credentials to arbitrary URLs.
  if (typeof issuer !== 'string' || !/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?\/oidc$/.test(issuer)) {
    throw new AuthError('configuration', '认证中心必须配置为 HTTPS OIDC Issuer。')
  }
  const origin = issuer.slice(0, -5)
  let metadata = null
  const request = (url, options = {}) => new Promise((resolve, reject) => {
    wx.request({
      url, method: options.method || 'GET', data: options.data,
      header: { Accept: 'application/json', ...(options.header || {}) },
      timeout: 15000, enableCache: false,
      success: res => resolve(res),
      fail: () => reject(new AuthError('network', '无法连接认证中心，请检查网络、HTTPS 证书及小程序 request 合法域名。')),
    })
  })
  async function discover() {
    if (metadata) return metadata
    const res = await request(issuer + '/.well-known/openid-configuration')
    if (res.statusCode !== 200) throw safeError(res.data, res.statusCode)
    const d = res.data
    if (!d || d.issuer !== issuer || d.token_endpoint !== issuer + '/token' ||
        d.userinfo_endpoint !== issuer + '/me' ||
        !Array.isArray(d.grant_types_supported) || !d.grant_types_supported.includes(GRANT)) {
      throw new AuthError('configuration', '认证中心 Discovery 与预期不一致，或尚未支持小程序授权协议。')
    }
    metadata = { token: d.token_endpoint, userinfo: d.userinfo_endpoint }
    return metadata
  }
  function freshCode() {
    return new Promise((resolve, reject) => {
      wx.login({
        timeout: 10000,
        success: res => typeof res.code === 'string' && res.code.length && res.code.length <= 512
          ? resolve(res.code)
          : reject(new AuthError('wechat_login', '微信未返回有效登录凭证，请确认使用实际 AppID 并重新登录。')),
        fail: () => reject(new AuthError('wechat_login', '微信登录失败，请确认小程序 AppID 及开发者权限。')),
      })
    })
  }
  function randomNonce() {
    return new Promise((resolve, reject) => {
      if (typeof wx.getRandomValues !== 'function') {
        reject(new AuthError('sdk', '当前基础库不支持安全随机数，请升级微信及开发者工具。'))
        return
      }
      wx.getRandomValues({
        length: 32,
        success: res => {
          try {
            const bytes = new Uint8Array(res.randomValues)
            if (bytes.length !== 32) throw Error('invalid nonce')
            resolve(Array.from(bytes, v => ('0' + v.toString(16)).slice(-2)).join(''))
          } catch (_) { reject(new AuthError('sdk', '安全随机数获取失败。')) }
        },
        fail: () => reject(new AuthError('sdk', '安全随机数获取失败。')),
      })
    })
  }
  function validateToken(token) {
    if (!token || !TOKEN.test(token.access_token || '') ||
        String(token.token_type || '').toLowerCase() !== 'bearer' ||
        !Number.isInteger(token.expires_in) || token.expires_in <= 0 ||
        typeof token.id_token !== 'string' || token.id_token.split('.').length !== 3) {
      throw new AuthError('protocol', '令牌响应格式异常。')
    }
  }
  async function userinfo(session) {
    if (!session || Date.now() >= session.expiresAt) throw new AuthError('session_expired', '登录会话已过期，请重新免登。')
    const d = await discover()
    const res = await request(d.userinfo, {header:{ Authorization: 'Bearer ' + session.accessToken }})
    if (res.statusCode !== 200) throw safeError(res.data, res.statusCode)
    if (!res.data || typeof res.data.sub !== 'string' || !SUBJECT.test(res.data.sub)) {
      throw new AuthError('protocol', 'UserInfo 未返回有效的统一人员 ID。')
    }
    // UserInfo over trusted HTTPS is the identity source. The demo does not
    // decode/use the unverified ID token as proof of identity.
    if (session.sub && session.sub !== res.data.sub) throw new AuthError('protocol', '统一人员身份不一致，请重新登录。')
    return res.data
  }
  async function logout(session) {
    if (!session) return
    const res = await request(origin + '/api/v1/me/logout', {
      method:'POST', header:{ Authorization:'Bearer ' + session.accessToken, 'Content-Type':'application/json' }, data:{}
    })
    if (res.statusCode !== 200 || !res.data || res.data.code !== 0) throw safeError(res.data, res.statusCode)
  }
  async function login(clientId, registration, credentials={}) {
    const id = requireClientId(clientId)
    const d = await discover()
    const nonce = await randomNonce()
    const code = await freshCode() // Every attempt, including registration, uses a new code.
    const params = {grant_type: GRANT, client_id:id, wechat_code:code, nonce}
    if (registration !== undefined) params.registration = JSON.stringify(registration)
    if (credentials.phoneCode) params.phone_code=credentials.phoneCode
    if (credentials.bindUsername) {params.bind_username=credentials.bindUsername;params.bind_password=credentials.bindPassword}
    if (credentials.newPassword) params.new_password=credentials.newPassword
    if (credentials.expectedSub) params.expected_sub=credentials.expectedSub
    const res = await request(d.token,{method:'POST',header:{'Content-Type':'application/x-www-form-urlencoded'},data:form(params)})
    if (res.statusCode !== 200) throw safeError(res.data,res.statusCode)
    const t = res.data
    validateToken(t)
    const session = {accessToken:t.access_token, expiresAt:Date.now()+t.expires_in*1000, clientId:id}
    try {
      const profile = await userinfo(session)
      session.sub = profile.sub
      return {session, profile, expiresIn:t.expires_in, receivedIdToken:true}
    } catch (error) {
      // Revoke an issued but unusable session where possible.
      await logout(session).catch(() => {})
      throw error
    }
  }
  return {discover, login, userinfo, logout}
}
module.exports = {createAuth, requireClientId, AuthError, GRANT}
