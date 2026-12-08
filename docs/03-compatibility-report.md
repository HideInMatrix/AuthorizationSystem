# 技术栈兼容性验证报告

日期：2026-12-01  
状态：基础工程和 Prisma 8 数据库联调通过；协议、浏览器及测试工具验收待完成  
依据：已审核的需求说明书及技术选型说明 V0.2。

## 1. 环境

用户已通过 NVM Desktop 指定 Node 24.x。MCP 非交互 Shell 默认 PATH 未包含 NVM Desktop 和 Docker 凭证工具，显式设置本次命令 PATH 后恢复执行，不修改系统全局配置。

- Node.js：24.22.3（宿主机，仅用于查询 npm 元数据）
- npm：11.19.1；pnpm：11.25.0
- Docker Engine：29.0.1；Docker Compose：2.40.3
- 运行目标：前端、后端、数据库和 Redis 全部容器化。

## 2. npm 官方仓库版本查询

以下为本机 npm view 查询结果，不代表已安装或联调成功。

| 包 | 版本 |
| --- | --- |
| typescript | 7.0.2 |
| @nestjs/core | 12.6.3 |
| react | 19.3.1 |
| vite | 8.4.0 |
| unocss | 66.13.0 |
| tailwindcss | 4.3.5 |
| lucide-react | 1.85.0 |
| shadcn | 4.23.1 |
| prisma（CLI） | 8.0.0-rc.36 |
| @prisma/orm-framework | 8.0.0-rc.25 |
| @prisma/orm-postgres | 8.0.0-rc.25 |
| @prisma/orm-toolchain | 8.0.0-rc.25 |
| @prisma/client（旧版包） | 7.10.1 |

Prisma 8 CLI 要求 Node ^22.18.0 或 ^24.11.0 或 >=26.0.0；NestJS core 12.6.3 要求 Node >=20。宿主机 Node 24.22.3 满足两者的 Node 版本声明。容器实际 Node 版本仍需验证。

Prisma 8 为 RC，不能直接沿用 Prisma 7 的 @prisma/client、generate、migrate dev 等工作流。CLI 和 ORM 库实际发布编号不同，应根据对应版本依赖和官方说明选择一致的 ORM 库版本；本次不锁定生产依赖。官方参考：
- https://www.prisma.io/docs/orm/release-status
- https://www.prisma.io/docs/orm/versioning-and-support
- https://www.prisma.io/docs/orm/supported-databases

## 3. 实际容器测试

测试使用独立临时容器、无网络访问、无宿主机端口映射和临时文件系统。不使用其他项目数据库。

| 项目 | 结果 | 实测依据 |
| --- | --- | --- |
| PostgreSQL 18.7-alpine | 通过 | 启动，连接 SQL，事务开始/回滚，创建临时表，BIGINT 写入与读取 |
| BIGINT 数据库精度 | 通过 | 1985327600123456789 原值写入，转文本读取保持相同 |
| Redis 7.4.8-alpine | 通过 | PING 返回 PONG，SET EX 返回 OK，GET 返回 ok，DEL 返回 1 |
| 测试容器清理 | 通过 | 按测试名称查询无残留容器 |
| node:24-bookworm-slim | 阻塞 | PATH 问题已解决；三次镜像拉取分别在 40、50、25 秒执行时限内未完成；本地尚无完整 Node 镜像 |

## 4. 待完成的验收

- Node 24 镜像拉取与容器内实际版本确认。
- TypeScript 7.0.2 + NestJS 12 的安装、编译、装饰器元数据、依赖注入和 HTTP 启动测试。
- Prisma 8 对 PostgreSQL 18 的契约、迁移、CRUD、关系查询、事务和 BIGINT 测试。
- React 19 + Vite 8 + TypeScript 7 的类型检查和生产构建。
- UnoCSS、Tailwind v4、shadcn/ui 与 lucide-react 的联合构建和样式检查。
- OAuth/OIDC 实现库及应用/用户认证流程验证。

## 5. 结论

