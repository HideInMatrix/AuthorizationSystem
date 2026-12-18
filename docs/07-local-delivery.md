# 本地交付与验收 V1.0

2026-12-01。项目源代码位于 AuthorizationSystem。Node 24.22.3 / pnpm 11.25.0 / TS 7 / NestJS 12 / React / Vite 8 / Prisma 8 RC / PostgreSQL 18 / Redis 7。OIDC provider 9.15.1、oidc-client-ts 3.5.0、Playwright Core 1.65.1。

## 运行与初始化

准备 Node.js 24（>=24.11.0，<25）、pnpm 11.25.0 和 Docker Compose。在项目根目录执行：

```bash
pnpm install --frozen-lockfile
pnpm keys:init
pnpm infra:up
pnpm dev
```

本地环境变量参见 [`.env.example`](../.env.example)。管理后台默认 http://127.0.0.1:5173，健康检查 http://127.0.0.1:3100/api/health，OIDC Discovery http://127.0.0.1:3100/oidc/.well-known/openid-configuration，Swagger UI（启用时）http://127.0.0.1:3100/api/docs/。Ctrl+C 停止开发服务，`pnpm infra:down` 停止依赖容器并保留数据卷。

keys:init 在缺少 .env 时生成本地数据库密码，补齐缺失的人员唯一登记密钥、OIDC 加密密钥、Cookie 签名密钥和 RSA 签名 JWK；不轮换既有密钥。已有示例占位值须人工替换为安全随机值，不能直接使用。初始化事务创建根组织、基础字段、一个人员及密码账号和超级管理员资格。初始管理员没有节点身份，不预设身份和关系类型。只允许空业务库，拒绝重复执行。初始管理员凭据由操作者通过首次启动输出的一次性网页链接输入。链接随机 256 位、30 分钟有效，重启更换，成功立即失效；普通登录页只显示初始化状态。用户已经自行初始化开发库；测试均使用虚拟人员及临时库。

### 本地开发进程与认证地址

根目录 `pnpm dev` 由 `scripts/dev.mjs` 统一管理 TypeScript 初始编译、编译监听、NestJS watch 和 Vite。macOS/Linux 使用独立进程组；Ctrl+C 或 SIGTERM 会停止本次启动的所有子进程，并在 10 秒宽限期后终止仍未退出的所属进程组。启动前检查监听端口；若端口已被占用，提示先停止旧服务，不自动终止外部进程。Windows 仅提供直接子进程停止，尚未完成整棵进程树的验收。

本地开发统一以根目录 .env 中的 ADMIN_WEB_URL 与 OIDC_ISSUER 为准。默认管理后台为 http://127.0.0.1:5173；访问 localhost:5173 自动跳转至配置的 Origin。回调地址仍严格匹配，不新增通配符或宽松校验，也不跨 Origin 转发带有 code/state 的回调。配置改变后重启开发服务。生产构建不加载本地 .env；生产发行者仍由 VITE_OIDC_ISSUER 或同源 /oidc 决定。

## 接入

1. 超级管理员在应用管理填写应用名称创建独立应用，系统自动生成应用 ID（即 Client ID），不再设置应用编码；默认关闭注册、需要授权；设置应用准入、接口权限、字段读写权限及是否返回身份。
2. 第三方应用固定机密客户端，网页交互使用 PKCE 并登记精确回调地址，纯服务端及小程序可留空。Client Secret 仅由业务服务端保管，管理员可在应用凭证区域受控查看、轮换；禁止前端嵌入。
3. 读取发行者 /oidc/.well-known/openid-configuration 获取实际端点与 JWKS。用户登录采用 authorization_code + S256 PKCE + state + nonce，使用成熟 OIDC 客户端库校验 ID Token、issuer、audience、nonce 和回调。用户资料请求 UserInfo，子女通过独立关系接口查询。
4. 服务端应用使用 client_credentials。示例（CLIENT_ID、CLIENT_SECRET 来自本地应用配置）：

