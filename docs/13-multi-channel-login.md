# 多环境登录与独立渠道策略（v0.2.1 起，v0.2.2 简化工作台入口）

## 1. 应用、身份与环境

一个业务应用可以通过 PC、企业微信工作台等入口进入；共用可信业务后端时继续使用同一机密 OIDC Client ID、Secret 和人员 sub。允许登记多个精确回调 URL。客户端分别建立自身会话、保存 state/nonce/PKCE verifier 和安全的本地返回路径；不得通过未登记的 redirect_uri 或任意 target 跳转。开发、测试、生产若有不同信任边界，应登记独立客户端/应用，不共享生产 Secret。本版不改变单应用单 OIDC 客户端的数据结构；公开 SPA / 原生客户端不得持有机密客户端 Secret。

## 2. 管理端配置

应用管理 → 登记应用或认证接入 → 登录、注册与自动授权渠道。每列独立，注册/自动授权必须是已允许登录的渠道子集。SSO 不注册新人员。第三方仍需关联全局提供方并启用，满足 HTTPS 及客户端类型。注册总开关和邮箱、必填字段写权限继续生效。应用准入总策略指定授权、自动授权、认证后访问继续生效。

推荐企业内部 CRM 配置：

| 渠道 | 登录 | 注册 | 自动授权 |
| --- | --- | --- | --- |
| password 邮箱密码 | 是 | 否 | 否 |
| wecom_web PC 企业微信扫码 | 是 | 是（按需要） | 是 |
| wecom_workbench 企业微信工作台 | 是 | 是 | 是 |
| sso 统一会话 | 是（按需要） | 不适用 | 否 |
| wechat_web / wechat_mini | 按需要 | 按需要 | 按需要 |

先由企业微信证明员工身份并自动加入应用；已有授权人员可以随后用邮箱密码或其他已启用渠道登录。若开放密码注册但不允许密码自动授权，用户可创建统一人员账号，但须经其他有效准入规则才能进入。开启 password / sso 自动授权可能允许非企业微信员工自动加入，管理员需按实际业务边界选择。SSO 登录开启时接受已有统一会话；SSO 自动授权另行控制。关闭 SSO 时，已有会话也须重新交互登录，prompt=none 不能绕过。已有人工、组织、自动授权共享于各渠道，个人 deny 优先。

API 在 POST /api/v1/admin/applications 或 PATCH /api/v1/admin/applications/:id 中传入：

```json
{
  "channelPolicy": {
    "login": ["password", "wecom_web", "wecom_workbench", "sso"],
    "registration": ["wecom_web", "wecom_workbench"],
    "autoGrant": ["wecom_web", "wecom_workbench"]
  }
}
```

GET 应用详情返回 channels.policy（有效配置）、channels.explicit（是否显式保存）、channels.available（系统内置或已关联且启用提供方）。available 不代表环境、协议或域名已满足。旧应用和未提供 channelPolicy 的兼容 API 调用维持旧规则：密码与 SSO 可登录，未关联第三方时允许密码注册及密码/SSO 自动加入，关联后仅对应第三方注册/自动加入。管理后台新建应用会提交显式策略；关联提供方不改变已保存的策略。保存独立策略若发生变化则撤销本应用协议记录及现有中心令牌，保留既有应用成员资格、人工/组织权限、Client Secret 和其他应用会话。关闭自动授权渠道仅限制未来加入；切换离开 auto 会清除自动授权记录。第三方平台标识变更仍撤销对应渠道自动授权，包括工作台。业务端自管会话和离线 ID Token 无法远程直接擦除，应用应按协议校验与令牌期限管理。

## 3. PC 普通登录

由业务系统后端发起标准 authorization code + PKCE (S256) 请求，带 client_id、精确 redirect_uri、response_type=code、scope=openid profile、随机 state、nonce、code_challenge、code_challenge_method=S256；不带 authsys_workbench 或 authsys_bind。可通过标准 prompt=login 强制重新认证。认证中心展示允许的方式、注册和首次设置密码；完成后回到业务回调，由业务后端验证 state、nonce、签名、iss、aud、exp 并以 code 和 verifier 交换令牌；按 sub 查询 UserInfo，建立业务会话。业务角色与功能权限由业务系统管理，不由登录入口或 UserInfo 自行推断。

## 4. 企业微信工作台

在企业微信应用主页直接填写业务应用自己的工作台入口（例如 https://demo.example.com/auth/wecom/start）。业务后端发起标准 OIDC 请求并增加 prompt=login、authsys_workbench=1，无需在中心登记登录发起地址。中心必须使用 HTTPS，应用必须启用机密客户端、工作台登录渠道、关联有效企业微信提供方，并登记精确 HTTPS 回调。应用详情 workbenchDirect 表示中心的协议配置是否满足，不代表平台真机测试通过。每次从工作台进入都重新验证企业微信当前成员，不因已有 SSO 会话绕过平台验证。工作台和扫码使用相同全局企业微信提供方与身份命名空间，但可分别禁用，显式策略下注册/自动授权记录区分 wecom_workbench 与 wecom_web。旧记录不回填。

## 5. 已绑定身份首次设置密码

普通中心登录页提供首次设置密码入口，或者业务后端可额外传入 authsys_setup_password=1、prompt=login、S256、随机 state 和 nonce，发起专用认证交互（HTTPS；不能和工作台或首次绑定标志合用）。必须同时允许密码和一种已配置的网页/PC 扫码渠道。中心重新交换平台授权码，匹配已绑定人员，校验应用准入，才展示首次密码设置表单。表单受交互会话、短期服务端状态、一次性 CSRF、提供方配置标记及限流保护，事务内再次校验人员、绑定及未设置密码。不能通过业务 bearer token 设置密码；不能重置已有密码，也不凭邮箱自动认领他人。已有密码继续使用原修改密码接口或管理员重置流程。若缺少网页扫码渠道，需管理员设置初始密码。本版不提供邮箱验证码或密码找回。

## 6. 独立 Demo

同一个业务 Client ID / Secret / callback：
- /auth/pc 普通 PC 登录，允许 SSO（视策略）。
- /auth/wecom/start 业务工作台主动免登入口。
- /auth/login 保留企业微信首次绑定专用入口。
- /auth/password/setup 重新验证已绑定第三方身份后首次设置密码。

所有路径随 APP_BASE_PATH 变化。v0.2.3 仅保留业务主动发起的标准 OIDC 工作台入口，移除中心托管主页配置。企业微信应用主页填写业务应用的 /auth/wecom/start 完整 HTTPS 地址。升级中心与 Demo 镜像，回调、凭证、数据库结构不变；未完成的工作台认证请重新发起。平台真机验收仍需进行。

## 7. 首次第三方身份接入（v0.2.3）

已验证但尚未绑定的用户可选择注册新账号或绑定已有账号；两个入口均在首屏可见，展开所选表单即可操作。新用户填写邮箱及授权字段后创建新人员、自动绑定已验证身份，无需已有密码；已有人员档案不得凭相同邮箱自动认领。表单验证失败后展开对应选项并提示错误。注册是否可用取决于应用开放注册、该渠道允许注册、邮箱配置与必填字段写权限；不可用时保留明确原因，禁止提交注册。注册与自动授权独立，未取得应用访问权限时仍需管理员授权。

应用详情新增 registrationFields（ready、emailConfigured、missingWriteFields），用于后台检查注册字段配置；不代表平台认证或应用准入通过。认证接入页面使用同一规则列出缺少写权限的字段，并分别检查各注册渠道。所有身份验证、CSRF、提供方校验、应用准入与原事务规则保持不变。
