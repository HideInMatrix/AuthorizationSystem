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

## 授权中心托管工作台免登（v0.1.3，v0.2.2 起为可选兼容入口）

自 v0.2.2 起推荐直接发起标准 OIDC 工作台登录，见本文末尾。以下章节保留既有托管接入方式；配置发起地址是托管跳转的条件，不再是工作台认证的条件。

以上业务后端主动调用的扩展授权保持兼容。新增托管模式使用标准 OAuth/OIDC authorization_code，不要求业务应用直接获取企业微信凭证、调用平台接口或使用扩展 grant。

### 管理端配置

1. 在认证管理创建企业微信自建应用提供方（CorpID、AgentID、Secret），绑定已启用的业务应用。
2. 应用管理 → 认证接入：设置机密客户端并精确登记 HTTPS 回调地址，例如 https://demo.example.com/callback。在应用凭证区主动查看 Client Secret，安全保存于服务端。
3. 在企业微信工作台免登区填写业务应用 HTTPS 登录发起地址，例如 https://demo.example.com/auth/wecom/start，与至少一个已登记 HTTPS 回调同源。留空即关闭托管入口。保存后生成 https://auth.example.com/oidc/wecom/workbench/entry?client_id=应用ID，复制到企业微信自建应用的主页 URL。
4. 企业微信网页授权可信域名须覆盖授权中心实际域名；自建应用可见范围、可信 IP 等依平台后台设置。托管回调在授权中心 /oidc/interaction/{uid}/workbench 路径；业务回调只接收授权中心的标准 OIDC 响应。v0.1.6 起首次未绑定时直接在授权中心手机页面验证已有统一账号并确认绑定；不需要另行电脑扫码。v0.1.7 起开放注册的应用允许已验证未绑定人员自主注册新账号，不自动认领已有人员。对应用设置准入和必要字段权限。

### 开发者交互

- GET /oidc/wecom/workbench/entry?client_id=应用ID 只接受登记的应用 ID，拒绝任意 redirect_uri、target 等跳转参数。向已登记业务登录发起地址 303 跳转，携带 iss、client_id（不含 Secret、平台 code 或身份令牌）。
- 业务登录发起地址校验 iss、client_id 与自身固定配置一致，为当前浏览器生成 state、nonce、PKCE verifier，服务端保存并使用 HttpOnly/Secure/SameSite=Lax 临时 Cookie 绑定。跳转发现文档中的 authorization_endpoint，标准 code 参数之外增加 prompt=login、authsys_workbench=1，使用 S256、openid profile、精确登记的 redirect_uri。即使已有授权中心 SSO 也必须重新取得当前企业微信成员的身份。
- 授权中心使用原 OIDC interaction 和 Cookie，自动发起 snsapi_base 静默授权。Redis 保存与 interaction、应用、回调、提供方配置绑定的一次性 state，10 分钟有效；同一 interaction 只允许一个有效回调。校验后调用企业微信 gettoken/auth/getuserinfo，确认统一账号及应用准入，通过 oidc-provider 完成登录和授权码签发。已验证但未绑定时保留原 interaction，使用加密、限时且与浏览器绑定的 Redis 身份证明继续展示中心绑定页；验证已有账号且准入通过后保存绑定并签发授权码；开放注册时也可选择注册新人员和账号，原子创建活跃账号及身份绑定，准入通过后继续原交互。平台认证失败、停用或准入拒绝在中心提示，不签发凭证，不降级至纯密码或已有 SSO。
- 业务回调校验当前浏览器 state，用 Client Secret Basic + PKCE verifier 向 token_endpoint 交换一次性标准授权码（90 秒），验证 ID Token 签名、issuer、audience、nonce 和有效期，以 sub 识别统一人员；调用 UserInfo 或已授权 API。Access Token/ID Token 不放入跳转 URL。业务应用独立管理业务会话和业务权限。
- 业务页面目标由业务应用自己选择并绑定在自身 state 记录中，不能通过授权中心入口传入任意外部跳转目标。
- 工作台登录成功使用现有 SSO 会话机制；若浏览器原有其他用户的 SSO，标准 provider 会先完成原会话切换流程。业务应用不要假设原有会话用户就是当前企微成员。

### 参考应用

examples/workbench-client 为独立部署的机密客户端，使用 openid-client 验证标准授权响应、ID Token 和 UserInfo，服务端保存 Access Token，网页只展示人员 sub 和已授权 UserInfo。提供企业微信专用首次绑定入口（authsys_bind=wecom，prompt=login，S256、state、nonce），首屏仅展示应用名称与授权按钮，不允许直接用密码登录。普通 OIDC 不带该参数，仍保持兼容。只读测试，不访问中心数据库，不管理业务数据。部署见该目录 README。示例采用内存会话，单实例演示，重启失效，不作为生产业务会话存储方案。

配置使用现有 application.auth_config JSON 字段，不新增数据库表或迁移。已有应用默认未启用托管入口。老版主动调用接口与普通 OIDC 保持兼容。HTTPS 集成测试使用真实独立业务服务和签名验证，模拟企业微信 code 交换；真实平台、企业微信客户端及部署域名须线上验证。额外验证浏览器已有不同人员的 SSO 时切换至经企微校验的人员；协议适配器按令牌模型撤销旧 grant，避免误删账号切换中的 Interaction。

同域名测试部署：参考应用支持 `APP_BASE_PATH=/workbench-demo`，将业务登录入口、回调、首页及退出路径统一置于该前缀，代理必须保留原始路径。授权中心 issuer 不变。同源不是安全隔离边界，仅建议受信任的演示应用使用；生产第三方应用仍应使用独立 Origin。

