# REST API 接口设计评审稿

版本：V0.1  
状态：待评审，非已实现接口  
依据：01-requirements.md、05-database-design.md V0.2。OAuth 2.0 / OIDC 的端点及令牌流程待 P4 协议库选型，不自行实现协议。

## 1. 接口约定

建议业务接口前缀 /api/v1，现有 GET /api/health 保持不变。管理后台 /api/v1/admin，第三方应用 /api/v1 下的人员、组织等资源。按实际调用者校验管理功能权限或应用接口权限，不能因为路径不同而跳过鉴权。HTTP JSON 使用 UTF-8、camelCase，ID 全部字符串，日期时间 ISO 8601 UTC；日期为 YYYY-MM-DD。未授权字段省略，不以 null 伪装成资料为空。PATCH 未提交字段不改动，null 表示显式清空可空字段。

列表建议 page/pageSize（默认 1/20，最大 100），固定排序并用 id 作为并列排序键。返回 {items, page, pageSize, total}，total 仅统计调用者可访问的数据。允许的查询条件按接口和字段读取权限决定；不得借过滤、排序、匹配或错误响应泄露敏感信息。统一业务响应 {code, msg, data}，HTTP 200；成功 code=0，失败 code 为原 HTTP 错误状态。不返回堆栈、数据库错误原文或凭证。

## 2. 第三方应用资源接口

所有操作均需应用详情授予对应稳定 operationCode；用户身份调用还需校验用户令牌、目标应用及准入，应用身份调用校验服务端凭证和允许的操作。字段权限对读写、返回与过滤同时生效。普通组织范围过滤是否保留仍待 P1-01 确认，不增设关联人特殊权限。

| Method | Path（相对 /api/v1） | operationCode | 用途 |
| --- | --- | --- | --- |
| POST | /persons | person.create | 创建或匹配人员；不自动修改已有档案 |
| GET | /persons | person.list | 按授权字段与范围查人员 |
| GET | /persons/{personId} | person.read | 查询人员授权信息 |
| PATCH | /persons/{personId} | person.update | 部分修改，唯一值冲突拒绝 |
| GET | /person-fields | person.field.read | 返回允许访问的人员字段定义 |
| GET | /organizations | organization.list | 查询组织节点/树，层级不固定 |
| GET | /organizations/{organizationId} | organization.read | 节点详情 |
| GET | /persons/{personId}/organizations | membership.read | 按需查询直接归属，非登录返回 |
| PUT | /persons/{personId}/organizations/{organizationId} | membership.add | 幂等添加组织绑定 |
| DELETE | /persons/{personId}/organizations/{organizationId} | membership.remove | 删除绑定，身份一致性规则待确认 |
| GET | /identity-types | identity.type.read | 查询启用的动态身份类型 |
| GET | /persons/{personId}/identities | identity.read | 人员身份及对应组织节点 |
| PUT | /persons/{personId}/identities/{identityTypeId}/{organizationId} | identity.add | 幂等添加身份 |
| DELETE | /persons/{personId}/identities/{identityTypeId}/{organizationId} | identity.remove | 删除指定身份 |
| GET | /relation-types | relation.type.read | 查询动态关系类型 |
| GET | /persons/{personId}/relations | relation.read | 查询直接人员关系，支持关系类型、方向、目标人员身份节点筛选 |
| POST | /persons/{personId}/relations | relation.create | 按关系类型及方向建立关系，重复请求返回已有关系 |
| DELETE | /persons/{personId}/relations/{relationId} | relation.remove | 删除与当前人员相关的指定关系 |

不另建公共人员查重接口：创建/匹配接口已满足招生录入场景，避免新增无约束的人员存在性探测能力。若实际需要独立查重再评审。第三方应用不默认获得创建组织、定义身份/字段/关系类型、删除人员或管理登录凭证等权限。

### 2.1 创建或匹配

POST /api/v1/persons

```json
{
  "mobile": "13800000000",
  "extraFields": {}
}
```

新建返回 201，已有匹配返回 200，示例：

```json
{"personId":"1985327600123456788","result":"matched"}
```

