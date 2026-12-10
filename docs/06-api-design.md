# REST API 接口设计（v0.2.8）

本文件为当前接口概要，完整请求/响应、枚举及操作定义唯一来源为 [openapi.ts](../apps/server/src/http/openapi.ts)，运行时文档 /api/docs/、/api/docs/openapi.json；OIDC 标准端点以 /oidc/.well-known/openid-configuration 为准。

## 1. 通用契约

业务 JSON 使用 UTF-8、camelCase，所有 BIGINT ID 为字符串，时间使用 ISO 8601 UTC。业务响应 HTTP 200，统一 {code,msg,data}；成功 code=0、msg=接口调用成功，失败 code 为对应错误状态且 data=null。OAuth/OIDC、HTML、文档资源不包装。PATCH 未提交字段保持不变，null 仅用于明确可空字段。字段读取默认拒绝，未授权字段省略。错误不披露堆栈、数据库原文或凭证。

后台人员、账号、人员关系、审计日志、应用授权人员五种分页接口均返回 data={items,total}。page/pageSize 默认 1/20，最大 pageSize=100；total 为同一查询权限及过滤条件下的真实总数，即使请求页为空也返回总数。不支持 includeTotal 或旧数组返回格式。非分页配置列表及业务应用接口保持当前契约。

## 2. 鉴权与人员来源

管理员按能力与组织范围操作，超级管理员管理全局配置；业务应用凭证和用户凭证独立校验接口权限、字段权限及应用准入。Person.id 是统一人员 ID 和 sub；账号、管理员、会话接口均操作该主体，不另建账号表。密码登录名为规范邮箱或手机号（E.164 或大陆手机号）；明确的唯一密码索引不构成手机号归属证明。

人员和账号筛选 creationMethod、registrationMethod、registeredAppId、status、registeredFrom、registeredTo；人员另支持 createdAppId、personId（权限范围内的完整 BIGINT 字符串精确定位）、organizationId（仅匹配当前组织的直属归属，不含下级；普通管理员需同时具备 organization.read、person.read 且组织在管理范围内）。创建方式为 registration/application/administrator/system，注册渠道只接受注册表声明的实际可注册渠道；两者独立。注册时间/应用只在自主注册时返回；保留创建来源。普通管理员按 account.read 和组织范围读取注册信息。

后台审计支持 action（忽略大小写包含匹配）、resource（精确资源类型）、result（精确结果）、from、to（YYYY-MM-DD，UTC 起始含/截止不含）。筛选后同一查询返回 items 和 total，仍要求超级管理员权限。

## 3. 认证与应用接入

应用持久化 channelPolicy（login/registration/autoGrant），无历史策略回退。全局认证提供方和应用关联分离，Secret 不随普通配置返回；专用超级管理员查看操作审计并禁止缓存。机密客户端创建时生成 Secret，轮换需完整应用名称确认。应用停用后才删除，提供方停用且无关联才删除；人员停用后删除并保护本人和超级管理员。

业务应用使用 OIDC Authorization Code + PKCE S256，验证 state、nonce、签名、iss、aud、exp，以 sub 建立自管会话。企业微信工作台由业务发起标准流程，增加 authsys_workbench=1、prompt=login；中心验证真实平台身份和准入后签发。独立工作台扩展 grant 及小程序 grant 的完整参数见 [工作台](09-wecom-workbench.md)、[多渠道](13-multi-channel-login.md)。中心不签发 Refresh Token。协议签发、会话边界见 [令牌生命周期](11-token-lifecycle.md)。

## 4. 当前接口清单