```bash
curl -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  http://127.0.0.1:3100/oidc/token
```

访问接口时使用 Authorization: Bearer <access_token>。调用者身份从令牌解析，不能从请求体声明。未获授权返回 401/403。人员与组织 ID 均用十进制字符串。默认没有额外应用组织数据范围过滤：应用接口/字段授权可能覆盖整个集团的对应资源，须由管理员谨慎授予；该业务边界尚待确认。普通管理员范围独立于应用授权。

### 已实现业务接口（前缀 /api/v1）


#### 应用接口

| 方法 | 路径 |
| --- | --- |
| POST | `/persons` |
| GET | `/persons` |
| GET | `/persons/:id` |
| PATCH | `/persons/:id` |
| GET | `/person-fields` |
| GET | `/organizations` |
| GET | `/organizations/:id` |
| GET | `/persons/:id/organizations` |
| PUT | `/persons/:id/organizations/:org` |
| DELETE | `/persons/:id/organizations/:org` |
| GET | `/identity-types` |
| GET | `/persons/:id/identities` |
| PUT | `/persons/:id/identities/:type/:org` |
| DELETE | `/persons/:id/identities/:type/:org` |
| GET | `/relation-types` |
| GET | `/persons/:id/relations` |
| POST | `/persons/:id/relations` |
| DELETE | `/persons/:id/relations/:relation` |

#### 管理员接口

| 方法 | 路径 |
| --- | --- |
| GET | `/admin/me` |
| GET | `/admin/organizations` |
| POST | `/admin/organizations` |
| PATCH | `/admin/organizations/:id` |
| DELETE | `/admin/organizations/:id` |
| GET | `/admin/persons` |
| POST | `/admin/persons` |
| GET | `/admin/persons/:id` |
| PATCH | `/admin/persons/:id` |
| PUT | `/admin/persons/:id/status` |
| GET | `/admin/persons/:id/organizations` |
| PUT | `/admin/persons/:id/organizations/:org` |
| DELETE | `/admin/persons/:id/organizations/:org` |
| GET | `/admin/person-fields` |
| POST | `/admin/person-fields` |
| PATCH | `/admin/person-fields/:id` |
| GET | `/admin/identity-types` |
| POST | `/admin/identity-types` |
| PATCH | `/admin/identity-types/:id` |
| GET | `/admin/persons/:id/identities` |
| PUT | `/admin/persons/:id/identities/:type/:org` |
| DELETE | `/admin/persons/:id/identities/:type/:org` |
| GET | `/admin/relation-types` |
| POST | `/admin/relation-types` |
| PATCH | `/admin/relation-types/:id` |
| GET | `/admin/persons/:id/relations` |
| POST | `/admin/persons/:id/relations` |
| DELETE | `/admin/persons/:id/relations/:rel` |
| GET | `/admin/accounts` |
| GET | `/admin/persons/:id/account` |
| POST | `/admin/persons/:id/account` |
| PUT | `/admin/accounts/:id/status` |
| PUT | `/admin/accounts/:id/password` |
| GET | `/admin/accounts/:id/identities` |
| DELETE | `/admin/accounts/:id/identities/:login` |
| GET | `/admin/accounts/:id/sessions` |
| POST | `/admin/accounts/:id/sessions/revoke` |
| GET | `/admin/applications` |
| POST | `/admin/applications` |
| GET | `/admin/applications/:id` |
| PATCH | `/admin/applications/:id` |
| PUT | `/admin/applications/:id/oidc` |
| PUT | `/admin/applications/:id/external/:kind` |
| PUT | `/admin/applications/:id/organization-grants/:org` |
| PUT | `/admin/applications/:id/person-grants/:person` |
| PUT | `/admin/applications/:id/api-grants` |
| PUT | `/admin/applications/:id/field-grants` |
| GET | `/admin/administrators` |
| PUT | `/admin/administrators/:id` |
| GET | `/admin/audit-logs` |

