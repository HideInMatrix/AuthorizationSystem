# 生产部署

> v0.2.16 沿用 v0.2.14 的数据库契约，无需为本次服务端认证接入调整重新初始化。v0.2.14 采用人员即账号契约，登录名及个人密码哈希均非空，取消全局初始密码与独立账号开通接口。从 v0.2.13 或更早版本切换时，先备份并使用新的专用空数据库初始化；不支持旧库原地迁移，不自动清理业务数据。已经按 v0.2.14 当前契约初始化的数据库无需再次初始化。

> **第三方应用接入变更：** 本版仅允许机密客户端。原公开客户端及小程序直接向授权中心发起认证的方式不再受支持，不自动转换旧配置或清理数据。升级前须将相关第三方应用改为业务后端接入，保存机密客户端协议配置并安全获取 Client Secret；纯服务端及小程序无需回调地址。内置认证中心登录不受此限制。TypeScript SDK 仍以源码和本地 npm 安装包交付，尚未发布 npm registry。

## 共通要求

- 使用独立 PostgreSQL 数据库及数据库用户、Redis 实例或未占用的逻辑库。不得使用 CRM 等其他业务库。
- 保留独立的持久密钥（PERSON_UNIQUE_KEY、PERSON_DATA_KEY、OIDC_STORAGE_KEY、OIDC_COOKIE_KEY、OIDC_SIGNING_JWK），环境文件权限 0600，升级及恢复时不要重新生成。
- 前后端同源部署：OIDC_ISSUER=https://实际域名/oidc、ADMIN_WEB_URL=https://实际域名、API_DOCS_ENABLED=false。
- 生产使用 HTTPS。反向代理必须覆盖 Host、X-Forwarded-For、X-Forwarded-Proto、X-Forwarded-Host 等转发头，不信任客户端提交的转发头。
- HOST 在宿主机运行时默认 127.0.0.1，Docker 镜像默认 0.0.0.0。禁止将后端监听端口直接暴露到公网。
- OIDC_TRUST_PROXY=loopback 仅信任 127.0.0.1 和 ::1；桥接网络使用实际代理容器的固定 IP，可逗号分隔多个确定的 IP，禁止信任整个共享子网。配置可信代理后，来自非可信 TCP 对端的 OIDC 请求会被拒绝。

## 1Panel Docker Compose 编排

在 1Panel PostgreSQL 中创建空数据库 authsys 和具有该数据库 DDL 权限的独立用户。确认 PostgreSQL、Redis 与反向代理都连接到实际的 1panel-network。

```yaml
services:
  authorization-system:
    image: ghcr.io/hideinmatrix/authorizationsystem:v0.2.16
    container_name: authorization-system
    restart: unless-stopped
    env_file:
      - .env
    environment:
      HOST: 0.0.0.0
      PORT: "3100"
      TZ: Asia/Shanghai
    networks:
      - 1panel-network
    logging:
      driver: json-file
      options:
        max-size: "20m"
        max-file: "3"

networks:
  1panel-network:
    external: true
```

将环境文件保存在编排目录，填写实际数据库和 Redis 容器名称（并对 URI 密码进行百分号编码），不要使用下列占位值：

```dotenv
DATABASE_URL=postgresql://authsys:数据库密码@实际PostgreSQL容器名:5432/authsys
DATABASE_POOL_MAX=10
REDIS_URL=redis://:Redis密码@实际Redis容器名:6379/独立逻辑库编号
SNOWFLAKE_WORKER_ID=0
OIDC_ISSUER=https://实际域名/oidc
ADMIN_WEB_URL=https://实际域名
OIDC_TRUST_PROXY=实际OpenResty固定容器IP
API_DOCS_ENABLED=false
# 以下五项必须预先安全生成并持久保存，不能留空：
PERSON_UNIQUE_KEY=实际64位十六进制密钥
PERSON_DATA_KEY=实际64位十六进制密钥
OIDC_STORAGE_KEY=实际64位十六进制密钥
OIDC_COOKIE_KEY=实际64位十六进制密钥
OIDC_SIGNING_JWK=实际Base64URL编码私有JWK
```

可使用项目的 pnpm keys:init 在本地安全生成缺失的独立生产密钥，或使用镜像中的 Node crypto 生成。不要覆盖已有生产密钥、不要复制开发密钥。

若 OpenResty 和应用均加入 1panel-network，反向代理目标为 http://authorization-system:3100，不需要 ports 映射。通过 docker network inspect 1panel-network 确认实际网络和代理 IP；代理重建导致 IP 变化时同步更新 OIDC_TRUST_PROXY。如果代理使用宿主机网络，则须另行配置仅回环的端口映射及实际可信 TCP 对端；不要将共享网络整体设为可信。反向代理、域名和证书由部署者配置。

## 首次网页初始化

启动编排后，空数据库不再导致 SnowflakeState 查询失败。程序先检查真实数据库是否为空，空库只开放初始化入口与状态接口，不启动依赖业务表的 NestJS/OIDC 服务。

