# 数据库设计（当前开发版本）

现行物理模型的唯一来源是 [Prisma contract.prisma](../apps/server/src/prisma/contract.prisma)，迁移图和生成契约应与其一致。本文仅描述当前设计，不包含废弃账号表或升级兼容方案。历史设计可在 Git 版本记录中追溯。

## 1. 基础设计

PostgreSQL + Prisma 8。单集团、单组织树、统一人员主体。实体 ID 为 BIGINT 雪花 ID，外部 ID 使用十进制字符串；时间使用 UTC ISO 8601。所有人员即统一账号，Person.id 同时是 OIDC sub、身份绑定目标及管理员关联目标。人员可暂时没有登录凭证，不存在独立 account 表。

## 2. 现行表及物理字段

问号表示可空；精确字段类型、主键、外键、索引、检查约束以契约为准。

| 表 | 字段 | 职责 |
| --- | --- | --- |
| `person` | id, username, password_hash, creation_method?, registration_method?, name?, mobile?, id_card?, email?, status, version, created_app_id?, created_by?, updated_app_id?, updated_by?, created_at, updated_at | 统一人员和凭证主体 |
| `person_field` | id, code, name, type, required, unique_enabled, enabled, options?, sort, created_at, updated_at | 动态资料规则 |
| `person_field_value` | person_id, field_id, cipher | 非空自定义字段值，独立 AES-GCM 密文 |
| `person_unique_value` | field_id, value_key, person_id | HMAC 唯一登记 |
| `organization` | id, parent_id?, name, created_at, updated_at | 单根组织树 |
| `active_person_organization`（只读视图） | person_id, organization_id | 按有效身份去重的直接归属 |
| `identity_type` | id, code, name, enabled, created_at, updated_at | 动态身份类型 |
| `person_identity` | person_id, identity_type_id, organization_id, created_at | 人员在具体节点的身份 |
| `relation_type` | id, code, forward_name, reverse_name, enabled, created_at, updated_at | 有向关系类型 |
| `person_relation` | id, relation_type_id, from_person_id, to_person_id, created_at, updated_at | 直接人员关系 |
| `login_identity` | id, account_id, provider, namespace, subject, created_at, updated_at | 已验证登录身份与别名 |
| `application` | id, name, url?, status, registration_policy, access_policy, auth_config, created_at, updated_at | 独立业务应用及渠道策略 |
| `application_org_grant` | app_id, organization_id, created_at | 组织继承准入 |
| `application_person_grant` | app_id, person_id, decision, created_at, updated_at | 人工允许/禁止 |
| `application_auto_grant` | app_id, person_id, source, created_at | 自动授权记录 |
| `application_api_grant` | app_id, operation_code, created_at | 接口操作授权 |
| `application_field_grant` | app_id, field_id, can_read, can_write, created_at, updated_at | 资料字段读写授权 |
| `administrator` | account_id, kind, enabled, capabilities, created_at, updated_at | 人员管理资格 |
| `administrator_org` | account_id, organization_id, created_at | 普通管理员组织范围 |
| `audit_log` | id, app_id?, actor_account_id?, action, resource_type, resource_id?, occurred_at, result, detail | 可信操作来源及审计 |
| `snowflake_state` | worker, last_value | 分布式发号游标 |
| `oidc_client_config` | app_id, mode, redirect_uris, secret_cipher?, updated_at | 独立 OIDC 客户端 |
| `oidc_record` | model, key_hash, cipher, expires_at, account_id?, client_id?, grant_id?, uid?, session_uid?, user_code?, consumed | 加密协议凭证及会话 |
| `auth_provider` | id, name, kind, app_id, agent_id?, union_scope?, secret_cipher, enabled, created_at, updated_at | 全局认证提供方 |
| `application_auth_provider` | app_id, provider_id, created_at | 应用提供方关联 |

## 3. 人员来源、资料和身份

