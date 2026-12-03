# 全局登录提供方与应用关联

## 管理规则

超级管理员在「认证管理」中新增、编辑、启用、停用、删除全局提供方。支持微信网页、微信小程序、企业微信（扫码及工作台免登共用），每个渠道可建立多个全局实例；一个实例可被多个独立业务应用复用。应用管理的认证接入只关联或解除已启用的提供方，不再提交平台密钥。为保持原有按 kind 发起登录的接口兼容，每个应用同一渠道最多关联一个实例，切换实例时先解除原关联。用户名密码认证仍遵循原有统一账号规则，不新增密码登录开关。

v0.1.11 起超级管理员可在原提供方上修改名称、登录渠道 kind、AppID/CorpID、AgentID、启用状态及 Secret，保留提供方 ID 与所有应用关联。平台标识变更必须明确确认，变更渠道或 AppID/CorpID 必须提交对应的新 Secret；仅纠正 AgentID 时可留空保留原 Secret，但需核对密钥属于实际应用。服务端事务内校验关联应用是否存在同渠道冲突；标识变更清除受影响应用中由原渠道产生的自动授权，撤销关联应用的协议凭证，保留人员档案、原身份命名空间及人工允许/禁止规则，不自动迁移身份。用户重新认证；业务系统自行管理的本地会话不自动销毁。单独修改名称、状态、Secret 保持原有行为。平台 Secret 使用 AES-GCM 加密保存，列表和应用详情不返回密钥或密文；仅超级管理员可通过独立接口主动查看明文，每次查看记录审计（不记录密钥），响应禁止缓存，前端默认隐藏、30 秒后或切换标签页时隐藏，轮换协议存储加密密钥时覆盖新表。提供方仍被应用关联时禁止删除。

停用提供方影响全部关联应用的新外部认证；解除关联只影响当前应用。已签发凭证、SSO 和已绑定人员身份不自动删除，应用准入和会话撤销规则仍独立执行。扫码/H5 回调状态绑定提供方 ID、关联时间、配置更新时间和密文摘要；配置改变后原在途请求不得继续使用。用户中心不自动识别 UA。外部身份仍按平台实际命名空间（企业微信 CorpID + UserID，微信 AppID + OpenID）唯一标识，不因提供方 ID 或业务应用变化而重复生成。实际平台凭证与可信域名需正式环境验证。

## 数据及升级

- auth_provider：雪花 ID、名称、kind、平台 app_id、agent_id、加密 secret_cipher、enabled、创建/更新时间。
- application_auth_provider：app_id + provider_id 复合主键，外键关联应用和提供方。
- 迁移 20261202T0310_global_auth_providers 新增两张表、索引及外键。旧 oidc_client_config.providers_cipher 暂保留，仅用于升级导入。启动阶段事务内解密旧配置、按提供方 ID 重新加密、生成关联，完全相同且启用的配置可复用，全部成功后清空原密文；失败回滚并阻止启动。不同密钥的旧配置不会自动合并。无旧配置时不执行导入。Client ID、Client Secret 和 login_identity 不变。

## 接口

所有下列管理接口仅超级管理员可用，保持 HTTP 200 + VO。
- GET /api/v1/admin/auth-providers：全局列表，含关联应用 ID。
- POST /api/v1/admin/auth-providers：name、kind、appId、agentId（企微）、secret。
- POST /api/v1/admin/auth-providers/{id}/secret：主动查看平台 Secret，返回 {secret}；审计 action=auth_provider.secret.reveal。
- PATCH /api/v1/admin/auth-providers/{id}：name、enabled、kind、appId、agentId、secret、confirmReconfigure（按需提交，非企业微信 agentId 为 null）。平台标识实际变更需 confirmReconfigure=true；登录渠道或 AppID/CorpID 变更需提交 Secret。
- DELETE /api/v1/admin/auth-providers/{id}：仅未关联时允许。
- PUT /api/v1/admin/applications/{id}/auth-providers/{provider}：{allowed:true/false}。
- 应用详情 externalProviders 返回关联实例的公开配置，不含 Secret。
- 删除旧 PUT /api/v1/admin/applications/{id}/external/{kind} 管理接口。第三方业务认证、OIDC、企微工作台及小程序协议参数不变。

## 验证

迁移、加密密钥轮换、共享配置、关联隔离、同渠道冲突、全局停用、在途授权失效、浏览器创建/关联/停用、Secret 主动查看与自动隐藏、权限拒绝、审计及无缓存响应、81 个 OpenAPI 操作及独立测试应用回归已验证。实际开发库升级前无旧平台配置，非空旧密文导入通过独立测试库模拟验证。未创建真实平台提供方或改动 CRM。真实微信/企微平台尚未联调。


v0.1.11 回归：原地修改 AgentID、CorpID、登录渠道，权限检查、确认要求、密钥保留及更新、同渠道冲突、关联保留、旧身份不迁移、人工禁止保留、旧状态及自动授权撤销、Chromium 实际编辑、87 个 OpenAPI 操作及 HTTPS 工作台回归通过。无需数据库结构迁移。

### v0.2.1 渠道策略

全局提供方仅负责平台凭证与身份验证；应用登录、注册及自动授权渠道独立配置，企业微信扫码和工作台可分别控制。参见 [多环境登录](13-multi-channel-login.md)。旧应用未显式设置时保持兼容安全默认规则。