#### 个人会话接口

| 方法 | 路径 |
| --- | --- |
| GET | `/me/sessions` |
| POST | `/me/sessions/revoke` |
| POST | `/me/logout` |
| POST | `/me/password` |

## 安全及边界

- 密码 scrypt 加盐哈希；统一账号与可信外部身份唯一绑定；不通过手机号、身份证号匹配结果自动认领账号。
- 注册开关与准入分离。开放注册只允许已核验的第三方身份创建新档案；已有档案须由独立可信流程核验，或由已获授权的服务端应用明确绑定。未开放公开访问、邀请注册、短信找回和手工合并。
- 应用准入按状态、个人禁止、个人允许、组织继承计算。API/字段授权默认拒绝；普通管理员仅在指定功能及组织范围内操作。组织迁移删除、应用配置、管理员配置等全局操作仅超级管理员。
- OIDC access token 为短期不透明令牌（600s），SSO 会话 24h，不签发 Refresh Token；管理后台采用 Zustand 5.1.0 + 内置 persist/createJSONStorage，统一持久化到同一标签页 sessionStorage 的 authsys-admin-session。OIDC 状态及凭证通过 StateStore 适配器存取，不重复持久化 User 实例；刷新和再次访问时恢复，并由 /api/v1/admin/me 重新校验有效性及管理员资格；无有效会话时直接发起 OIDC 登录。内置管理后台和已登记的第三方应用均在服务端校验登录身份与应用准入后自动完成 consent，不再显示手动授权确认页；字段/API 授权仍独立校验。数据库持久化协议记录及撤销标记，协议负载和平台密钥使用 AES-GCM 加密。Redis 承担交互 CSRF、登录/令牌限流及第三方短期状态。
- 应用准入按当前状态实时校验，重新授予权限时仍有效的旧令牌可能恢复访问；已撤销会话不可恢复。密码修改/状态停用与会话清理存在独立操作边界，并发中的授权变更不是跨业务事务的强一致承诺。生产前须进行专项复核。
- 人员唯一值登记使用独立 HMAC；V1.1 人员资料原值采用 AES-GCM 加密，人员/HMAC/协议存储及签名/Cookie 密钥轮换已通过独立测试。生产日志与个人信息合规、物理介质历史明文处理及生产安全仍需验收。
- 微信网页/小程序、企业微信凭证交换测试使用模拟传输，真实 AppID/Secret、平台回调域名及 HTTPS 环境尚缺。网页登录、已有账号确认绑定和新人员注册代码已实现，未通过真实平台回调；小程序原生完整登录流程未交付。不要将模拟测试标为平台联调完成。
- 组织归属由有效身份推导，子应用遵循[身份选择规范](17-identity-context.md)。人员关系不自动授权。普通应用组织范围、合并删除、账号找回和第三方平台注销边界仍待确认。

## R01–R18 验收

| 验收项 | 本地结果 |
| --- | --- |
| R01 | 空库首次初始化及重复保护通过；无多租户 |
| R02 | 25 层组织树、多节点归属、移动及环检测通过 |
| R03 | 动态字段七类型、必填与唯一配置、重建回滚通过 |
| R04 | 跨应用匹配、重复并发与冲突不覆盖通过 |
| R05 | 真实 HTTP 字段/操作权限及来源保护通过 |
| R06 | 招生场景内部服务集成通过，未新增招生模块 |
| R07 | 多组织多身份及去重通过 |
| R08 | 模拟已验证外部身份、必填个人密码注册、已有档案拒绝自动认领通过；真实微信待联调 |
| R09 | 密码/外部身份绑定、SSO 与独立准入通过；真实第三方渠道待联调 |
| R10 | 组织继承、解绑及撤销后重新检查通过 |
| R11 | 个人允许与禁止优先通过 |
| R12 | 真实 OIDC UserInfo 字段/身份投影通过 |
| R13 | 关系双向、节点筛选、独立子女查询通过 |
| R14 | Client Credentials、用户凭证及应用 API 隔离通过 |
| R15 | 超级/普通管理员 HTTP 范围与功能权限通过 |
| R16 | SSO、会话撤销和失效令牌校验通过；浏览器登录退出通过，设备矩阵及并发撤销专项待补 |
| R17 | 首次创建来源、账号来源及审计通过 |
| R18 | 未授权字段读取/修改拒绝，匹配保护通过；原值加密待实现 |

