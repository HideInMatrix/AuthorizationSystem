# AuthorizationSystem

单集团统一人员、认证和授权中心。本地交付版本包含组织、人员、动态身份与关系、统一账号、应用授权、OAuth/OIDC、会话管理、审计及管理后台。

## 首次运行

Node 24 / pnpm 11；Docker Desktop 通过 compose.database.yml 仅运行 PostgreSQL 与 Redis。已有 .env 不要覆盖其他密钥。

```bash
pnpm install --frozen-lockfile
pnpm keys:init
pnpm infra:up
```

本地数据库配置固定，直接使用以下 .env 连接地址（仅限本地开发，不得用于生产）：

```dotenv
DATABASE_URL=postgresql://authsys:authsys_local_dev@127.0.0.1:15432/authsys
REDIS_URL=redis://127.0.0.1:16379
```

编排文件不依赖 .env 中的 DATABASE_URL 来启动 PostgreSQL。使用已有数据卷时，PostgreSQL 不会自动修改旧密码；如需切换至固定密码，应先在本地现有数据库修改 authsys 角色密码，再重启编排。保留原有项目名、端口及数据卷。

手动启动：docker compose -f compose.database.yml up -d --wait；停止：docker compose -f compose.database.yml down。

启动项目：

```bash
pnpm dev
```

首次启动检测到空 PostgreSQL 数据库时，先开放受保护的网页初始化入口，后端终端输出随机初始化 URL（30 分钟有效）。复制链接到浏览器，填写集团名称、管理员邮箱、密码和确认密码。提交后检查 Redis、执行内置 Prisma 迁移和契约校验，再创建系统初始记录；成功后自动启用完整服务并跳转管理后台，链接立即失效。已迁移的空业务库也可通过原有网页初始化。过期时重启未初始化的后端生成新链接。不要分享链接；正常登录页不会显示链接。当前初始化迁移仅支持专用空库；旧契约不支持原地升级。首次安装回归测试：pnpm test:installation。

管理后台：http://127.0.0.1:5173（本地开发访问 localhost 会自动跳转到配置的管理后台地址）

后端：http://127.0.0.1:3100/api/health  
OIDC discovery：http://127.0.0.1:3100/oidc/.well-known/openid-configuration

保留已有持久密钥；v0.2.0 新建空库不需要在启动前运行手动迁移命令。不要对旧结构数据库直接执行新版迁移。

## 测试

```bash
pnpm typecheck
pnpm build
pnpm test:db
pnpm test:browser
pnpm db:verify
```

test:db 包含基础、招生、账号/授权、OIDC/HTTP、第三方模拟测试；test:browser 使用本机 Chromium（可用 CHROMIUM_PATH 指定路径）。测试使用独立随机临时库，自动清理。浏览器测试端口 3102/5174，不修改真实开发库。Ctrl+C 停止前后端；pnpm infra:down 保留数据卷，不要使用 down -v。

## 交付文档

- [需求说明书](docs/01-requirements.md)
- [技术选型](docs/02-technology-selection.md)
- [兼容性验证](docs/03-compatibility-report.md)
- [任务清单](docs/04-project-tasks.md)
- [数据库设计](docs/05-database-design.md)
- [接口设计](docs/06-api-design.md)
- [本地交付与验收](docs/07-local-delivery.md)

本地核心功能已验证，不等于生产上线验收。微信/企业微信真实平台联调、小程序原生完整登录、敏感原值加密、生产 HTTPS/灾备/压力测试及未确认业务规则仍须完成。禁止提交 .env、密钥或真实个人资料。详见交付清单。

## V1.1 安全加固

人员资料加密、密钥过渡、原生小程序 OAuth 扩展、75 操作 OpenAPI、官方组件、全量浏览器、TLS 与备份恢复已完成本地测试。运行 pnpm test:all 执行完整验收；Swagger UI：http://127.0.0.1:3100/api/docs/ 。详见 [安全加固及验收](docs/08-hardening-acceptance.md) 和 [生产部署模板](deploy/README.md)。真实平台与生产环境仍需联调，不直接暴露本地 HTTP 服务。

## 独立授权测试应用