### v0.1.6 凭证管理

新登记应用默认机密客户端，事务内自动生成加密 Client Secret；显式选择公开客户端不生成密钥。现有配置、身份绑定不自动轮换。超级管理员使用 POST /api/v1/admin/applications/{id}/secret 主动查看，POST /api/v1/admin/applications/{id}/secret/rotate（confirmName 为完整应用名称）独立轮换。查看、轮换均审计且响应 no-store。PUT /api/v1/admin/applications/{id}/oidc 保留原机密密钥；变更回调或类型撤销旧协议记录，切换公开类型清除密钥。clientSecret 返回值仅在本次首次生成时非空；正常保存后用查看接口读取。第三方应用自身会话与自包含 ID Token 不由中心远程销毁。无需迁移。

### v0.1.7 首次自主注册

工作台静默认证与电脑扫码专用入口共用授权中心注册页。仅在第三方身份验证后、应用开放注册且必填字段具有写权限时显示注册入口。注册事务原子创建人员、启用账号和唯一登录身份，默认沿用无密码的第三方登录账号模型；不认领匹配的已有档案。应用准入独立：认证后访问可自动回跳，自动授权策略（v0.1.8）在可信认证/注册后自动加入，指定授权则在中心提示注册成功并等待管理员授权，后续不重复注册。关闭注册或配置变更后提交须拒绝；保留已有账号绑定及普通登录。

### v0.1.8 自动授权与注册来源

新应用默认 auto（自动授权），已有应用升级保持原 accessPolicy。企业微信工作台/扫码、微信网页/小程序经本应用关联的启用提供方真实验证并绑定后自动生成独立人员应用授权；用户凭密码、旧 SSO 或转发链接不能替代关联渠道的首次验证。开放注册且无任何关联第三方提供方的普通应用支持中心密码注册；注册为新人员，不将用户填写的姓名、手机号等视作已验证身份。已有账号在无第三方渠道的自动授权应用中可凭密码或有效统一 SSO 自动加入。指定授权仍只允许人工/组织授权；认证后访问允许所有状态正常的账号。

个人 deny 优先于组织、自动和认证后访问，恢复默认按现有策略重新计算；自动授权记录与人工例外分离，不重复生成。切换离开 auto 清除该应用自动授权记录（历史审计保留）。停用账号/人员/应用拒绝访问。删除应用清除自动授权，保留人员/账号创建来源。自动授权是中心的持久成员关系，并不等于实时同步企业微信应用可见范围；平台可见范围变化仍需平台认证/后续同步或中心管理员禁止。业务端自行维护的本地会话不由中心远程销毁。

人员档案、统一账号支持按首次注册应用、注册渠道、时间和状态筛选；人员创建来源和账号首次注册来源独立保留。应用授权人员分页查询及人员详情应用授权支持查看授权来源、时间、准入状态，直接禁止/恢复默认。历史账号使用原 created_app_id，新增 registration_method 为空时展示未记录，不猜测。删除应用后仍能从历史来源查询其保留名称与 ID。新增迁移见部署文档，先备份后显式迁移。

## v0.2.1 多渠道接入

工作台与标准 PC 登录、注册、自动授权渠道独立配置，关联提供方不再决定显式策略。参考 [多环境登录与独立渠道策略](13-multi-channel-login.md)，工作台入口与原回调保持兼容。


## v0.2.2：业务应用主动发起工作台免登（推荐）

在企业微信应用主页直接填写业务应用自己的 HTTPS 登录入口，例如 `https://demo.example.com/auth/wecom/start`。中心只需登记应用机密客户端、精确 HTTPS 回调地址、启用工作台渠道并关联企业微信提供方。无需登记业务登录发起地址；中心也不要求业务入口与回调同源（各回调仍必须逐一精确登记）。业务入口必须能安全保存并校验当前浏览器的认证状态。

业务应用创建一次性的 state、nonce、PKCE verifier 和 S256 challenge，保存服务端状态、绑定当前浏览器，再跳转至 discovery 的 authorization_endpoint。示例参数（由服务端生成，不使用固定随机值）：

```
client_id=<已登记 Client ID>
response_type=code
redirect_uri=<精确登记的 HTTPS 回调>
scope=openid profile
state=<随机 state>
nonce=<随机 nonce>
code_challenge=<S256 challenge>
code_challenge_method=S256
prompt=login
authsys_workbench=1
```

中心仍通过 snsapi_base 和中心自己的平台回调验证当前企微成员；已有 SSO 不替代平台认证。中心完成统一人员识别、注册或绑定、应用准入校验，再向精确登记的业务回调签发一次性 OIDC code。业务后端校验 state、以 PKCE verifier 和 Client Secret Basic 交换令牌、验证 ID Token、获取 UserInfo，以 sub 建立独立业务会话。中心不接收业务页面跳转目标，不将 Token 放入 URL。认证失败不得降级为密码或旧 SSO。

`GET /api/v1/admin/applications/:id` 新增 `workbenchDirect` 表示协议配置是否就绪，原 `workbench` 仅表示可选中心托管跳转配置。清除 `workbenchLoginUri` 仅关闭旧中心入口，不影响主动免登或已经开始的认证。实际渠道、提供方、客户端类型、回调等安全配置的校验与原撤销规则仍生效。

旧中心托管 URL 保持兼容；如切换为直接入口，先在企业微信后台更新应用主页，再按需清除托管配置。旧业务端扩展 grant 接口及普通 OIDC 不变。本版无需数据库迁移、重新登记应用或轮换密钥。真实企微可信域名、可见范围、出口 IP 及真机测试仍需按实际部署验证。