- `creation_method`：registration（自主注册）、application（应用建档）、administrator（管理员创建）、system（系统初始化）。所有业务创建路径写入该值。当前迁移不回填旧记录；新数据不允许混用创建方式和渠道。
- `registration_method` 仅自主注册时写入注册表声明的实际认证渠道。注册应用、注册时间仅自主注册时返回；重复匹配、后续登录、凭证开通及授权均不修改创建和注册来源。创建应用与操作者独立记录。
- 固定资料 name、mobile、id_card、email 独立存于 person 可空密文列；动态扩展资料存于 person_field_value，联合主键 (person_id,field_id)，反向索引 (field_id,person_id)，两侧外键级联删除，仅存非空值。统一 person-field-v1 AES-256-GCM 信封；AAD 绑定人员 ID、固定字段编码或扩展字段 ID、密钥 ID。禁止跨人员/字段替换，拒绝明文和旧信封。username 是认证查找索引而非资料字段，保持原有独立凭证语义。
- person_field 控制资料类型、必填、唯一及启用状态；新增字段默认不对应用开放。person_unique_value 以 HMAC 登记真实规范化值。新增或启用必填规则时拒绝已有缺失；启用唯一规则时事务内检查冲突，禁止无声覆盖或合并。
- login_identity 的 (provider, namespace, subject) 全局唯一，account_id 指向 person.id。平台验证才能写入身份，微信 UnionID 仅在同一确认的 unionScope 内关联；手机号登录别名须独立平台验证。禁止以联系方式自动认领人员。

## 4. 组织、身份和关系

组织为单根有向树，禁止自引用及环，移动和删除由服务端事务保护。person_identity 记录节点身份。视图 active_person_organization 仅选择身份类型启用的人员与节点组合并去重。停用类型保留身份历史，重新启用后恢复归属。身份编码 all 保留给[子应用汇总查询](17-identity-context.md)。person_relation 为有向关系，类型及起终点唯一，支持双向投影，不引入专属关系权限。

## 5. 应用授权和认证

应用 ID 即业务 Client ID；应用名称不要求唯一。每个应用有一个 OIDC 客户端，精确登记回调。所有第三方客户端均为机密客户端，Secret 加密存储；仅内置中心固定公开客户端例外。认证提供方全局存储，应用仅保存关联，同类提供方关联冲突由服务端校验。不存在 providers_cipher。

auth_config 持久化当前 channelPolicy；登录、注册、自动授权独立，关联提供方不自动开启渠道。缺失或非法策略拒绝。个人 deny 优先；组织允许继承；人工允许、组织允许、自动授权和认证后访问按应用总策略计算。自动授权独立表记录实际渠道，不能覆盖个人禁止。接口及字段权限默认拒绝；管理员组织范围独立于业务应用准入。

## 6. 协议凭证、审计和删除

OIDC 持久化记录使用哈希查找键和 oidc-v1 加密载荷；Redis 负责限流等运行状态。短期 Access Token 与 ID Token，不签发 Refresh Token。应用自管业务会话。密钥轮换仅接受当前信封，允许前一把密钥进行受控重新加密。

人员停用后才可删除，保护当前操作者和超级管理员；事务内清理登录凭证、关系、唯一登记、授权、管理资格及协议会话，保留审计。被删除操作者的人员引用置空。应用停用后才可删除，保留来源及审计的墓碑记录，清除业务授权与客户端凭证，不影响其他应用。提供方停用且无应用关联后才可删除。

## 7. 并发及部署

业务写入、来源、权限和审计在相应服务事务内完成。统一字段事务按组织拓扑、访问权限、字段规则的顺序获取所需 advisory lock（81012,1 → 81012,3 → 81012,2），不得在持有共享锁时升级为排他锁。字段配置及授权变更、现有人员唯一值与登录标识变更、注册保留必要的排他锁；普通创建/匹配采用访问与字段规则共享锁，按有符号 bigint 顺序获取候选唯一值（包含手机号等价拼写）的事务级咨询锁；不同候选值可并行，同值及交叉候选值串行化。空唯一登记表的首个写入通过 (81012,5) 串行化并在等待后复核 HMAC 密钥；仅修改非唯一、非认证字段的资料请求使用共享锁与目标人员 FOR NO KEY UPDATE 行锁，不重写无关唯一索引。字段定义、授权和人员投影在同一受保护的事务读取；业务详情和列表复用同一事务已取得的应用及字段授权快照；管理端列表先筛出有权限的人员 ID，再批量读取资料与来源，不逐人查询。应用人员创建/更新及唯一匹配在事务内复核权限。数据库唯一约束继续兜底，雪花发号按进程中实际等待请求成批（最多 256 个）锁定数据库 worker 游标，单事务持久化该毫秒内的连续范围，提交后才返回；不预取未来或无请求的 ID，不跨毫秒预占，保留多进程同 worker、重启、回拨及耗尽保护。