personId 仅在调用者被授权获得该标识时返回；没有授权不得借匹配泄露存在性。启用的唯一字段匹配多个不同人员返回 409 PERSON_MATCH_CONFLICT，不附人员详情。请求不能指定 personId、来源、登录身份、账号或创建者，匹配结果不代表本人认证，也不自动取得任何其他应用权限。

### 2.2 修改

PATCH /api/v1/persons/{personId}

```json
{"name":"张三","extraFields":{"remark":"已更新"}}
```

remark 仅为动态字段示例，未由管理员定义或授权时拒绝。extraFields 按字段合并。未提交的资料保持不变。修改不改变首次来源。涉及敏感资料的实际返回按读取权限投影，不因拥有写权限就自动获得读取权限。成功返回 204 或经授权的统一详情（本稿建议 204）。

### 2.3 关系查询

GET /api/v1/persons/{personId}/relations?relationTypeId=...&direction=out

单条关系从双方视角显示对应方向名称，返回 relationId、relationTypeId、direction、relationName、relatedPersonId。根据应用配置返回允许的关联人员字段。关系记录不额外嵌套关联人的关系链或子女详情，不建立关系专属授权体系。查询可带 organizationId 作为关联目标身份的普通业务筛选，不表示授权范围或固定组织层级。家长获取子女通过该接口指定已配置的关系类型和方向，再按业务需要读取资料。

创建请求包含 relationTypeId、relatedPersonId 与 direction（out/in），服务据此归一化实际 from/to，再按唯一约束建立一条关系。禁止把类型名称写死成家长/子女。删除时检查 relationId 确实关联当前路径人员。

### 2.4 登录返回

OIDC UserInfo 返回当前认证主体的 sub 以及应用获准读取的信息，例如 name、identities[]。每条身份含 code、name、organizationId、organizationName。不返回独立 organizations 或自动附带子女、其他关系数据。sub 是协议必需且唯一的人员标识，不重复返回 personId。第三方应用可使用 sub 作为 GET /api/v1/persons/{id} 的路径 ID，仍需有效访问令牌、person.read 接口权限和相应字段读权限。普通人员业务接口仍使用 personId。未经允许的资料不出现在 ID Token/UserInfo 中。

## 3. 管理后台接口清单

相对 /api/v1/admin；以下资源是同一后台业务服务的接口入口，不是独立微服务。超管全局，普通管理员按功能及组织范围操作；应用授权配置不因管理某个组织自动获得。未确认的普通管理员应用授权边界须先核对，默认拒绝越权操作。管理端资源复用相同业务服务和数据库一致性规则，不复制 CRUD 逻辑。

| 资源 | 建议方法及操作 |
| --- | --- |
| /organizations | GET 树；POST 创建节点；PATCH /{id} 修改名称/上级；DELETE /{id} 在引用保护规则确认后开放 |
| /persons | GET 分页；POST 创建/匹配；GET/PATCH /{id} 详情修改；通过 PATCH 管理状态；组织、身份、关系子资源复用同一操作语义 |
| /person-fields | GET/POST；PATCH /{id} 配置名称、必填、唯一、启用、选项等；类型/编码变更需规则检查 |
| /identity-types | GET/POST；PATCH /{id}；启用/停用 |
| /relation-types | GET/POST；PATCH /{id}；启用/停用 |
| /accounts | GET；GET/PATCH /{id} 查询/状态；登录绑定及密码管理操作待 P4 安全设计 |
| /applications | GET/POST；GET/PATCH /{id} 应用详情及认证/注册/准入配置；不返回密钥原值 |
| /applications/{id}/organization-grants | GET；PUT/DELETE /{organizationId} |
| /applications/{id}/person-grants | GET；PUT /{personId} {decision:allow/deny}；DELETE /{personId} 恢复默认 |
| /applications/{id}/api-grants | GET/PUT 一次提交接口 operationCode 集合 |
| /applications/{id}/field-grants | GET/PUT 一次提交字段 ID、canRead、canWrite 配置 |
| /administrators | GET/POST；GET/PATCH /{personId}；普通管理员功能及组织范围配置 |
| /sessions | GET 在线会话；POST /{id}/revoke；按账号撤销端点待 P4 |
| /audit-logs | GET 按已授权的应用、主体、对象、操作类型与时间查询 |