PostgreSQL 和 Redis 独立运行验证已通过，npm 包可用性已核查。Node 镜像拉取尚未完成，因此不能宣称前后端技术组合、Prisma 8 或完整容器方案已验收。保持用户指定的主版本，不降级、不在宿主机安装业务依赖。待阻塞解除后继续最小容器联调，再进入数据库设计。

本轮未搭建正式工程、创建业务数据库或实施业务功能。

## 6. 本地基础工程复验（最新）

用户要求本地启动前后端，Node 镜像下载已不再是开发阻塞。前后端通过 Node 24.22.3、pnpm 11.25.0 本地运行，仅数据库与 Redis 使用 Docker。

| 项目 | 实际结果 |
| --- | --- |
| pnpm Workspace | 依赖安装成功；仅批准 esbuild 构建脚本，锁文件通过 pnpm 供应链政策检查 |
| TypeScript 7.0.2 + NestJS 12.6.3 | 类型检查及编译通过；运行时依赖注入、HTTP 健康检查成功 |
| React 19 + Vite 8.4.0 | 类型检查与生产构建通过，开发 HTTP 访问成功 |
| UnoCSS / Tailwind v4 / lucide-react | 联合构建成功，输出 CSS 中确认 uno-flex 工具类 |
| shadcn/ui | 已配置 components.json、主题 CSS 和本地基础 Button；尚未通过官方 registry 安装组件或完成浏览器视觉验收 |
| 前端代理 | /api/health 直连及 Vite 代理均返回 status=ok |
| PostgreSQL + Redis | 独立项目容器健康，数据库 SQL 与 Redis PING 通过 |
| Prisma 8 | 包安装及 CLI --version 通过；迁移、CRUD、关系与事务尚未进行 ORM 联调 |

本次未使用其他项目的数据卷；CRM 的数据库和 Redis 容器保持运行。基础工程不包含认证及其他业务功能。需要在数据库方案实施前完成 Prisma 8 实际 API 及最小联调，认证库选型及协议验收仍待任务阶段处理。

## 7. Prisma 8 独立数据库联调（最新）

本次采用已安装的软件包及包内 Prisma 8 官方参考资料，不使用 Prisma 7 的 Client API。

- Node.js 24.22.3 / TypeScript 7.0.2
- Prisma CLI 8.0.0-rc.36 / @prisma/orm-postgres 8.0.0-rc.25
- PostgreSQL 18.7，通过本项目 127.0.0.1:15432 端口连接。

| 测试 | 结果 |
| --- | --- |
| Contract PSL 与生成类型 | 通过，contract emit 生成 contract.json 和 contract.d.ts |
| 正式迁移 | 通过，migration plan 从空契约生成 6 个操作，db migrate 执行成功 |
| 契约一致性 | 通过，迁移后及 CRUD 后 db verify 均匹配 |
| 类型检查与真实 ORM CRUD | 通过，编译后在 Node 中执行 |
| 关系 | 通过，include 查询一对多 |
| 唯一约束 | 通过，重复 label 写入被拒绝 |
| 外键保护 | 通过，存在子记录时删除父记录被拒绝 |
| 事务 | 通过，提交持久化、主动抛错回滚 |
| BIGINT | 通过，1985327600123456789n 原值读回并转十进制 JSON 字符串 |

可复现命令：pnpm infra:up && pnpm test:prisma。

测试契约与断言位于 tests/server/prisma-compat/；运行脚本位于 tests/server/scripts/prisma-compat.mjs。每次运行创建随机命名的临时数据库和临时工作目录，结束时清理。不对 authsys 正式开发库创建表。PSL 文件需使用 // use prisma-8 声明；使用 prisma/config 与 @prisma/orm-postgres/config，运行时采用 @prisma/orm-postgres/runtime，不使用 @prisma/client。RC 版本的升级及正式数据模型仍需后续评审。P0-05 已通过。

## 8. 并发唯一性补测

