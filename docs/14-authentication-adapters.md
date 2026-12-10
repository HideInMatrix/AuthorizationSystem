# 认证适配器与统一身份解析（v0.2.7）

## 分层与边界

- authentication/contracts.ts 定义认证提供方配置、渠道能力及 VerifiedIdentity。提供方只验证平台凭证并返回 provider / namespace / subject 和可选关联键，不创建人员、授权或签发令牌。
- authentication/adapters/ 实现微信网页、原生小程序、企业微信以及个人密码验证；authentication/registry.ts 在启动时明确注册受信代码。未知适配器默认拒绝，不支持运行时上传插件或任意配置外部认证 URL。
- account/identity-resolver.ts 在事务内重新检查提供方启用状态、应用渠道策略、配置版本及身份关联冲突，然后统一处理查找、注册、绑定和已知人员开通。Person.id 是唯一业务身份，OIDC sub 不因认证渠道改变。
- access/ 管理登录、注册、自动授权及独立应用准入，认证成功不代表获得应用权限。oidc/grants/ 负责原生扩展授权处理及统一签发、会话管理；标准浏览器 OIDC 流程继续使用原协议。
- 管理后台读取 GET /api/v1/admin/authentication-capabilities，使用字段描述和渠道能力生成认证配置与策略界面。此接口需要超级管理员权限，不返回配置值或凭据。

## 新增提供方

1. 在 authentication/adapters/ 实现 AuthenticationAdapter：稳定的 kind、identityProvider、channels、fields、validateConfig 与 verify。网页授权提供 begin，并声明可信 formOrigins；原生手机号能力可实现 verifyPhone。
2. 适配器必须在服务端验证平台凭证。namespace 由注册的平台应用标识确定；subject 是平台返回且已验证的用户标识。可选 correlationProvider 与 unionScope 用于经确认的关联范围，禁止跨范围合并。手机号只能通过独立可信验证成为登录别名，不直接认领账号。
3. 在 authentication/registry.ts 注册适配器。后台字段和渠道策略由注册表产生，不再为每种普通网页提供方修改固定数据库枚举及前端表单。现有 appId / secret 等通用字段可使用 fields 改变显示名称；额外字符串配置通过 options 定义。
4. 新的原生授权协议需声明 grants 并在 oidc/grants/registry.ts 注册对应处理器；不同挑战流程（如短信 OTP、LDAP）仍需实现专用验证及协议入口，不能仅添加配置宣称支持。
5. 测试真实协议流程、平台返回错误、重放拒绝、渠道隔离、冲突绑定、配置变更后的旧凭据失效、权限及相同 sub。新增代码不得自行发放人员 ID 或访问令牌。

## 配置与持久化

原平台字段、应用关联及密钥保留。额外 options 与平台 Secret 一同加密，接口仅显示声明为非敏感的额外字段，额外敏感字段仅可写；已有平台 Secret 的专用管理员查看和审计机制不变。配置变更需确认并撤销受影响的协议凭证及自动授权。数据库只验证提供方 kind 的命名格式，实际可用类型仍由受信代码注册表决定。

## 当前接入协议与测试

微信小程序、企业微信工作台、PC 密码、微信/企业微信网页扫码、SSO 与个人中心保持既有接入约定，业务应用仍使用 sub。当前数据库结构以现行迁移图为准，见部署说明。升级期间未完成的认证交互应重新发起。测试采用独立临时数据库、模拟平台凭证交换；新适配器注册表单元测试不等同于新平台端到端验收。尚未新增飞书、钉钉、短信等实际平台。

## Backend import conventions

The server uses native Node.js ESM (`type: module`, TypeScript `NodeNext`, `rootDir: src`, `outDir: dist`). Use extensionless `#src/<module>/<file>` imports for all internal TypeScript modules (including within the same module), for example `#src/common/errors`. The package-level `imports` map points `#src/*` to `./dist/*.js`; TypeScript resolves the corresponding source files during compilation and Node.js supplies the JavaScript suffix at runtime. Do not use extensionless relative imports in native ESM. Actual asset imports (for example `./contract.json`) retain their suffix and import attributes. Preserve npm package imports and `node:` built-ins. Shared domain errors live in `common/errors.ts`; adapters must not depend on access services just for error definitions. No additional alias loader or path-rewriting build step is required. The production image must retain the server package.json alongside dist. The admin web remains on its existing Vite `@/` convention. See [NestJS ESM migration](https://docs.nestjs.com/migration-guide) and [TypeScript module resolution](https://www.typescriptlang.org/docs/handbook/modules/reference.html).

## 渠道策略

应用创建时持久化当前渠道策略；系统不再根据旧配置、平台关联或历史渠道推断登录、注册、自动授权权限。渠道编码来自注册表，企业微信扫码和工作台分别记录，不提供历史编码别名。应用建档、管理员创建、系统初始化是人员创建来源，不是登录渠道。旧数据缺失有效策略时拒绝认证，不自动修复或迁移。

第三方认证适配器声明的扩展 grant 必须是 confidential；业务后端完成中心协议调用，平台凭证仍由中心适配器验证。