批量权限配置 PUT 建议以事务替换当前集合，先校验全部权限和输入；拒绝静默部分成功。并发编辑策略在实现时选择条件版本或串行更新，不让旧页面无提示覆盖较新授权。账号、自助会话、应用密钥轮换及初始化的完整契约待对应阶段。人员手动合并、硬删除、邀请注册未确认，不开放预留写接口。

## 4. 错误语义（建议）

| HTTP | code 示例 | 用途 |
| --- | --- | --- |
| 400 | INVALID_REQUEST | JSON/参数/ID 格式错误 |
| 401 | UNAUTHENTICATED | 缺少、过期或无效凭证 |
| 403 | FORBIDDEN | 已认证但无应用准入、接口、字段或管理操作权限 |
| 404 | NOT_FOUND | 对象不存在或调用者无权知悉其存在 |
| 409 | PERSON_MATCH_CONFLICT | 唯一字段匹配不同人员 |
| 409 | PERSON_UNIQUE_CONFLICT | 修改或创建冲突，不覆盖已有人员 |
| 409 | FIELD_RULE_CONFLICT | 历史数据不满足拟启用规则 |
| 409 | REFERENCE_CONFLICT | 尚有引用，不允许解除或删除 |
| 422 | FIELD_VALIDATION_FAILED | 已知字段不满足类型/必填/选项等规则 |
| 429 | RATE_LIMITED | 认证或受限调用超出策略 |
| 500/503 | INTERNAL_ERROR / TEMPORARILY_UNAVAILABLE | 服务或依赖异常、可重试冲突耗尽 |

冲突和验证错误只附允许公开的字段编码/原因，不暴露其他人员或敏感原值。认证端点使用标准 OAuth/OIDC 错误契约，不套用业务错误体。

## 5. 实施验收

接口权限目录、DTO、OpenAPI 生成、真实测试将在 P1-05 后按 P2–P4 逐模块实现。先对照需求 R01–R18 审核；测试包括无凭证、错误应用、未授权字段、并发匹配、禁止伪造来源、组织授权继承、个人禁止、直接关系查询、登录身份返回及管理员范围。未确认的身份绑定、注册准入及组织范围细节不得在本稿阶段擅自定为已实现规则。

## 应用访问 URL

管理员 POST /api/v1/admin/applications 与 PATCH /api/v1/admin/applications/{id} 支持 url（字符串或 null），列表、详情及登记返回 url。PATCH 省略表示保留，null 或空字符串清除；非法地址返回 INVALID_APP_URL / HTTP 400。URL 仅为业务应用入口，不作为授权回调或权限来源。

## 统一人员标识

账号/管理员 DTO 使用 personId，不再返回独立 accountId。所有账号管理、管理员配置、会话管理的 ID 路径参数均传入人员 ID。OIDC sub 与 personId 相同。此变更影响此前依赖独立账号 ID 或旧 sub 的应用；迁移后旧令牌、会话失效。应用 Client ID 和 Secret 不变。

## 企业微信工作台免登

新增 POST /api/v1/auth/wecom/workbench/start 与 token 扩展 grant urn:authsys:grant-type:wecom-workbench-code。第三方应用显式发起 H5 snsapi_base 授权，不做 UA 识别。使用现有 wecom_web 配置，无需新表，返回 ID Token 中的唯一 sub。详见 [企业微信工作台免登](09-wecom-workbench.md)。

## VO 统一响应（覆盖此前直接返回业务对象和字符串错误码的约定）

所有业务 JSON 使用 {code:number,msg:string,data:T|null}；HTTP 200；成功码 0（创建操作亦为 0），失败 code 为原 HTTP 错误状态，msg 由后端统一给出。OAuth/OIDC 协议、HTML 和文档资源不包装。详见 [统一响应与错误码](10-response-vo.md)。

## 集中授权确认