P1 设计阶段扩充 test:prisma：两个事务同时创建相同唯一 label、不同 BIGINT 主键的父记录及其子记录。实测一个事务提交、另一个失败，最终只存在一个父记录与对应子记录，无孤儿记录。契约校验继续通过。正式 authsys 数据库 public 表数为 0，临时测试库数为 0。该测试仅证明通用唯一约束和事务原子性，尚未证明人员动态唯一规则及匹配重试业务实现正确。

## 9. 正式核心模型迁移验证

Prisma 8 初始核心模型 19 张表、101 项操作。独立测试库完成迁移、契约校验、19 表模拟数据写入、12 项约束测试、ORM 人员组织关联查询、BIGINT ID codec 校验。修正测试对 PostgreSQL RESTRICT 错误 SQLSTATE 的捕获后全部通过。测试库已清理；项目本地 authsys 开发库已执行初始迁移，db verify 匹配；public 表数 19，人员、组织、账号数据各 0 条。未执行生产部署或初始化业务数据。Prisma CLI 仍提示未同步 agent skills，此提示不影响实测迁移和运行。

## 10. P2-01 基础能力回归

pnpm typecheck、pnpm build、pnpm test:db 全部通过。独立库重放两次迁移（102 项操作），原 19 表及 12 项约束回归通过；新增测试验证雪花 ID 位布局和边界、80 个并发发号、同 worker 两客户端、不同 worker、独立 Node 进程重启、时钟回拨、序列耗尽后的下一毫秒分配、ID 编解码；应用来源字段、成功审计同事务、业务失败回滚和单独失败日志、拒绝日志、审计写入失败回滚业务、拒绝非 OperationSource 对象、关闭连接后查询失败均通过。pnpm dev 启动后通过 Vite 代理成功访问 /api/health，测试进程已停止。开发库 db verify 通过，snowflake_state 和 audit_log 均无测试数据，临时库数量 0。

仍未验收生产数据库灾备/吞吐、真实凭证认证、业务权限和浏览器视觉，不将基础能力测试等同于完整业务验收。

## 11. P2-02 组织模块回归

pnpm test:db 独立数据库测试全部通过：并发初始化仅一个根、节点新增改名移动、祖先后代及根/环保护、25 层树、两客户端相反方向并发移动仅一个成功、人员多节点幂等绑定/解绑、身份保护、五类引用限制及归属审计记录目标节点。pnpm typecheck、pnpm build、pnpm db:verify 及 pnpm dev 前后端健康检查通过，OrganizationModule 实际初始化成功。开发库 20 张 public 表，组织、人员、审计数据各 0；临时测试库 0。未新增迁移，未开放业务 HTTP 接口；尚无真实鉴权和管理页面验收。

## 12. P2-03 人员模块回归

pnpm test:db 独立库回放两次迁移及既有基础/组织测试全部通过；新增人员测试验证 12 并发创建、已有档案匹配不覆盖、跨人员唯一冲突、空值、七种字段、精确十进制、部分更新、停用历史、必填与选项约束、唯一登记重建失败回滚、密钥不匹配拒绝、来源及实际匹配审计、稳定分页。曾发现 Prisma 8 RC ORM 删除不满足批量清理登记需求，改用带 WHERE 的参数化 DELETE 后完整回归通过。pnpm typecheck、pnpm build、pnpm db:verify 通过，pnpm dev 健康检查通过，PersonModule 成功初始化，测试进程已停止。正式库 20 表，person/person_field/person_unique_value/audit_log 行数均为 0，临时测试库数量 0。真实应用授权、敏感原值加密、密钥轮换及吞吐未验收。

## 13. P2-04 身份及关系模块回归

pnpm test:db 全量独立库测试通过，新增身份类型并发创建、节点身份幂等、同人多节点多身份、登录投影、停用类型历史及归属独立测试；新增正反向并发提交同一关系、双向名称、直接关系查询、目标身份节点筛选、分页、停用与删除保护、审计测试。pnpm typecheck、pnpm build、pnpm db:verify 通过，pnpm dev 健康检查及 AffiliationModule 初始化通过，测试进程已停止。正式开发库 public 表数 20，身份及关系四表行数均为 0，临时库数量 0。未新增迁移；真实权限及 HTTP/UI 验收未完成。