现行迁移图仅保留 20261208T0943_initial_unified_person_account，从空契约一次性创建全部当前表、索引和约束，并仅保留当前契约快照。不存在旧版本迁移链、旧配置导入或历史渠道回填。首次安装使用专用空库；旧契约数据库不支持原地升级，部署前应备份并单独规划切换。详见 [交付说明](07-local-delivery.md)。

### 认证中心自身的应用记录

保留 Application.id = 1（不属于 Snowflake 生成范围），名称为统一认证中心。此记录持久化自己的渠道策略，通过 ApplicationAuthProvider 显式关联支持中心登录入口的全局提供方。既有 OIDC 客户端 authsys-admin 仍为固定公开客户端，不为保留 ID 创建可对外认证的数字客户端配置。禁止删除、停用及业务准入/API 授权；自主注册默认关闭，可配置注册策略、渠道和注册字段写权限，注册人员的创建来源为此应用。新安装事务创建；已初始化环境在服务启动时仅缺失才补建，无自动继承业务提供方、无新表/列或历史数据改写。

### 人员字段生命周期

person_field 为人员资料的统一定义；四个内置字段 name、mobile、idCard、email 通过固定编码识别，不允许删除，保留现有内置字段约束。自定义字段可永久删除，需超级管理员输入字段编码确认。删除事务使用字段 ID 索引批量删除 person_field_value，清除 person_unique_value 与 application_field_grant 中的引用，最后删除定义并写审计。affectedPersons 为删除值记录数；无需读取、解密、重写 person 或其他字段。停用与删除不同：停用保留数据，删除不保留字段值；重建相同编码不会恢复旧值或授权。手机号统一使用 mobile，phone/e164 是认证绑定类型，禁止新增同名重复资料字段。

### 动态字段版本及并发更新

person_field.id 是不可复用的字段身份，扩展资料值、字段授权与唯一索引以 ID 关联；固定资料直接使用 person 固定密文列。公共 PersonService 在事务内统一解析定义、验证、校验授权和唯一性，外部 API 保留原字段编码及 extraFields 对象。读侧稳定字段定义及授权后以单条 SQL 先分页人员、再关联汇总该页扩展值，基础资料和扩展值使用同一 MVCC 语句快照，不产生逐人往返查询。更新持有目标人员行锁，仅改提交的基础列或扩展记录（空值删除），事务内递增 person.version，revision 为人员 ID、版本及状态的不透明摘要。密钥轮换不改变业务资料版本。字段定义或授权变化由独立字段版本拒绝旧表单，删除字段无需批量递增人员版本。不存在旧信封读取、转换、回填或兼容逻辑，需全新数据库初始化。

仅修改字段名称、排序或放宽校验约束不扫描人员；关闭唯一性直接清理索引。固定字段收紧校验按人员主键分批解密相关列；扩展字段收紧规则按 (field_id,person_id) 读取该字段有值记录，开启必填时另外检查是否存在缺值人员。唯一索引按批写入、冲突整事务回滚。永久删除字段使用索引批量清理，不解密资料；仍持有字段配置事务锁保证一致性，超大删除仍可能阻塞。人员删除时扩展值随外键级联清理。创建/匹配已采用候选唯一值粒度锁，发号已合并等待请求；唯一值查询及插入合并为集合 SQL。普通非唯一修改不扫描唯一登记表，仍在规则共享锁和人员行锁内校验并提交；全局唯一登记密钥一致性检查保留在涉及唯一登记的写入及维护路径。注册与凭证变更保留排他保护。千人级短时 k6 压测见 08-hardening-acceptance.md，生产规模、多实例和长时稳定性仍未验证。

