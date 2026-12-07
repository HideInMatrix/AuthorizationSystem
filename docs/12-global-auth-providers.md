# 全局登录提供方与应用关联

## 管理规则

超级管理员在「认证管理」中新增、编辑、启用、停用、删除全局提供方。支持微信网页、微信小程序、企业微信（扫码及工作台免登共用），每个渠道可建立多个全局实例；一个实例可被多个独立业务应用复用。应用管理的认证接入只关联或解除已启用的提供方，不再提交平台密钥。为保持原有按 kind 发起登录的接口兼容，每个应用同一渠道最多关联一个实例，切换实例时先解除原关联。用户名密码认证遵循统一账号规则及应用渠道策略；内置认证中心固定开启密码登录和 SSO。

v0.1.11 起超级管理员可在原提供方上修改名称、登录渠道 kind、AppID/CorpID、AgentID、启用状态及 Secret，保留提供方 ID 与所有应用关联。平台标识变更必须明确确认，变更渠道或 AppID/CorpID 必须提交对应的新 Secret；仅纠正 AgentID 时可留空保留原 Secret，但需核对密钥属于实际应用。服务端事务内校验关联应用是否存在同渠道冲突；标识变更清除受影响应用中由原渠道产生的自动授权，撤销关联应用的协议凭证，保留人员档案、原身份命名空间及人工允许/禁止规则，不自动迁移身份。用户重新认证；业务系统自行管理的本地会话不自动销毁。单独修改名称、状态、Secret 保持原有行为。平台 Secret 使用 AES-GCM 加密保存，列表和应用详情不返回密钥或密文；仅超级管理员可通过独立接口主动查看明文，每次查看记录审计（不记录密钥），响应禁止缓存，前端默认隐藏、30 秒后或切换标签页时隐藏，轮换协议存储加密密钥时覆盖新表。提供方仍被应用关联时禁止删除。

停用提供方影响全部关联应用的新外部认证；解除关联只影响当前应用。已签发凭证、SSO 和已绑定人员身份不自动删除，应用准入和会话撤销规则仍独立执行。扫码/H5 回调状态绑定提供方 ID、关联时间、配置更新时间和密文摘要；配置改变后原在途请求不得继续使用。用户中心不自动识别 UA。外部身份仍按平台实际命名空间（企业微信 CorpID + UserID，微信 AppID + OpenID）唯一标识，不因提供方 ID 或业务应用变化而重复生成。实际平台凭证与可信域名需正式环境验证。

## 数据及升级

- auth_provider：雪花 ID、名称、kind、平台 app_id、agent_id、加密 secret_cipher、enabled、创建/更新时间。
- application_auth_provider：app_id + provider_id 复合主键，外键关联应用和提供方。
- 平台凭证仅存于全局 auth_provider，application_auth_provider 保存应用关联。旧 providers_cipher 列已在当前迁移中移除，不导入旧配置；Client ID、Client Secret 和 login_identity 不变。

## 接口

所有下列管理接口仅超级管理员可用，保持 HTTP 200 + VO。
- GET /api/v1/admin/auth-providers：全局列表，含关联应用 ID。
- POST /api/v1/admin/auth-providers：name、kind、appId、agentId（企微）、secret。
- POST /api/v1/admin/auth-providers/{id}/secret：主动查看平台 Secret，返回 {secret}；审计 action=auth_provider.secret.reveal。
- PATCH /api/v1/admin/auth-providers/{id}：name、enabled、kind、appId、agentId、secret、confirmReconfigure（按需提交，非企业微信 agentId 为 null）。平台标识实际变更需 confirmReconfigure=true；登录渠道或 AppID/CorpID 变更需提交 Secret。
- DELETE /api/v1/admin/auth-providers/{id}：仅停用且未关联时允许。
- PUT /api/v1/admin/applications/{id}/auth-providers/{provider}：{allowed:true/false}。
- 应用详情 externalProviders 返回关联实例的公开配置，不含 Secret。
- 删除旧 PUT /api/v1/admin/applications/{id}/external/{kind} 管理接口。第三方业务认证、OIDC、企微工作台及小程序协议参数不变。

## 验证

当前配置与渠道隔离、共享关联、停用、Secret 查看审计、密钥轮换、浏览器配置及 HTTPS 模拟平台认证均纳入回归。真实微信和企业微信平台仍需真机联调。

## 渠道策略

全局提供方仅负责平台凭证与身份验证；应用登录、注册及自动授权渠道独立配置，企业微信扫码和工作台可分别控制。参见 [多环境登录](13-multi-channel-login.md)。新应用持久化明确策略；缺失或无效策略拒绝认证，不兼容旧规则。

## 内置认证中心应用

认证中心自身也使用 Application 与 ApplicationAuthProvider，不直接枚举全局提供方作为登录入口。超级管理员通过「应用 → 统一认证中心」关联支持中心登录入口的提供方，再独立保存登录渠道。创建或启用全局提供方、给其他业务应用关联提供方，均不会改变认证中心登录选项。仅关联但未启用渠道也不会展示入口。解除关联、停用提供方或关闭渠道会拒绝新认证及尚未完成的回调和密码初始化；不主动注销当前管理会话。内置应用仅允许具有已实现中心登录入口的提供方，业务注册/准入和应用 API 授权不适用。真实平台 HTTPS 回调仍需配置并联调。
