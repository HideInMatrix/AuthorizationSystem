# 数据库设计（v0.2.8）

现行物理模型的唯一来源是 [Prisma contract.prisma](../apps/server/src/prisma/contract.prisma)，迁移图和生成契约应与其一致。本文仅描述当前设计，不包含废弃账号表或升级兼容方案。历史设计可在 Git 版本记录中追溯。

## 1. 基础设计

PostgreSQL + Prisma 8。单集团、单组织树、统一人员主体。实体 ID 为 BIGINT 雪花 ID，外部 ID 使用十进制字符串；时间使用 UTC ISO 8601。所有人员即统一账号，Person.id 同时是 OIDC sub、身份绑定目标及管理员关联目标。人员可暂时没有登录凭证，不存在独立 account 表。

## 2. 现行表及物理字段

问号表示可空；精确字段类型、主键、外键、索引、检查约束以契约为准。

| 表 | 字段 | 职责 |
| --- | --- | --- |
| `person` | id, username?, password_hash?, creation_method?, registration_method?, name?, mobile?, id_card?, status, extra_fields, created_app_id?, created_by?, updated_app_id?, updated_by?, created_at, updated_at | 统一人员和凭证主体 |
| `person_field` | id, code, name, type, required, unique_enabled, enabled, options?, sort, created_at, updated_at | 动态资料规则 |
| `person_unique_value` | field_id, value_key, person_id | HMAC 唯一登记 |
| `organization` | id, parent_id?, name, created_at, updated_at | 单根组织树 |
| `person_organization` | person_id, organization_id, created_at | 直接组织归属 |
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
| `registration_settings` | id, default_password_cipher, updated_at | 初始密码全局配置 |

## 3. 人员来源、资料和身份

- `creation_method`：registration（自主注册）、application（应用建档）、administrator（管理员创建）、system（系统初始化）。所有业务创建路径写入该值。当前迁移不回填旧记录；新数据不允许混用创建方式和渠道。
- `registration_method` 仅自主注册时写入注册表声明的实际认证渠道。注册应用、注册时间仅自主注册时返回；重复匹配、后续登录、凭证开通及授权均不修改创建和注册来源。创建应用与操作者独立记录。
- 人员资料用 person-v1 AES-256-GCM 信封加密，绑定人员 ID；name、mobile、id_card 物理列保持 NULL，extra_fields 只存加密信封。拒绝明文和非法信封。正常密钥轮换保留。
- person_field 控制资料类型、必填、唯一及启用状态；新增字段默认不对应用开放。person_unique_value 以 HMAC 登记真实规范化值。新增或启用必填规则时拒绝已有缺失；启用唯一规则时事务内检查冲突，禁止无声覆盖或合并。
- login_identity 的 (provider, namespace, subject) 全局唯一，account_id 指向 person.id。平台验证才能写入身份，微信 UnionID 仅在同一确认的 unionScope 内关联；手机号登录别名须独立平台验证。禁止以联系方式自动认领人员。

## 4. 组织、身份和关系

组织为单根有向树，禁止自引用及环，移动和删除由服务端事务保护。person_organization 表示直接归属，person_identity 表示某一组织节点上的动态身份，两者独立，不自动同步。person_relation 为有向关系，类型及起终点唯一，支持双向投影，不引入专属关系权限。

## 5. 应用授权和认证

应用 ID 即业务 Client ID；应用名称不要求唯一。每个应用有一个 OIDC 客户端，精确登记回调。机密客户端 Secret 加密存储，公开客户端不持有 Secret。认证提供方全局存储，应用仅保存关联，同类提供方关联冲突由服务端校验。不存在 providers_cipher。

auth_config 持久化当前 channelPolicy；登录、注册、自动授权独立，关联提供方不自动开启渠道。缺失或非法策略拒绝。个人 deny 优先；组织允许继承；人工允许、组织允许、自动授权和认证后访问按应用总策略计算。自动授权独立表记录实际渠道，不能覆盖个人禁止。接口及字段权限默认拒绝；管理员组织范围独立于业务应用准入。

## 6. 协议凭证、审计和删除

OIDC 持久化记录使用哈希查找键和 oidc-v1 加密载荷；Redis 负责限流等运行状态。短期 Access Token 与 ID Token，不签发 Refresh Token。应用自管业务会话。密钥轮换仅接受当前信封，允许前一把密钥进行受控重新加密。

人员停用后才可删除，保护当前操作者和超级管理员；事务内清理登录凭证、关系、唯一登记、授权、管理资格及协议会话，保留审计。被删除操作者的人员引用置空。应用停用后才可删除，保留来源及审计的墓碑记录，清除业务授权与客户端凭证，不影响其他应用。提供方停用且无应用关联后才可删除。

## 7. 并发及部署

业务写入、来源、权限和审计在相应服务事务内完成。组织拓扑及人员资料/字段规则使用事务级 advisory lock，数据库唯一约束提供并发兜底。雪花发号通过数据库 worker 游标串行化，禁止重复 ID。具体锁编号与约束由源代码和契约维护，不重复维护旧实现表格。

现行迁移图仅保留 20261207T0427_initial_current_schema，从空契约一次性创建全部当前表、索引和约束，并仅保留当前契约快照。不存在旧版本迁移链、旧配置导入或历史渠道回填。首次安装使用专用空库；旧契约数据库不支持原地升级，部署前应备份并单独规划切换。详见 [交付说明](07-local-delivery.md)。

### 认证中心自身的应用记录

保留 Application.id = 1（不属于 Snowflake 生成范围），名称为统一认证中心。此记录持久化自己的渠道策略，通过 ApplicationAuthProvider 显式关联支持中心登录入口的全局提供方。既有 OIDC 客户端 authsys-admin 仍为固定公开客户端，不为保留 ID 创建可对外认证的数字客户端配置。禁止删除、停用及业务准入/API 授权；自主注册默认关闭，可配置注册策略、渠道和注册字段写权限，注册人员的创建来源为此应用。新安装事务创建；已初始化环境在服务启动时仅缺失才补建，无自动继承业务提供方、无新表/列或历史数据改写。

### 人员字段生命周期

person_field 为人员资料的统一定义；四个内置字段 name、mobile、idCard、email 通过固定编码识别，不允许删除，保留现有内置字段约束。自定义字段可永久删除，需超级管理员输入字段编码确认。删除事务按主键分批读取加密人员档案、移除该编码的数据并重新加密，清除 person_unique_value 与 application_field_grant 中的引用，最后删除定义并写审计。停用与删除不同：停用保留数据，删除不保留字段值；重建相同编码不会恢复旧值或授权。不改变数据库结构。手机号统一使用 mobile，phone/e164 是认证绑定类型，禁止新增同名重复资料字段。