测试应用位于 tests/test-app，已登记到本地开发库，访问入口 http://127.0.0.1:5180 。根目录运行 pnpm dev:test-app，按 [测试应用说明](tests/test-app/README.md) 在后台配置授权后操作。pnpm test:app 自动运行独立临时库的真实浏览器授权验收，也纳入 test:all。

v0.2.0 起人员即统一账号：单一 person 表存储基础资料、登录凭证、唯一状态及首次来源，OIDC sub 等于 person.id。所有建档人员天然拥有统一账号，不要求立即设置登录凭证。旧 account 表及历史迁移链已删除；仅支持空库初始化。

企业微信工作台免登接入说明：[docs/09-wecom-workbench.md](docs/09-wecom-workbench.md)，第三方应用显式调用后端接口，无 UA 自动识别。

业务接口使用 ResultVO（code、msg、data），OAuth/OIDC 标准协议不包装。详见 [统一响应与错误码](docs/10-response-vo.md)。

管理后台采用 Zustand + persist 统一前端登录持久化（sessionStorage）；内置管理客户端和登记的第三方应用认证成功且满足准入后均无需再次确认授权。

认证与应用会话边界：[令牌生命周期与接入](docs/11-token-lifecycle.md)。

第三方登录统一在「认证管理」维护，应用按需关联：[全局登录提供方](docs/12-global-auth-providers.md)。

## 镜像发布

GitHub Actions 工作流位于 `.github/workflows/docker-image.yml`，构建包含后端与管理后台的单个镜像并推送 GHCR。默认发布 linux/amd64，仅推送 v* 版本 Tag 时触发。1Panel 桥接网络、首次网页初始化、空库重建要求及 HTTPS 代理见 [deploy/README.md](deploy/README.md)。

## v0.2.1 多环境登录与渠道解耦

同一应用可配置 PC 密码、企业微信 PC 扫码、企业微信工作台免登、微信网页扫码、小程序和 SSO；登录、注册、自动授权渠道独立设置。新建应用持久化渠道策略；关联提供方不自动开启渠道。缺少有效策略的旧数据不兼容。登录渠道可独立停用，已有授权不因切换登录方式丢失。个人禁止始终优先。标准 OIDC 登录页可重新验证已绑定第三方身份后首次设置密码，不覆盖已有密码。详见 [多环境登录接入](docs/13-multi-channel-login.md)。

## v0.2.2 工作台主动发起免登

企业微信应用主页可直接填写业务系统的工作台登录入口。业务应用主动发起标准 OIDC（authsys_workbench=1、prompt=login、PKCE S256）；中心只需精确 HTTPS 回调与有效企业微信认证渠道，不再要求登记业务发起地址。v0.2.3 移除中心托管入口及业务登录发起地址配置。参见 [工作台接入](docs/09-wecom-workbench.md) 和 [多环境登录](docs/13-multi-channel-login.md)。

## v0.2.3 首次身份接入体验

企业微信工作台、企业微信扫码及微信网页首次身份验证后，统一认证中心展示独立的「我是新用户 · 注册新账号」与「我已有账号 · 绑定已有账号」两个入口。未开放注册、渠道未允许注册、注册字段缺少写权限均明确提示。管理后台应用认证接入显示注册配置检查及缺少写权限的字段。原注册、绑定、准入及 OIDC 安全校验不变，无需数据库迁移。


## v0.2.4 凭证与停用删除管理

超级管理员在基础配置 → 注册设置可配置全局默认初始密码（至少 12 字符）。后续第三方注册和受信服务端开通凭证使用独立盐的初始密码哈希；共享默认密码不能单独用于密码登录或绑定，须通过已绑定身份验证设置个人密码，或使用已认证的个人会话修改初始密码。普通密码注册由用户选择自己的密码。已有账号不受全局设置变更影响。解绑其他用户不影响管理员会话；本人独立密码认证的当前管理会话可保留，其他会话及业务凭证撤销，非独立密码会话需重新认证。人员、应用、登录提供方均先停用后删除，提供方还需解除全部应用关联。新增一张 registration_settings 表，升级旧 v0.2.x 数据库前须备份并显式执行新增迁移，见 [部署说明](deploy/README.md)。

