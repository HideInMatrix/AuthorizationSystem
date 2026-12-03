# AuthorizationSystem

单集团统一人员、认证和授权中心。本地交付版本包含组织、人员、动态身份与关系、统一账号、应用授权、OAuth/OIDC、会话管理、审计及管理后台。

## 首次运行

Node 24 / pnpm 11；Docker Desktop 仅运行 PostgreSQL 与 Redis。已有 .env 不要覆盖。

```bash
pnpm install --frozen-lockfile
pnpm keys:init
pnpm infra:up
```

启动项目：

```bash
pnpm dev
```

首次启动检测到空 PostgreSQL 数据库时，先开放受保护的网页初始化入口，后端终端输出随机初始化 URL（30 分钟有效）。复制链接到浏览器，填写集团名称、管理员用户名、密码和确认密码。提交后检查 Redis、执行内置 Prisma 迁移和契约校验，再创建系统初始记录；成功后自动启用完整服务并跳转管理后台，链接立即失效。已迁移的空业务库也可通过原有网页初始化。过期时重启未初始化的后端生成新链接。不要分享链接；正常登录页不会显示链接。已有非空数据库升级仍须显式迁移，不能当成空库重新初始化。首次安装回归测试：pnpm test:installation。

管理后台：http://127.0.0.1:5173  
后端：http://127.0.0.1:3100/api/health  
OIDC discovery：http://127.0.0.1:3100/oidc/.well-known/openid-configuration

已有开发数据库保留原有数据与持久密钥；如果升级后契约不匹配，先备份再执行 pnpm db:migrate 和 pnpm db:verify。新建空库不需要在启动前运行这两个命令。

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
