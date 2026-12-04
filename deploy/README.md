# 生产部署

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
    image: ghcr.io/hideinmatrix/authorizationsystem:v0.2.6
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

## v0.2.0 空库重建（不兼容 v0.1.x 数据库）

当前为 Demo 阶段，按已确认的方案取消历史数据迁移。person 与 account 合并；v0.2.0 以空契约建立统一人员模型的初始迁移及快照。v0.1.x 数据库不兼容该起点；不得对 v0.1.x 非空数据库直接执行迁移。v0.2.4 起可从 v0.2.x 的已知契约执行新增表迁移。

停止旧中心服务，备份需要保留的数据与密钥；在 1Panel 创建一个新的授权中心专用空数据库（或经确认后重建旧专用库）。为授权中心分配新的独立 Redis 逻辑库或仅清除该专用库旧数据。更新 DATABASE_URL/REDIS_URL、镜像至 v0.2.0 后启动，使用日志中的一次性网页初始化链接。重新登记应用、提供方、字段权限、应用 Client ID 与 Secret，并同步 Demo 与企业微信工作台入口。保留其他业务库、持久密钥与反向代理配置。

首次初始化会自动执行当前迁移图并验证数据库契约，无需手动执行任何迁移命令。旧版回退需要对应的旧数据库备份，不能直接用 v0.2.0 数据库启动 v0.1.x。

## Linux 宿主机网络（备选方案）

使用独立生产环境文件 /srv/authsys/production.env，数据库和 Redis 预先配置。若使用 --network host，必须显式设置 HOST=127.0.0.1、OIDC_TRUST_PROXY=loopback。

```bash
IMAGE=ghcr.io/hideinmatrix/authorizationsystem:v0.2.6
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

### v0.1.9 邮箱注册

新安装默认创建邮箱字段，使用管理员邮箱作为登录名。已安装 v0.1.8 的系统升级不需要额外数据库结构迁移，缺少邮箱字段时自动补充定义；不回填历史人员邮箱，不修改已有用户名。开放注册的应用需要授予邮箱字段写权限，读取权限单独设置。邮箱字段原有自定义配置若不是文本或未启用唯一规则，需先核查并修正配置。

### v0.1.10

修正镜像发布冒烟测试的初始化邮箱参数，增加非法用户名拒绝、邮箱规范化及唯一索引验证；无新增业务逻辑及数据库迁移。

### v0.1.11

认证管理支持原地修改平台标识及渠道，无数据库迁移。变更需确认，并保留提供方 ID、应用关联、原账号和身份绑定；撤销受影响应用协议凭证及原渠道自动授权，人工权限保持。仅升级授权中心即可，Demo 环境不变。

### v0.2.1 多渠道登录

v0.2.0 到 v0.2.1 不修改数据库契约，直接升级中心与可选 Demo 镜像。保留已有数据库、Redis、环境密钥、应用 ID/Secret 与回调。应用管理中保存独立渠道策略后生效；旧应用未保存时沿用兼容规则。

### v0.2.2 工作台主动发起免登

直接升级中心与 Demo 镜像，无需迁移、清库、重新登记应用或轮换密钥。企业微信主页必须使用业务应用自身的 HTTPS 工作台入口；v0.2.3 不再提供中心托管跳转。精确回调保持不变。

### v0.2.3 首次身份接入页面

同时升级认证中心和 Demo：新版注册/绑定页面、注册配置检查，删除托管跳转与配置。不迁移、不清库、不轮换密钥；已经开始但尚未完成的工作台认证请重新发起。


### v0.2.4 初始密码与删除约束（包含新增表迁移）

从 v0.2.0–v0.2.3 已初始化库升级时，不需要清库，不需要修改人员或应用凭据。先备份该专用 PostgreSQL 数据库和持久密钥，停止旧授权中心服务；使用新镜像和该服务的原环境执行一次显式迁移和验证。首次空库仍由初始化页面自动执行迁移。

以本页 1Panel Compose 服务名为例，在原编排目录更新镜像版本后：

```bash
docker compose pull authorization-system
docker compose stop authorization-system
docker compose run --rm --no-deps --entrypoint node authorization-system node_modules/prisma/dist/prisma.js db migrate --no-advance-ref --no-interactive
docker compose run --rm --no-deps --entrypoint node authorization-system node_modules/prisma/dist/prisma.js db verify --no-interactive
docker compose up -d authorization-system
```

仅当迁移与验证成功后启动新服务。不要把命令用于其他业务库；若校验失败，停止升级并核对数据库契约和备份。迁移 20261203T0712_registration_default_password 只创建 registration_settings，不修改现有表或数据。v0.2.3 参考业务 Demo 接入协议不变，可选择更新 Demo 镜像。默认密码不会自动启用；首次由超级管理员在基础配置 → 注册设置配置。回退旧中心需使用对应旧数据库备份。

### v0.2.5 统一个人中心

已完成 v0.2.4 数据库迁移的环境直接升级中心镜像；不需要新增迁移，也不需要修改业务 Demo、Client ID、Secret 或 callback。沿用中心内置 authsys-admin OIDC client_id 及 /callback；普通人员仅能访问个人中心，管理员权限由后端实时验证。个人中心网页扫码使用已启用的全局企业微信/微信网页提供方，平台可信域名需包含中心域名（与原业务扫码相同），中心平台回调为 /oidc/interaction/{uid}/personal。已经注册并绑定的账号才允许通过此入口登录；默认初始密码用户扫码后设置个人密码。HTTP 本地开发环境只支持密码和已有合法 SSO，真实平台扫码需要 HTTPS。

### v0.2.6 统一身份与微信小程序

从已完成 v0.2.4 迁移的环境升级时，新增迁移 20261203T0851_wechat_union_scope 仅在 auth_provider 增加可空 union_scope 列。备份专用数据库及持久密钥，停止旧中心，使用新镜像按 v0.2.4 小节的 compose db migrate / db verify 命令执行迁移，再启动服务。不删除原人员、OpenID 绑定、应用配置或密钥，不改变 Person.id / sub。首次空库由初始化页面完成迁移。

认证管理中，只有确实绑定同一个微信开放平台账号的微信网页、小程序提供方才填写相同「微信开放平台标识」（自定义稳定英文/数字标识），否则留空。不要按集团名称猜测开放平台归属。平台标识变更须确认，并撤销关联应用协议记录及相关自动授权。旧 OpenID 绑定不改写；旧账号首次重新验证得到 UnionID 后才建立新的关联。

原生工程从 examples/mini-program 导入微信开发者工具，不需要新 Demo 容器。填写真实小程序 AppID 与中心公开 Client ID，平台 Secret 仅存中心，启用 HTTPS、微信 request 合法域名与手机号接口权限。手机号授权需实际平台资质；平台不返回 UnionID 时仍只按 AppID + OpenID 识别。旧业务回调不变。

### v0.2.7 认证适配器架构（开发中，尚未发布）

从 v0.2.6 升级需执行迁移 20261203T0931_authentication_adapter_registry，将 auth_provider.kind 的固定类型约束替换为命名格式约束。无需重新创建人员、修改身份绑定、应用 ID、Secret 或回调。按照 v0.2.4 小节先备份、停止旧服务，使用目标版本镜像执行 db migrate 与 db verify，成功后再启动。旧环境必须先完成前序迁移。此开发版本不作为当前部署默认镜像；正式发布后再升级。未完成的认证交互应重新发起。