## 读取与修改路径性能优化

业务 API 的操作授权使用应用主键查询与 EXISTS 检查合并，字段快照一次关联定义及授权；创建和更新复用事务内部已取得的规则。授权版本仍覆盖所有字段定义（包括停用字段）及授权集合，不引入跨请求授权缓存。只读投影仅解密允许读取的字段；写入、规则校验、启动验证及密钥轮换仍读取需要的完整资料。单人资料读取使用 p.id 等值索引谓词并关联扩展值；列表保留分页及批量读取，基础资料和扩展资料在同一 SQL 语句快照下读取。字段、授权及人员事务锁和乐观版本校验不变。

连接池使用每进程 DATABASE_POOL_MAX（默认 10，允许 1–100），按部署实例数与数据库连接预算调整；未改变数据库契约。基于本机索引执行计划、pg_stat_activity 采样、事件循环及重复 k6 测试的性能结果参见 08-hardening-acceptance.md。

共享字段事务的拓扑、访问及规则锁仍按 (81012,1) → (81012,3) → (81012,2) 顺序取得；使用依赖前一行的 MATERIALIZED CTE 合并为一次 PostgreSQL 调用。无拓扑校验的内部创建/普通修改使用访问、规则两锁的同类合并；独占路径不变。并发测试以真实 pg_locks 验证前置锁阻塞时后续锁尚未取得。所有锁均维持原事务生命周期，不引入缓存、锁升级或权限放宽。成功审计继续在业务事务内写入，失败/拒绝审计规则不变。

### 高频认证与权限查询

每次 API Bearer 认证按令牌哈希一次读取 AccessToken/ClientCredentials 两个候选模型的最小持久化列；仅在当前认证调用的 AsyncLocalStorage 作用域内一次性消费候选，结束清空，不使用跨请求缓存。oidc-provider 原有模型 find、有效期、sender constraint、会话绑定、撤销标记及 Grant 校验不变。currentSession 复用本次已验证 AccessToken 的 sessionUid，不重复读取令牌。

业务应用预检通过 operationDecision 一次读取活动状态、删除标记、API 授权；用户凭证同时在同一 SQL 快照中判断人员活动状态、个人 deny/allow、组织继承和自动准入。普通 admission 使用同一实现，避免两套准入规则。操作预检仅返回必要的 ID、状态与布尔决策，不构造应用配置 DTO；人员业务读写仍在原事务锁内重新检查实时 operationDecision 和字段快照，预检拒绝审计及业务事务失败审计保持不变。修改锁选择提示只读字段 ID、编码、启停、唯一性和定义更新时间；有锁定规则时字段授权仅查询 field_id、can_read、can_write。未变更持久化契约或引入新依赖。

### 人员即账号

Person.id 是唯一账号身份及 OIDC sub；人员与账号没有独立生命周期。username、password_hash 为 NOT NULL，person_credentials CHECK 拒绝空登录名和非 scrypt-v1 哈希。除首次安装的系统管理员外，所有新增人员调用统一 createForRegistration 核心；在同一事务内校验注册字段、唯一性、登录标识并写入个人密码哈希。不存在预建档案、待开通账号、共享密码、激活或历史兼容路径。

管理员创建使用内置应用（ID 1）的注册字段及授权快照，记录实际内置应用和操作者，闭合自主注册开关只影响用户自主注册，不影响管理员主动创建。首次安装默认授予内置应用姓名和邮箱读写权限，后续由应用字段配置决定。业务应用经 person.create 授权可创建或匹配：仅匹配时可省略密码且不覆盖已有资料或凭证，新建必须提供个人密码及该应用允许的有效登录字段；API 创建授权独立于面向用户的自主注册开关。新增路径复用统一注册核心，匹配保留共享规则锁及候选唯一值锁。第三方注册与身份绑定原子提交；已有账号使用原密码绑定，不提供单独开通接口。小程序真实手机号归属证明可以建立手机号登录别名，修改别名不改变密码。停用、删除、登录标识变更和解绑仍维护人员唯一身份与有效密码凭证。
