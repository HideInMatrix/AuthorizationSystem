# 认证与业务会话边界（最新约定）

按用户确认撤回双 Token 设计。用户中心负责认证、唯一人员标识 sub、应用准入、人员资料授权及统一 SSO；第三方应用自行管理业务会话、登录期限、续期策略和业务权限。

## 协议生命周期

- Access Token、ID Token：600 秒；SSO Session、Grant：24 小时，维持原配置。
- 不签发 Refresh Token，不支持 refresh_token grant，不请求 offline_access。
- 授权码 + PKCE、企业微信工作台、小程序、Client Credentials 保留。平台认证需新鲜且一次性的 code。应用凭证可重新申请 Access Token。
- 业务应用验证 ID Token 后保存 sub，建立自身业务会话；其后端在获准的 API、字段范围内使用 Client Credentials 按 sub 查询最新资料。应用令牌不能证明用户仍然具有准入权限。第三方本地会话不会自动随用户中心撤销而失效；第三方需在合适时机重新核验，撤销通知机制尚未实现。
- 管理后台维持 Zustand persist + sessionStorage，使用现有 SSO 会话静默授权码续期；提前 60 秒、恢复可见/聚焦或过期 API 调用时检查，单标签页合并续期。服务端撤销后不能恢复；不盲目重放写请求。部署模板仅允许同源 callback iframe，其他页面禁止嵌入。
- 回退时清理数据库中旧 RefreshToken 记录和前端旧用户记录的 refresh_token 字段；不批量删除其他会话及有效令牌。不改变应用密钥、人员标识、数据库结构或业务 VO。

## 验证

OIDC 协议回归覆盖不签发 Refresh Token、不公布 refresh_token grant、旧凭证拒绝与定向清理；Chromium 覆盖旧浏览器凭证清理、独立双标签页 SSO、模拟客户端时间到期前后续期、撤销后不可恢复；独立测试应用授权回归通过。真实企业微信/微信平台、生产部署未联调；未改造 CRM。
