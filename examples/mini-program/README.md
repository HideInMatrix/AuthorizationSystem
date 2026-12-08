# 原生微信小程序认证测试 Demo（v0.2.6）

独立原生小程序工程，WXML / WXSS / JavaScript，无 npm、额外后端或 Docker 镜像。所有业务身份以认证中心签发的统一人员 ID（OIDC sub）为准，不在小程序中保存平台 Secret、OpenID、UnionID 或 session_key。

## 配置与导入

1. 升级中心至 v0.2.6，完成新增开放平台标识列迁移。认证管理启用微信小程序提供方，填写真实 AppID / Secret。
2. 应用管理登记独立公开客户端（public），精确回调留空，关联提供方。按业务需要配置登录、注册、自动授权和应用准入。开放注册测试建议启用三项微信小程序渠道并选择自动授权。
3. 字段权限按需授权。邮箱不再默认必填，姓名等必填字段仍由基础配置决定；授权手机号可建立密码登录别名，若允许写入 mobile，注册时同时写入资料。若系统配置了其他必填字段，需要扩展 Demo 表单。
4. 微信公众平台配置 request 合法域名 https://crm.shenquanedu.com（或实际 HTTPS 域名），并确认开发账号权限及手机号授权接口资质。不要关闭域名校验。实际同一微信开放平台下的提供方才填写相同开放平台标识，留空表示仅用 OpenID。
5. 微信开发者工具导入 examples/mini-program，选择实际小程序 AppID。project.config.json 中 touristappid 只是占位值，不可用于真实登录。项目个人配置已忽略，不将 Secret 写入工程。
6. 首页填写认证中心生成的十进制 Client ID（字符串，不是微信 AppID）；默认 issuer 为 https://crm.shenquanedu.com/oidc。保存后自动发起免登。

## 测试流程

- 免登：每次用 wx.login 和 wx.getRandomValues 获取新 code / 安全 nonce。已绑定身份返回原 sub。未绑定且开放注册返回 registration_required。
- 新用户：填写管理员必填字段，选择「授权手机号并注册」或「仅以微信身份注册」。手机号按钮 open-type=getPhoneNumber 返回独立短期 code，中心从平台交换并核对 AppID 水印，不接受用户直接提交号码作为登录证明。可以同时设置至少 12 字符的个人密码；若需要密码登录须提供有效登录标识（已验证手机号或邮箱），否则仍可凭微信身份进入。
- 已有账号：选择「我已有账号」，输入已有邮箱/含国家码的已验证手机号和个人密码，中心同时验证新微信 code。禁止仅凭手机号、邮箱匹配认领或自动合并人员。号码冲突返回 account_binding_required。
- 同一开放平台：已验证 UnionID 可关联新 OpenID，返回同一 sub；不同平台即使 UnionID 字符串相同仍隔离。没有 UnionID 时按 AppID + OpenID，已有身份冲突不自动合并。
- 登录后：可以授权手机号、设置尚未设置的个人密码（不覆盖已有个人密码，不允许共享默认密码），使用新鲜微信 code 与 expected_sub 核对当前人员。手机密码登录使用国际格式，例如 +8613800000000。已验证手机号作为登录标识；普通资料手机号的写入与读取仍受权限控制。
- UserInfo：凭 Access Token 读取授权字段和 sub。Demo 不显示或持久保存令牌、code、nonce 和密码，不使用未经验证的 ID Token 声明；可信 HTTPS UserInfo 是本测试的身份来源。生产应用使用 ID Token 时须完整验证签名、issuer、audience、nonce、exp。
- 退出：调用 POST /api/v1/me/logout 撤销当前会话。网络失败只清理本地状态，不声称远端撤销成功。重新免登应取得同一 sub，应用准入仍独立判断。

## 扩展 OAuth 协议

POST /oidc/token，application/x-www-form-urlencoded：

| 参数 | 说明 |
| --- | --- |
| grant_type | urn:authsys:grant-type:wechat-mini-code |
| client_id | 中心公开客户端 ID |
| wechat_code | 每次重新 wx.login 获得的 code |
| nonce | 16–128 位安全随机字符串 |
| registration | 可选，首次注册资料 JSON 字符串；包含 extraFields 时必须携带 expectedFields（从应用字段配置获取的 fieldRevision） |
| phone_code | 可选，getPhoneNumber 返回的新 code |
| bind_username / bind_password | 可选，验证已有个人密码并绑定当前微信；不能与 registration/new_password 同时提交 |
| new_password | 可选，首次设置个人密码；必须有登录标识 |
| expected_sub | 已登录后补充手机号或设置个人密码时核对当前人员，不作为身份凭证 |

错误标识：invalid_grant / registration_required、account_binding_required、identity_conflict、binding_credentials_invalid、initial_password_reuse、login_identifier_required；应用无准入权限返回 access_denied。重新尝试须获取新 code（手机号 code 也不可重用）。

Discovery: GET /oidc/.well-known/openid-configuration；UserInfo: GET /oidc/me；注销: POST /api/v1/me/logout。该 grant 是项目自定义协议，而非微信官方 grant。

## 安全边界与验收

手机号是可变更的登录别名，不是人员主键；不能单独登录，不能以相同手机号自动认领其他账号。更换/回收号码需管理员核验后解除旧手机号绑定、再由用户重新授权。手机号作为登录标识保存在凭证表（如既有邮箱登录名），资料字段仍用人员加密机制；业务应用不可读取原始 OpenID/UnionID 绑定。邮箱资料未验证所有权；本版不提供短信 OTP 或邮箱验证码。只有在确实属于同一微信开放平台且平台返回 UnionID 时才能自动关联不同微信应用；无法确认时使用已有账号密码绑定。没有个人密码且无法通过现有登录方式完成核验的人员须由管理员协助。

实际 HTTPS 测试通过（微信上游 API 及 wx API 模拟）：邮箱可空注册、同 AppID/不同 AppID 的同平台 UnionID、不同平台隔离、授权手机号/密码 PC 登录相同 sub、手机号冲突、错误密码、共享初始密码拒绝、phone code 重放、错误水印、身份冲突、独立准入、UserInfo 和退出。尚未在实际微信开发者工具编译或使用真实微信 AppID 真机验收，不上传到微信平台。