## 14. P2-05 招生场景集成验收

新增 tests/server/enrollment/integration.mjs。复用 core-schema-test.mjs 的临时数据库迁移、校验和清理流程，--enrollment 模式使用独立空库；pnpm test:enrollment 单独运行，pnpm test:db 包含基础回归及本场景，两者分别使用随机命名的临时数据库。

| 场景 | 实测结果 |
| --- | --- |
| 入学前家长账号注册 | 仅两位已注册家长账号；学生、身份、组织归属、人员关系及应用准入记录均未自动生成 |
| 两个招生应用重复录入 | 返回同一人员 ID，不覆盖资料及首次创建应用 |
| 第一位学生正式入学 | 一位学生档案、两位家长关系，另一学生尚未创建 |
| 第二位学生正式入学 | 共四位人员、五条直接归属、六条身份、三条关系 |
| 重复同步与反向提交 | 人员、归属、身份及关系数量不增加 |
| 多身份登录投影 | 同一人员第一学校教师/家长及第二学校家长三条身份；仅返回 code、name、organizationId、organizationName |
| 子女独立查询 | 按学校节点分别获取对应子女；另一位家长仅关联第一位学生 |
| 来源审计 | 首次来源保持，另一应用匹配记录可追溯 |
| 应用准入 | 全流程未自动创建个人或组织应用授权 |

本测试模拟外部招生系统在正式入学后才调用中心的顺序，不代表中心自行识别或验证入学状态；不增加招生业务服务。两应用记录以测试夹具直接创建，调用方来源以内部可信主体模拟，不验证真实应用凭证。人员、组织、身份、关系变更调用已实现的真实服务。归属及身份分别显式建立，未确认自动联动规则。账号注册、微信绑定、真实 OIDC 登录、HTTP 字段和操作鉴权不在本次验收，后续 P3/P4 补测。同步重试测试覆盖已成功操作的重复调用，不代表多接口工作流具备跨请求原子性。

pnpm typecheck、pnpm build、pnpm test:enrollment、pnpm test:db、pnpm db:verify 均通过。开发库 public 表数 20；人员、组织、账号、人员身份、人员关系均为 0；临时测试数据库数量 0。无新增迁移或生产业务代码。P2 内部服务阶段完成。

## 2026-12-01 P3–P6 本地收尾验证

- 已安装 oidc-provider 9.15.1、oidc-client-ts 3.5.0、Playwright Core 1.65.1。新增协议配置/记录及外部提供方配置迁移，开发库 22 表，db:verify 通过。
- pnpm typecheck、build、test:db 均实际通过，含基础、招生、账号授权、真实 OIDC/HTTP、外部凭证交换模拟测试。
- pnpm test:browser 在真实本机 Chromium 使用独立临时库，初始化、重复保护、OIDC 登录、八个导航视图及退出、1440x900 无横向溢出检查通过。修复同源 Origin 与合法回调 CSP 问题。
- 官方 shadcn registry 安装超时；真实微信/企业微信平台、原生小程序完整登录、生产 HTTPS、灾备及敏感原值保护未验收。

## 网页初始化调整
首次启动空库生成一次性随机 URL，浏览器提交初始化，成功跳转登录页；错误链接、跨来源 POST、成功后重放及重复初始化保护通过 Chromium 集成测试。原 CLI 初始化命令保留为内部维护备用。

## 2026-12-01 初始化后的浏览器操作验收

用户自行初始化后，当前登录后台八个菜单均可访问；只读检查根组织、初始账号/人员、基础字段、管理员和审计；个人账号页面可见会话及密码修改控件，未读取安全字段或修改真实业务数据。恢复用户原组织新建表单。独立 Chromium 临时库新增实测：组织创建/改名/删除、动态字段创建、人员创建/修改、应用登记及 API 权限保存，逐项验证数据库记录。修复 HTML pattern 的 v 模式连字符转义；Vite 测试使用独立缓存/端口，显式绕过同项目开发锁。pnpm test:browser、typecheck、build 通过，临时库清理完毕。构建触发开发后端 watch 短暂重启，最终健康检查及网页 HTTP 200 正常。未全面覆盖全部页面操作、真实第三方渠道及生产安全验收。