所有已登记应用的 OIDC 登录在认证成功并通过应用准入后，由后端自动完成协议 Grant，无需用户点击确认。管理员资格、组织/个人准入、接口权限、字段权限及令牌有效性仍按原规则校验。未通过准入返回协议 access_denied，不签发授权码。已有人员的第三方登录身份绑定仍须独立核验，不因取消确认页而自动绑定。

## 认证与业务会话边界

用户中心提供统一身份认证、OIDC sub、应用准入、资料授权和 SSO。仅签发短期 Access Token 及 ID Token，不签发 Refresh Token；第三方应用自行建立和维护业务会话。机密应用按接口及字段权限使用 Client Credentials 调取人员信息。详见 [认证与业务会话边界](11-token-lifecycle.md)。

## 全局认证管理（最新约定）

第三方提供方改为全局管理及应用关联，原应用内部提供方配置接口移除。业务认证协议参数不变，详见 [全局登录提供方](12-global-auth-providers.md)。

### 应用删除

超级管理员调用 `DELETE /api/v1/admin/applications/:id`，JSON 请求体为 `{"confirmName":"完整应用名称"}`。名称必须与当前记录精确匹配。删除不可恢复，应用从列表和详情中隐藏，Client ID 不再可用；同一事务清理客户端密钥、应用权限、提供方关联和该应用的 OIDC 记录，保留人员/账号的历史来源、全局提供方、其他应用 SSO 及审计。删除标记存放于内部 authConfig.deletedAt，不变更数据库契约；公开配置接口不得提交该字段。已签发的自包含 ID Token 无法远程抹除，业务端会话仍需业务应用自行管理。

### 应用凭证生命周期（v0.1.6）

登记应用可选 clientMode（默认 confidential，公开客户端为 public），机密客户端在创建事务内自动生成密钥。查看 POST /api/v1/admin/applications/:id/secret，轮换 POST /api/v1/admin/applications/:id/secret/rotate（confirmName 为完整应用名称）；仅超级管理员，审计且 no-store。普通协议保存保留已有密钥；变更回调或客户端类型时撤销原协议记录；切换为公开客户端清除密钥。轮换拒绝旧密钥与已撤销的服务端凭证，不影响其他应用及统一身份绑定。

### v0.1.8 自动授权及来源查询

accessPolicy 支持 auto（新应用默认）、authorized（指定）、authenticated（认证后访问）；已有策略不自动变更。自动授权记录由真实身份认证服务端创建，管理员个人 deny 优先，default 恢复规则，不直接覆盖自动记录。新增超级管理员 GET /api/v1/admin/registration-sources（含已删除应用）、GET /api/v1/admin/applications/:id/members?page=1&pageSize=20&filter=registered（all/registered/allowed/denied）、GET /api/v1/admin/persons/:id/applications。人员及账号列表支持 registeredAppId、registrationMethod、status、registeredFrom/registeredTo（UTC 日期，下界含、上界不含），人员另支持 createdAppId。管理员查询返回 createdSource、registeredSource、registrationMethod、registeredAt；普通管理员仍受组织范围和 account.read 约束，业务 API 不新增来源字段。自动授权的记录和审计原子提交，注册来源在账号创建事务中写入；不自动认领已有档案。

### v0.1.9 邮箱字段

人员接口增加 email 字段，邮箱资料继续存于加密人员档案内；应用读取邮箱须具有 email 读权限。注册表单以及小程序注册对象须提交邮箱，自动作为规范化的唯一 username。可信服务器为已知人员开通第三方账号时使用其已有邮箱；未授予邮箱读取权限时不在账号开通响应中返回邮箱登录名。已有账号的传统用户名仍可登录。

### v0.2.0 统一人员与账号

所有人员创建即拥有统一主体。原 /admin/accounts 和 /admin/persons/:id/account 等兼容路径仍提供登录信息与凭证管理，均操作 person，不再创建账号记录。新增 DELETE /api/v1/admin/persons/:id，超级管理员提交 confirmId（精确人员 ID），事务内删除人员及相关授权、身份、组织关系、管理员与协议会话，保留审计；拒绝删除超级管理员及当前操作者。应用接口不获得删除权限。人员来源与首次注册来源均为首次建档来源，原始 ID 与 OIDC sub 不变。
