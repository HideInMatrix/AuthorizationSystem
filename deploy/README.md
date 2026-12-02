# 生产部署模板（尚需实际域名和主机）

Node 24 在宿主机运行，PostgreSQL 与 Redis 使用独立受保护的基础设施。不要把本地开发数据库直接暴露到公网。

- 设置实际 HTTPS 域名，DNS 指向正式主机；仅允许 Caddy 代理公开监听 80/443。
- Node 后端保持 127.0.0.1:3100；只有可信本地反向代理可以访问。
- 配置 OIDC_ISSUER=https://实际域名/oidc、ADMIN_WEB_URL=https://实际域名、OIDC_TRUST_PROXY=loopback、API_DOCS_ENABLED=false。
- 前端构建时 VITE_OIDC_ISSUER=https://实际域名/oidc；使用 pnpm build，Caddy 静态服务 admin-web/dist。
- 使用独立生产数据库及 Redis，持久密钥由安全配置管理注入，不复制开发环境密钥。
- 执行迁移及契约验证后，在宿主机启动后端。使用系统服务进程管理，配置最小权限、重启策略及安全日志。
- 将 AUTHSYS_DOMAIN、AUTHSYS_EMAIL、AUTHSYS_WEB_ROOT 注入 Caddy，使用 caddy validate --config deploy/Caddyfile 检查实际配置，再启动。真实证书签发、DNS、外网及生产压测必须在正式环境验收。
- 首次初始化链接仅通过受保护的运维终端提供；生产不得将包含初始化 URL 的日志公开。
- 代理不得信任任意外部转发头。模板覆盖 X-Forwarded-For/Proto/Host；后端仅信任回环代理。多级代理需要重新评审客户端 IP 边界。

## GitHub Actions 容器镜像

新增根目录 Dockerfile 和 .github/workflows/docker-image.yml。默认生成一个 linux/amd64 镜像，包含 NestJS 后端、React 管理后台静态产物、Prisma 迁移文件及 CLI。前后端同源，前端运行时使用当前域名的 /oidc，不需要构建时写死生产域名。PostgreSQL、Redis、Caddy 仍独立部署。非 root 用户运行，健康检查请求 /api/health 并校验 VO code=0。

仅推送 v* 版本 Tag 时构建、验证并发布镜像，普通分支 push 和 PR 不触发。推送至 ghcr.io/<owner>/<repository>（自动小写），每次发布同名版本、sha-<完整提交 SHA> 和 latest（最后成功发布的版本）。使用 GitHub 内置 GITHUB_TOKEN 的 packages:write 权限，不需要配置第三方镜像仓库密码。GitHub 组织及仓库须允许 Actions 发布 Packages；首次发布后按需设置包的可见性和访问权限。未配置 GitHub 远端时需先由维护者创建/关联仓库并提交推送。

### Linux 生产部署（保持回环代理边界）

以下使用独立生产环境文件（绝对路径 /srv/authsys/production.env，权限 0600）及预先配置的 PostgreSQL/Redis；持久密钥须独立生成并在升级时保留。OIDC_ISSUER=https://实际域名/oidc，ADMIN_WEB_URL=https://实际域名，OIDC_TRUST_PROXY=loopback，API_DOCS_ENABLED=false。数据库迁移前备份；禁止使用开发密钥。镜像启动不自动迁移数据库。

```bash
IMAGE=ghcr.io/<owner>/<repository>:<version>
docker pull "$IMAGE"
docker run --rm --network host --env-file /srv/authsys/production.env "$IMAGE" \
  pnpm exec prisma db migrate --no-advance-ref --no-interactive
docker run --rm --network host --env-file /srv/authsys/production.env "$IMAGE" \
  pnpm exec prisma db verify --no-interactive
docker run -d --name authorization-system-app --restart unless-stopped \
  --network host --env-file /srv/authsys/production.env "$IMAGE"
```

宿主机使用 deploy/Caddyfile.image 反向代理所有路径至 127.0.0.1:3100（与旧版 Caddyfile 的独立静态目录部署二选一）。配置实际 AUTHSYS_DOMAIN/AUTHSYS_EMAIL，先校验 Caddy 配置再启动。仅对外开放 80/443。Node 仍绑定回环地址；普通 bridge 网络的 -p 3100:3100 无法直接访问该回环监听，不应为方便暴露后端而放宽信任代理边界。该 host-network 方案面向 Linux，Docker Desktop 不作为正式部署验收环境。

本地构建：docker build -t authorization-system:local . 。.dockerignore 排除 tests、node_modules、dist、.env、.npmrc、Git 数据及本地工具目录。实际构建阶段重新安装锁定的依赖并编译源码，不依赖忽略的测试目录或已有 dist。