## 应用编码移除
前后端及数据库移除 application.code，新增迁移 remove_application_code，仅删除该列及唯一约束。迁移前应用数为 0；迁移后组织、人员、账号各 1，临时数据库 0。pnpm typecheck、build、test:db、test:browser、db:verify 均通过。浏览器验证无编码输入即可登记应用及保存授权。

## V1.1 安全加固回归

最终 typecheck、build、test:db、test:openapi、test:browser、test:backup-load、test:https、db:verify 通过。生产依赖审计本次无已知漏洞。人员资料及密钥轮换、小程序模拟端点、75 操作 OpenAPI、官方 shadcn 六组件、独立库灾备及 HTTPS 基线详细证据见 08-hardening-acceptance.md。正式外部平台、生产及产品待确认规则不标为完成。

## 独立授权测试应用与应用 URL

新增 application.url 可空列，迁移与契约一致。tests/test-app 独立 Node 后端 + openid-client 6.9.1，不使用中心数据库。pnpm test:app 使用真实管理员 HTTP API、浏览器登录、用户/应用/匿名令牌；组织继承、个人允许/禁止优先、字段过滤、非法写入拒绝、获准写入、实时撤销、应用停用通过。URL 登记/修改/非法地址拒绝通过；后台真实浏览器表单登记和修改 URL 通过，OpenAPI 75 操作校验及类型检查通过。开发库登记一项默认拒绝、无 API/字段授权的测试应用，客户端密钥仅保存于忽略 Git 的 tests/test-app/.env。

## 共享人员账号主键

用户确认删除独立账号 ID，account.person_id 为 PK/FK。通过非空旧结构数据库迁移专项（pnpm test:shared-id）、全量 test:db、test:openapi、test:browser、test:app、typecheck 及 db:verify。真实开发库已备份后应用 19 操作迁移，密码哈希、账号状态和应用数量比对一致，旧协议记录清零，临时库清理完毕。

## UserInfo 统一标识

按用户确认删除 OIDC profile claim personId，管理员及第三方 UserInfo 仅以 sub 标识人员。独立测试应用使用已验证 ID Token sub，不保存重复人员 ID，支持直接以 sub 请求人员接口。pnpm typecheck、test:oidc（含小程序模拟）、test:app、test:browser 均通过。普通人员业务 DTO 与权限规则不变，无数据库迁移。

## 企业微信工作台免登

参照 CRM 工作台 H5 流程新增机密应用 API start 及扩展 grant，复用企业微信平台身份、统一 sub 和会话，未修改 CRM。pnpm typecheck 和 test:oidc 已通过真实 HTTP 测试（平台交换模拟）；无实际平台联调及现有 CRM 身份映射迁移。

## VO 统一返回

参考用户文章的 ResultVO/VOUtils，统一 REST 成功、异常、健康及初始化状态；保留 HTTP 状态和原有 OAuth/OIDC 协议格式。管理员前端统一解包，测试应用保留原始响应展示。OpenAPI 76 操作、独立测试应用及 Chromium 回归通过。详见 10-response-vo.md。

## VO HTTP 200 统一约定

按用户最新要求取消独立业务错误码，REST 成功与失败均 HTTP 200；code=0 或原 HTTP 错误状态，msg 由后端处理。类型检查、VO、76 操作 OpenAPI、OIDC、独立测试应用、浏览器及 HTTPS 回归均通过。OAuth/OIDC 保持原协议。

## 管理后台会话恢复与启动容错