## 运维与生产前验收

本地基础设施端口只绑定回环地址。生产须使用独立数据库、Redis ACL/网络隔离、HTTPS 反向代理、精确 issuer 和 admin origin、持久受控密钥；前端构建时 VITE_OIDC_ISSUER 指向正式发行者。代理 /api 与 /oidc 到 NestJS，正确设置可信代理边界及安全 Cookie；生产代理信任配置和真实 HTTPS 未验收，不可直接将本地 HTTP 暴露公网。

备份示例（只读取当前项目数据库，文件应置于加密安全存储，限制权限）：
```bash
umask 077
docker compose -f compose.database.yml exec -T postgres pg_dump -U authsys -Fc authsys > authsys-backup.dump
```
恢复先在独立空库演练，使用 pg_restore、核对表数量和业务数据、验证契约以及对应版本的密钥；不要直接覆盖正在运行的数据库。持久保存数据库与匹配的 PERSON_UNIQUE_KEY、OIDC_STORAGE_KEY、OIDC_COOKIE_KEY、OIDC_SIGNING_JWK，禁止随意重建或提交。Redis 临时状态可丢失但登录交互须重启。正式灾备恢复与多实例压测尚未执行。

## 剩余验收门槛

真实平台第三方登录、完整小程序登录、敏感原值保护、密钥轮换、HTTPS 与部署/备份恢复、压力和安全专项、尚未明确业务规则。shadcn 官方 registry 批量组件安装超时，沿用当前本地 Button 和 React 表单/布局，未标记官方组件迁移完成。接口清单为实现路径索引，完整 OpenAPI 机器契约待补；不编造 SDK 验收。浏览器验收覆盖登录、八个导航视图、退出和桌面宽度，并追加独立库组织创建/改名/删除、动态字段创建、人员创建/修改、应用登记及 API 授权保存测试；不代表所有表单及移动端人工验收通过。

## V1.1 更新（优先于本文件此前的验收状态）

见 [08-hardening-acceptance.md](08-hardening-acceptance.md)，包含已完成的原值加密、密钥轮换、小程序扩展登录模拟、OpenAPI、官方组件、全量浏览器、备份恢复、TLS 和本地压力测试；正式环境和产品待确认事项仍未关闭。

管理后台在令牌到期前 60 秒、到期事件以及标签页恢复可见/聚焦时，使用现有 SSO Cookie 执行 OIDC prompt=none 静默续期；并发续期合并为一个请求，过期后的 API 请求先续期。标签页 sessionStorage 继续隔离，新的标签页复用服务端 SSO，无须重复输入密码。明确的会话失效/授权拒绝清除前端凭证；临时网络故障不直接清除；不自动重放写请求。部署模板仅对同源 /callback 允许 iframe，其他页面维持禁止嵌入。旧 Refresh Token 在后台启动时清除，旧浏览器记录中的对应字段读取时移除。

第三方登录配置迁移至「认证管理」；应用认证接入仅关联提供方。详情见 [全局登录提供方](12-global-auth-providers.md)。

## 当前数据库初始化（v0.2.8）

仅保留 20261208T0943_initial_unified_person_account 与当前契约快照，新库一次性创建现行结构。旧迁移及快照不再维护，不支持原地升级或旧数据兼容。已初始化的当前契约库正常启动；不匹配的旧库需备份后另行安排重建，不自动删除业务数据。正常密钥轮换保留。