1. 从受保护的容器日志中获取 30 分钟有效的一次性初始化链接。
2. 在配置好的 HTTPS 域名打开链接，填写集团名称、超级管理员邮箱（同时作为登录账号）及两次密码。
3. 后端检查 Redis、获取数据库级初始化锁、重新确认空库，执行镜像内 Prisma 8 迁移图及契约校验。
4. 在同一事务内创建根组织、基础字段、统一人员账号及超级管理员；初始化成功后立即切换至完整后端并跳转管理后台，无需手动执行 Prisma 命令或重启容器。
5. 初始化链接立即失效；过期时重启未初始化的容器获取新链接。不要公开容器日志或代理中的初始化链接，初始化接口应禁止记录完整 URL。

`/api/health` 在等待初始化时返回 code=0、data.status=setup_required（初始化服务可用，但业务尚未就绪）；完成后为 ok。`/api/setup-status` 的 data.required 表示是否仍需系统初始化。未初始化时业务 API 不开放。若 Redis/配置或迁移失败，请检查受保护日志；不要手工创建缺失表、清库或覆盖已有数据。

已迁移但业务空库仍可使用原有一次性系统初始化页面。已初始化数据库直接启动且校验契约；旧版本或不匹配的非空数据库不会被当成新安装自动迁移。首次安装应只启动一个应用实例；数据库级锁保护首次 DDL，并保留管理员创建事务的重复保护。

## 当前数据库初始化策略

当前开发版本只保留一个从空契约生成的完整初始化迁移与一个当前快照。首次安装由网页初始化流程自动执行。现有数据库只有契约匹配时才能直接运行；不支持旧结构的逐版本升级或数据自动回填。

部署新结构时，停止旧授权中心，备份需要保留的数据与持久密钥，创建新的授权中心专用空数据库与独立 Redis 逻辑库，更新连接配置后初始化。重新登记应用、提供方、字段及准入权限，并同步业务应用的 Client ID/Secret 与回调配置。不得清除其他业务数据库或共享 Redis。旧版回退需使用对应的旧镜像、数据库备份及密钥。

## Linux 宿主机网络（备选方案）

使用独立生产环境文件 /srv/authsys/production.env，数据库和 Redis 预先配置。若使用 --network host，必须显式设置 HOST=127.0.0.1、OIDC_TRUST_PROXY=loopback。

```bash
IMAGE=ghcr.io/hideinmatrix/authorizationsystem:v0.2.16
docker pull "$IMAGE"
docker run -d --name authorization-system-app --restart unless-stopped \
  --network host --env-file /srv/authsys/production.env -e HOST=127.0.0.1 "$IMAGE"
```

宿主机使用 deploy/Caddyfile.image 代理所有路径至 127.0.0.1:3100。首次空库使用同一网页初始化流程。旧的 deploy/Caddyfile 可用于宿主机 Node + 独立管理后台静态目录部署，前端构建时设置 VITE_OIDC_ISSUER。真实证书、DNS、外网及生产负载须在正式环境验收。

## GitHub Actions 容器镜像

.github/workflows/docker-image.yml 默认构建 linux/amd64 单镜像，包含 NestJS、React 静态产物和 Prisma CLI/迁移文件。以非 root 用户运行。仅推送 v* 版本 Tag 时触发，发布同名版本、sha-完整提交 SHA 和 latest（最近成功发布的版本）。使用 GitHub 内置 GITHUB_TOKEN 的 packages:write 权限；仓库/组织须允许发布 Packages，按需设置包可见性。

镜像发布前验证文件、运行时导入及隔离 PostgreSQL/Redis 桥接网络下的真实容器空库初始化和重启。测试使用独立临时数据库，绝不连接正式环境。

本地构建：docker build -t authorization-system:local . 。.dockerignore 排除 tests、node_modules、dist、.env、.npmrc、Git 数据及本地工具目录。构建阶段重新安装锁定依赖并编译源码，不依赖本地测试文件或已有 dist。

## 企业微信工作台免登参考应用

另行发布的 authorizationsystem-workbench-demo 镜像是独立的只读 OIDC 客户端，不并入授权中心生产运行时。见 [参考应用部署说明](../examples/workbench-client/README.md) 与 [开发者接入协议](../docs/09-wecom-workbench.md)。

## 当前认证配置

密码注册使用规范邮箱，第三方注册按必填字段及写权限配置，不强制邮箱。认证提供方集中管理，应用显式开启登录、注册、自动授权渠道。企业微信工作台使用业务应用自己的 HTTPS 入口；微信小程序通过自身业务后端使用机密客户端调用独立授权协议，前端只持业务会话。具体操作见 [多渠道设计](../docs/13-multi-channel-login.md)。旧配置、传统用户名及旧密文不兼容；当前密钥轮换与标准业务接入协议保留。

连接池参数 DATABASE_POOL_MAX 默认为 10（1–100）。多实例部署需以实例数乘以每实例上限，另为维护、管理及其他服务预留数据库连接。不要仅为提高并发数而盲目扩大连接池；本地两组对照测试未证实 20 连接能稳定降低写入尾延迟，详见安全验收文档。
