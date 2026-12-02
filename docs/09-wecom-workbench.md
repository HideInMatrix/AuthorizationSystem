# 企业微信工作台免登接入

以 micromatrix-crm 已有 workbench/start、workbench/callback 及 exchangeOAuthLoginCode 的身份认证流程为参考。不检测 UA，不依赖用户中心登录页面，不修改 CRM。用户中心负责平台凭证校验及统一认证、应用准入和会话；第三方应用负责页面、跳转、回调、浏览器会话及业务权限。

## 配置

在用户中心登记机密应用，在 OIDC 回调地址中精确登记第三方应用的 HTTPS 企业微信回调 URI。在认证管理新建企业微信（扫码 / 工作台免登）提供方，配置 CorpID（appId）、AgentID、Secret，再在该应用的认证接入中关联；与扫码共用 wecom_web 配置，无新表。企业微信自建应用的可信域名须允许实际回调域名，服务端需满足平台可信 IP 等配置要求。企业微信成员须有经独立可信流程验证的统一登录绑定（provider=wecom、namespace=CorpID、subject=平台 UserID）。已绑定成员直接免登；未绑定返回 identity_not_bound，不凭手机号、姓名或 CRM UserID 自动认领，不自动建立人员档案。CRM 的现有映射尚未迁移。

## 第三方后端调用

1. 使用 Client ID/Client Secret 通过 discovery 指示的 token_endpoint 获取 client_credentials 访问令牌。
2. 第三方后端为本次登录生成密码学安全随机 nonce（16–128 位 base64url 字符），使用应用令牌请求：

```http
POST /api/v1/auth/wecom/workbench/start
Authorization: Bearer <application_access_token>
Content-Type: application/json

{"redirectUri":"https://crm.example.com/wecom/callback","nonce":"<random_nonce>"}
```

成功 HTTP 200，返回 VO，code=0，data 中包含 authorizationUrl、state、expiresIn（600 秒）。authorizationUrl 为 https://open.weixin.qq.com/connect/oauth2/authorize，参数 appid、agentid、redirect_uri、response_type=code、scope=snsapi_base、state，结尾 #wechat_redirect。第三方后端将 state、nonce 与本次浏览器会话绑定（例如 HttpOnly、Secure、SameSite=Lax Cookie 对应服务端临时记录），然后 302 跳转授权地址。不得把客户端 Secret 放在浏览器中。

3. 企业微信将 code、state 返回第三方应用登记的 HTTPS 回调地址。第三方后端先验证 state 与本次浏览器会话一致，再使用相同应用 Client Secret Basic 认证交换凭证：

```http
POST /oidc/token
Authorization: Basic <base64(client_id:client_secret)>
Content-Type: application/x-www-form-urlencoded

grant_type=urn:authsys:grant-type:wecom-workbench-code
&wecom_code=<企业微信code>
&wecom_state=<回调state>
&nonce=<步骤2保存的nonce>
```

实际请求使用 URLSearchParams 或等价表单编码。该 grant 是项目扩展授权，不是 OIDC 标准授权码 grant。注册的机密应用且启用企业微信配置才支持。state 绑定应用、nonce、精确回调地址和授权配置，10 分钟有效，原子一次性消费；重复 code 拒绝。交换阶段调用企业微信 gettoken 和 auth/getuserinfo，拒绝访客 OpenID。仅认证已绑定且状态正常、具有应用准入的人员，不自动同步企业微信资料。

4. 成功返回 access_token、token_type、expires_in、scope、id_token。第三方后端使用成熟 JOSE/OIDC 库验证 ID Token 的签名、iss、aud、exp、nonce，只保存其 sub 作为统一人员标识并建立本应用会话。需要人员最新信息时使用具有相应接口/字段权限的令牌 GET /api/v1/persons/{sub}。访问令牌仍受应用准入、API 权限及会话撤销实时校验。应用可以通过自己的页面展示错误、重新发起授权。用户中心不自动选择免登或弹出登录页。Token 错误沿用 OAuth invalid_grant、access_denied 等，失败后重新开始流程，禁止重用 code。第三方自行管理业务会话，重新认证时获取新的平台 code，见 [认证与业务会话边界](11-token-lifecycle.md)。

## 验证

pnpm test:oidc 覆盖真实 start HTTP、精确授权 URL、未认证、非法回调、nonce 不一致、state/code 重放、已绑定/未绑定成员、应用拒绝、UserInfo 唯一 sub、以 sub 查人员、退出后令牌失效及既有密码、小程序、SSO 回归。仅模拟平台 code 交换，未实际访问企业微信或进行真机联调。pnpm test:openapi 校验路径及契约。无需数据库迁移。正式接入需真实平台配置、HTTPS 回调、可信成员绑定和 CRM 接入改造。