## v0.2.5 统一个人中心

所有启用的统一账号可登录认证中心。普通用户仅显示「个人 → 我的账号」，管理员按实时角色及权限访问管理接口。个人中心展示本人的账号、密码状态、第三方绑定和登录会话，支持修改密码、会话下线。HTTPS 登录页可选已启用的全局网页认证提供方，必须验证已绑定身份，不允许在个人中心注册或自动绑定。默认初始密码仍不能独立登录；重新扫码后设置个人密码即可进入个人中心，后续可使用个人密码。业务应用准入与原接入协议不变，无数据库迁移。

## v0.2.6 统一人员身份与原生微信小程序

新增 [examples/mini-program](examples/mini-program/README.md)，可通过微信开发者工具导入，以真实 AppID 和中心公开 Client ID 测试免登、注册、授权手机号、已有账号绑定、设置个人密码、UserInfo 和退出。Person.id / OIDC sub 始终是唯一人员标识。第三方注册不再强制邮箱，仍要求管理员配置的必填字段及字段写权限。普通密码自主注册仍采用唯一邮箱。手机号通过微信 getPhoneNumber 平台交换验证，作为 E.164 形式的密码登录别名；不能凭手机号自动认领已有账号。UnionID 仅在管理员确认的同一微信开放平台标识范围内识别并关联 OpenID，冲突拒绝，不自动合并已有人员。共享初始密码仍不能独立登录或绑定。手机号短信 OTP 和邮箱所有权验证尚未提供。

当前模型包含可空 auth_provider.union_scope 字段。小程序首次注册错误响应修复为 invalid_grant / registration_required。

## v0.2.7 认证架构解耦（并入 v0.2.8 发布）

认证适配器、统一身份解析、授权策略、协议签发和后台配置分层。现有认证渠道通过受信注册表与能力描述接入，业务人员 ID / sub 不变。新增普通网页提供方通常只需实现并注册适配器；新授权协议仍需独立处理器。详见 [认证适配器扩展说明](docs/14-authentication-adapters.md)。当前提供方类型约束由初始化契约定义。

## v0.2.8 管理后台与统一认证中心

按 [新版管理后台设计规范](docs/14-admin-ui-design.md) 实现 Quiet Confidence 浅色界面、UnoCSS Wind4、权限感知导航、应用搜索与实际协议状态、真实分页、统一确认弹窗。采用当前认证架构及数据库契约。组织管理使用虚拟树与主从布局，按路由拆分前端模块；内置应用独立配置第三方认证，首次验证后支持登录或注册并自动绑定，个人中心支持主动绑定、解绑与会话管理。新版认证交互遵循统一视觉规范。旧契约数据库不支持原地升级，发布镜像前后均不得自动清理生产数据。

## v0.2.9 会话应用名称与配置卡片统一

个人中心与人员管理的在线会话改为展示已授权应用名称，支持多个应用逐行展示；名称由当前会话客户端标识解析，应用更名实时反映。自主注册配置检查使用与 OAuth / OIDC 配置一致的公共 Card 组件。会话列表 clients 返回 clientId 与 name 对象数组，前后端需同步更新；相较 v0.2.8 无数据库结构变更。

## v0.2.10 搜索输入框与注册配置优化

修复公共带图标 Input 的左侧留白冲突，统一各管理页面搜索框。取消新建应用、普通应用和内置应用的独立注册策略下拉框，由渠道注册复选框推导应用级注册策略并同步保存；默认关闭注册，保留后端注册安全校验，不自动开放原先关闭的注册。无数据库结构和 API 契约变更。

### 当前兼容清理

仅支持现行认证配置、oidc-v1 协议密文、person-v1 人员资料密文、规范邮箱及已验证手机号、当前浏览器会话存储。人员创建方式与实际注册渠道独立；管理分页统一 items/total。当前契约不包含旧 providers_cipher；迁移目录仅保留完整初始化迁移和当前快照。不导入或回填历史数据；详见部署文档。

## 外部架构参考

- [T3 Code 架构与工程设计参考](docs/reference/t3code-design-review.md)（外部调研，不作为现行实现约束）。