从 OpenAPI 生成，共 92 个 HTTP 操作；具体参数及权限以对应实现为准。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/v1/persons` | 授权创建或匹配人员；新增须提交个人密码 |
| GET | `/api/v1/persons` | 人员列表 |
| GET | `/api/v1/persons/{id}` | 人员详情 |
| PATCH | `/api/v1/persons/{id}` | 修改人员 |
| GET | `/api/v1/person-fields` | 字段配置 |
| GET | `/api/v1/organizations` | 组织列表 |
| GET | `/api/v1/organizations/{id}` | 组织详情 |
| GET | `/api/v1/persons/{id}/organizations` | 组织归属 |
| PUT | `/api/v1/persons/{id}/organizations/{org}` | 绑定归属 |
| DELETE | `/api/v1/persons/{id}/organizations/{org}` | 解除归属 |
| GET | `/api/v1/identity-types` | 身份类型 |
| GET | `/api/v1/persons/{id}/identities` | 人员身份 |
| PUT | `/api/v1/persons/{id}/identities/{type}/{org}` | 绑定身份 |
| DELETE | `/api/v1/persons/{id}/identities/{type}/{org}` | 移除身份 |
| GET | `/api/v1/relation-types` | 关系类型 |
| GET | `/api/v1/persons/{id}/relations` | 人员关系 |
| POST | `/api/v1/persons/{id}/relations` | 建立关系 |
| DELETE | `/api/v1/persons/{id}/relations/{relation}` | 移除关系 |
| GET | `/api/v1/admin/me` | 当前管理员 |
| GET | `/api/v1/admin/organizations` | 组织树 |
| POST | `/api/v1/admin/organizations` | 创建下级组织 |
| PATCH | `/api/v1/admin/organizations/{id}` | 修改组织 |
| DELETE | `/api/v1/admin/organizations/{id}` | 删除组织 |
| GET | `/api/v1/admin/persons` | 人员列表 |
| GET | `/api/v1/admin/persons/registration-fields` | 内置应用注册字段、登录字段及表单版本 |
| POST | `/api/v1/admin/persons` | 创建人员及个人密码凭证 |
| GET | `/api/v1/admin/persons/{id}` | 人员详情 |
| PATCH | `/api/v1/admin/persons/{id}` | 修改人员 |
| DELETE | `/api/v1/admin/persons/{id}` | 永久删除已停用人员及其登录、授权和关系 |
| PUT | `/api/v1/admin/persons/{id}/status` | 人员状态 |
| GET | `/api/v1/admin/persons/{id}/organizations` | 人员归属 |
| PUT | `/api/v1/admin/persons/{id}/organizations/{org}` | 绑定归属 |
| DELETE | `/api/v1/admin/persons/{id}/organizations/{org}` | 解除归属 |
| GET | `/api/v1/admin/person-fields` | 人员字段 |
| POST | `/api/v1/admin/person-fields` | 新建字段 |
| PATCH | `/api/v1/admin/person-fields/{id}` | 修改字段 |
| GET | `/api/v1/admin/identity-types` | 身份类型 |
| POST | `/api/v1/admin/identity-types` | 新建身份类型 |
| PATCH | `/api/v1/admin/identity-types/{id}` | 修改身份类型 |
| GET | `/api/v1/admin/persons/{id}/identities` | 人员身份 |
| PUT | `/api/v1/admin/persons/{id}/identities/{type}/{org}` | 绑定身份 |
| DELETE | `/api/v1/admin/persons/{id}/identities/{type}/{org}` | 移除身份 |
| GET | `/api/v1/admin/relation-types` | 关系类型 |
| POST | `/api/v1/admin/relation-types` | 新建关系类型 |
| PATCH | `/api/v1/admin/relation-types/{id}` | 修改关系类型 |
| GET | `/api/v1/admin/persons/{id}/relations` | 人员关系 |
| POST | `/api/v1/admin/persons/{id}/relations` | 建立关系 |
| DELETE | `/api/v1/admin/persons/{id}/relations/{rel}` | 移除关系 |
| GET | `/api/v1/admin/accounts` | 账号列表 |
| GET | `/api/v1/admin/persons/{id}/account` | 人员登录信息 |
| PUT | `/api/v1/admin/accounts/{id}/status` | 账号状态 |
| PUT | `/api/v1/admin/accounts/{id}/password` | 重置密码 |
| GET | `/api/v1/admin/accounts/{id}/identities` | 登录身份 |
| DELETE | `/api/v1/admin/accounts/{id}/identities/{login}` | 解绑登录身份并撤销相关会话 |
| GET | `/api/v1/admin/accounts/{id}/sessions` | 账号会话 |
| POST | `/api/v1/admin/accounts/{id}/sessions/revoke` | 强制下线 |
| GET | `/api/v1/admin/applications` | 应用列表及协议配置摘要 |
| POST | `/api/v1/admin/applications` | 登记应用 |
| GET | `/api/v1/admin/registration-sources` | 历史来源应用列表 |
| GET | `/api/v1/admin/applications/{id}/members` | 应用授权人员及注册来源 |
| GET | `/api/v1/admin/persons/{id}/applications` | 人员应用授权关系 |
| GET | `/api/v1/admin/applications/{id}` | 应用详情 |
| PATCH | `/api/v1/admin/applications/{id}` | 修改应用 |
| DELETE | `/api/v1/admin/applications/{id}` | 永久逻辑删除已停用应用并撤销凭证 |
| PUT | `/api/v1/admin/applications/{id}/oidc` | 保存协议配置（保留已有密钥） |
| GET | `/api/v1/admin/authentication-capabilities` | 已注册适配器的公开配置元数据与渠道能力 |
| GET | `/api/v1/admin/auth-providers` | 全局登录提供方列表 |
| POST | `/api/v1/admin/auth-providers` | 创建登录提供方 |
| POST | `/api/v1/admin/applications/{id}/secret` | 查看应用密钥 |
| POST | `/api/v1/admin/applications/{id}/secret/rotate` | 重新生成应用密钥 |
| POST | `/api/v1/admin/auth-providers/{id}/secret` | 查看平台 Secret |
| PATCH | `/api/v1/admin/auth-providers/{id}` | 修改登录提供方配置（平台标识变更须确认） |
| DELETE | `/api/v1/admin/auth-providers/{id}` | 删除已停用且未被应用关联的提供方 |
| PUT | `/api/v1/admin/applications/{id}/auth-providers/{provider}` | 关联或解除全局登录提供方 |
| PUT | `/api/v1/admin/applications/{id}/organization-grants` | 批量调整组织直接准入授权 |
| PUT | `/api/v1/admin/applications/{id}/organization-grants/{org}` | 单项组织准入 |
| PUT | `/api/v1/admin/applications/{id}/person-grants/{person}` | 个人准入 |
| PUT | `/api/v1/admin/applications/{id}/api-grants` | 覆盖接口授权 |
| PUT | `/api/v1/admin/applications/{id}/field-grants` | 覆盖字段授权 |
| GET | `/api/v1/admin/administrators` | 管理员列表 |
| PUT | `/api/v1/admin/administrators/{id}` | 配置管理员 |
| GET | `/api/v1/admin/audit-logs` | 审计日志 |
| POST | `/api/v1/auth/wecom/workbench/start` | 企业微信工作台免登授权地址 |
| GET | `/api/v1/me/profile` | 个人中心身份、管理权限及自己的账号信息 |
| GET | `/api/v1/me/sessions` | 个人会话 |
| POST | `/api/v1/me/sessions/revoke` | 撤销会话 |
| POST | `/api/v1/me/logout` | 退出当前会话 |
| POST | `/api/v1/me/password` | 修改密码 |
| GET | `/api/health` | 健康检查 |
| GET | `/api/setup-status` | 首次初始化状态（不返回初始化链接） |

## 5. 错误及验收

详见 [统一响应与错误码](10-response-vo.md)。变更接口必须同步控制器、前端类型和 OpenAPI，并运行 pnpm test:openapi。旧返回格式不作为当前接口契约。

### 内置认证中心应用

应用列表及详情新增 system 布尔字段。system=true 的记录（保留 ID "1"）为认证中心自身，OIDC clientId 固定 authsys-admin，回调由 ADMIN_WEB_URL 确定。PATCH 接受 channelPolicy 和 registrationPolicy，其中 password、sso 必须保留，autoGrant 为空，registration 可按支持的渠道配置，其余登录项限网页登录及已实现的企业微信工作台免登渠道；使用既有 PUT /admin/applications/{id}/auth-providers/{provider} 关联提供方。禁止删除、停用、修改 OIDC 客户端、设置业务 API/组织/人员授权；允许使用既有 field-grants 接口配置自主注册字段。业务客户端与内置应用配置互相独立。不新增表或字段，不改变原 OIDC 协议标识。

### 统一认证能力与渠道配置元数据

GET /api/v1/admin/authentication-capabilities 保留 providers、channels，并增加 policyProfiles.business 与 policyProfiles.center。每个 profile 返回 allowedLogin（可选登录渠道 ID）、requiredLogin（固定启用的登录渠道 ID）、operations（login / registration / autoGrant 中适用的操作）、defaultPolicy（完整三数组默认策略）。新增应用使用 business.defaultPolicy；内置应用使用 center 约束，后端保存时复用同一 profile 校验。渠道描述仍由 AuthenticationRegistry 生成，新适配器不应新增前端硬编码渠道表。该元数据仅用于配置 UI 与策略约束，不替代每次实际认证、注册、准入时的后端校验。已有业务应用策略与数据库契约不变。

认证能力元数据增加 secureIssuer（当前 OIDC issuer 是否为 HTTPS）；内置应用允许 wecom_workbench，仍以同一 providerKind=wecom_web 关联。固定公开客户端通过标准 OIDC authsys_workbench=1 + prompt=login + PKCE 发起中心专用工作台认证，不增加 Client Credentials 或业务扩展 grant。

### 个人第三方身份管理

- GET /api/v1/me/identities：返回本人绑定列表、secure（HTTPS 可验证状态）和可绑定的内置应用网页提供方（id、name、label、bound）。不返回平台凭证或第三方 subject。
- POST /api/v1/me/identities/start：请求 providerId，返回平台授权地址、浏览器验证器与有效期。仅中心个人或管理员会话可发起。
- GET /oidc/identity-binding/callback：交换真实平台身份，返回固定后台地址及短期确认票据；不建立绑定，不切换登录账号。回调状态一次性使用。
- POST /api/v1/me/identities/finish：提交 ticket 和 verifier，由服务端验证当前账号、原会话、短期凭证、提供方与渠道版本，并在事务中绑定本人；不接受目标人员 ID 或手工平台身份。
- DELETE /api/v1/me/identities/{id}：仅解除本人绑定，返回 reauthRequired。复用最后登录方式保护、会话撤销及审计，不允许操作他人身份。

### 会话列表应用名称

个人及管理员会话列表共用 Session DTO：clients 为对象数组，每项包含 clientId 和 name（实时应用名称，无法解析时 null）。内置 authsys-admin 映射保留应用 ID 1。仅解析当前人员会话实际记录的客户端，不读取或返回应用密钥及完整应用目录；应用改名即时反映，应用停用/删除的协议撤销逻辑不变。此字段表示会话内授权记录，不代表业务应用自身会话实时在线。

管理端新建及认证接入页面统一由 channelPolicy.registration 推导 registrationPolicy，并在同一请求提交两者；非空为 open，空为 closed。基本设置不再独立提交 registrationPolicy。保留服务端应用级注册门槛及既有 API 契约；注册最终仍须满足渠道、提供方及字段权限等条件。

### 批量组织准入授权

`PUT /api/v1/admin/applications/{id}/organization-grants`：超级管理员操作，body 为 `{"add":["组织ID"],"remove":["组织ID"]}`，两组正 BIGINT 字符串分别最多 500 项，不允许重复或交叉。空数组表示该方向无变更。返回 `{"ok":true}`（业务 ResultVO data）。事务内校验应用及全部节点、锁定组织拓扑、按差集撤销/新增，拒绝内置应用和无效节点；新增子节点若已有直接授权的祖先则不重复写入，原有独立子节点授权不会因增加父节点而删除。未涉及的直接记录保持原样。审计事件 application.organization.grants.update 记录 requestedAdd/requestedRemove；其值是请求的变更，不含平台凭据。现有单项接口仍用于逐项撤销。OpenAPI 以源码为准。

### 人员字段删除与统一校验

管理端及应用字段定义响应增加只读 builtIn，标识 name、mobile、idCard、email 四个内置字段。DELETE /api/v1/admin/person-fields/{id} 仅超级管理员可用，body 为 {"confirmCode":"字段编码","expectedUpdatedAt":"字段定义更新时间"}。成功 data 为 {"ok":true,"affectedPersons":实际清理人数}。内置字段禁止删除，编码不匹配拒绝，任一清理失败回滚全部操作。审计 action=person.field.delete，不记录被删除的字段值。关联的应用字段权限与唯一索引同时清理，人员、账号、组织关系及其余字段保留。注册提交继续在事务内检查当前字段定义和写权限；登录标识变化引起的绑定失效与会话撤销和资料更新同事务提交。
- GET /api/v1/me/person-fields：仅当前中心个人或管理员身份可读取本人启用字段定义和值（id、code、name、type、options、value），按配置排序。保留原有姓名展示，其余字段必须有内置应用读取权限；不返回其他人员的资料。
- 应用详情只保留 registrationFields（ready、missingWriteFields、loginFields、verifiedMobileAvailable），删除重复 externalRegistrationFields 和 emailConfigured。loginFields 为已启用、唯一且应用可写的 email/mobile 定义；所有注册须提供其中至少一项及个人密码；小程序可通过独立手机号授权建立有效登录标识（verifiedMobileAvailable 表示 mobile 已启用且可写）。

### 动态字段并发契约

- 管理端 GET /admin/persons/{id} 返回同一事务读取的 fieldDefinitions、人员 revision 及资料；GET /admin/person-fields 返回字段 updatedAt。新建人员必须提交 expectedFields，修改人员必须提交 expectedFields 与 expectedRevision。expectedFields 为全部定义的 id + ":" + updatedAt 按字符串排序后以 "|" 拼接；expectedRevision 使用原详情的 revision，不自行生成。
- 修改/删除字段提交原定义 expectedUpdatedAt；覆盖应用字段授权提交 expectedFields 和 expectedGrants，后者为直接授权的 fieldId + ":" + 两位 0/1 读写状态按字符串排序后以 "|" 拼接。空授权版本是空字符串。版本不一致返回业务 code=409（CONCURRENT_MODIFICATION）；缺少管理端必需版本拒绝。后端在事务锁内重查操作权限、字段定义和授权，失败不写入。
- 业务 API 人员详情/列表/修改返回 revision 和 fieldRevision，字段配置列表各项返回相同的 fieldRevision（应用范围的不可解释散列，包含字段定义及授权快照）。提交 extraFields 必须携带 expectedFields=此前取得的 fieldRevision；从旧页面提交时不要先刷新版本再盲目提交旧值。业务 PATCH 修改 extraFields 时必须同时提交 expectedRevision=原人员 revision；明确的实时局部内置字段写入可不携带版本，按执行时的权限和规则处理。完整表单编辑必须携带两种版本。写入授权和响应投影复用事务内同一字段授权快照。UserInfo 保持原有身份声明语义，不增加并发元数据。
- 网页注册表单自动携带 registration_revision，解析和注册事务均校验；小程序 registration JSON 可以携带 expectedFields=应用 fieldRevision，提交 extraFields 时必须携带。版本过期的扩展 grant 返回 invalid_grant / registration_fields_changed，重新取得字段配置及新平台凭证后再注册。仅原始内置字段的机器请求可以不携带字段版本；不绕过事务内授权、必填、唯一性和平台凭证检查。
- 人员资料内部由固定密文列和按不可复用字段 ID 存储的扩展值组成；外部人员资料 API 仍按字段编码及 extraFields 传输，映射、校验与权限来自同一事务的字段定义。人员 revision 由单调递增的资料版本及状态计算；字段删除只改变字段版本并删除扩展值，不重写人员主表。旧格式数据不支持读取或迁移。

### 统一账号注册

管理员创建请求为内置应用允许的人员资料字段、password（必填）及 expectedFields（必填，为 registration-fields 返回的 revision）；返回新人员的账号摘要。内置应用的有效字段、必填缺失项和可用登录字段由 GET /api/v1/admin/persons/registration-fields 提供，不接受客户端自选应用 ID。重复注册返回业务冲突。业务应用 POST /api/v1/persons 保留匹配返回 personId/result，新增须提供 password 与至少一个有效的授权登录标识；匹配不改变任何数据。扩展字段仍要求当前字段授权版本。账号摘要 username 为非空字符串、hasPassword 恒为 true；密码明文和哈希不回显。所有用户自主注册同时设置个人密码；网页登录注册须确认，小程序 registration 与 new_password 同时提交。旧独立开通接口已移除。

第三方应用登记和协议保存只接受 confidential；业务客户端创建自动生成密钥。小程序扩展 grant 通过业务后台 Client Secret Basic 请求，无浏览器回调。公开客户端仅限固定内置中心，拒绝旧第三方公开客户端及其令牌；不自动迁移既有配置。