管理后台 OIDC userStore 改为标签页级 sessionStorage（不保存密码、不使用 localStorage），恢复后由后端管理员接口验证；同标签页刷新及再次访问不重复登录。没有有效会话时自动跳转实际 OIDC 登录，初始化未完成保持初始化提示，认证失败才显示重试。初始化状态请求对暂时失败有限重试，失败后显示重新连接，不再无限显示检查中；管理员验证临时失败保留凭证并支持重试。退出、过期或业务 code=401 清除本地凭证。真实 Chromium 独立库测试覆盖模拟 502、刷新及重新访问、退出、业务交互。sessionStorage 中的令牌可被同源脚本读取，须继续防范 XSS；现有短期令牌有效期不变。

开发服务实际复现代理 502：watch 旧进程退出时仍有未释放的 HTTP 连接，端口已停止监听而新进程未启动。main.ts 增加有界关闭流程，正常清理 Nest 资源，2 秒后关闭剩余连接，8 秒兜底退出。实际保持未完成 HTTP 请求并触发编译输出 watch 重启，确认新进程及 5173 代理恢复 HTTP 200。

## Zustand 统一持久化及内置后台授权确认

安装 zustand 5.1.0（persist 为内置中间件），新增 apps/admin-web/src/stores/auth.store.ts。OIDC 状态和凭证均通过协议 StateStore 适配器进入同一 Zustand persist sessionStorage 记录 authsys-admin-session；旧 oidc.* 数据按需迁移并移除原记录。运行时 User、ready、error、forceLogin 不重复持久化，管理员权限始终请求后端。内置 authsys-admin 自动完成 consent，仍验证管理员资格、Grant 归属并签发标准 OIDC 令牌；第三方应用不改变交互。类型检查、OIDC 回归（首个第三方 consent=1，内置管理员 consent=0）、浏览器、独立测试应用、前端构建均通过。未修改 CRM，无数据库迁移。

## 全部应用取消重复授权确认（最新约定）

覆盖此前仅内置后台自动 consent 的限制。登记的第三方应用同样通过身份和准入检查后自动完成 OIDC Grant。删除手动确认页面，保留旧页面提交的兼容处理。typecheck、test:oidc、test:app 通过；已验证第三方首次登录和 SSO 无确认页、未授权不签发 code、字段过滤及会话撤销不变。无数据库迁移。

## 标签页切换与令牌静默续期

原访问令牌 600 秒、无自动续期，后台定时器延迟可能在切回标签页时触发过期。改用既有 SSO 的静默授权码续期，保留 Zustand sessionStorage 与原令牌有效期，无新增 refresh token。真实 Chromium 双标签页、模拟客户端时间跨过到期前及过期后、退出后另一标签页无法续期均通过；未实际等待 10 分钟，未复现用户原浏览器的精确失效时间。Caddy 模板只允许同源 callback iframe，实际生产部署未联调。

## 双 Token 与 SSO（已撤回的历史方案）

覆盖此前 iframe 静默续期。所有用户授权签发 session-bound rotating Refresh Token，绝对期限 24h，Access Token 600s，Client Credentials 不签发 Refresh Token。原子消费、相关授权撤销、令牌写入校验支持并发重放防护。OIDC 专项、Chromium 多标签页独立凭证/模拟到期前后直接续期/退出、独立测试应用轮换、typecheck 均通过。无需迁移，真实平台及生产多实例未联调。

## 撤回 Refresh Token（最新约定）

移除 refresh grant、签发、轮换及专用重放逻辑；保留原有访问令牌、授权码防重放、SSO、应用准入、会话撤销、VO 与 Zustand。启动时仅删除旧 RefreshToken 记录，浏览器读写时移除旧 refresh_token 字段。恢复管理后台 SSO 静默续期；第三方应用自行管理业务会话，测试应用删除续期按钮。typecheck、test:oidc、test:browser、test:app 均通过，无数据库迁移。保留一般 Access Token 签发时的 Grant 有效性校验及旧请求 401 不清除已更新凭证的保护。

## 全局登录提供方

两表迁移已应用至开发库，先做受限权限备份；旧平台配置为空，原应用 Client Secret 密文比对不变。隔离测试验证旧加密配置导入、复用、停用、关联隔离、密钥轮换、浏览器操作及独立应用回归。OpenAPI 80 操作通过，生产平台未联调。
