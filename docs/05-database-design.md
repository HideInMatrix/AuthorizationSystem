# 数据库设计评审稿

版本：v0.2.0（最新决策见文首；后续旧章节保留设计演进历史）
状态：核心结构已迁移至本地开发库，未确认规则仍待评审  
依据：01-requirements.md，02-technology-selection.md V0.3，P0-05 实际验证结果。

## v0.2.0 最新生效设计（覆盖旧章节）

所有人员均为统一账号，只有 person 一张主体表；取消独立 account 表。person.id 为全局 ID、OIDC sub、第三方身份与管理员关联目标。person 包含 username（可空、非空唯一）、password_hash（可空）、registration_method、基础资料、加密扩展字段、唯一状态、创建与更新来源。没有登录凭证的招生客户、学生等依然是正常统一人员；有邮箱默认以规范化邮箱为登录名。已有密码/第三方绑定时，修改普通资料不自动替换凭证。首次注册来源统一为首次建档来源；后续登录、绑定或授权不覆盖它。自主注册必须填写邮箱，且不凭联系资料自动认领已有档案。

login_identity 和 administrator 的 account_id 外键直接指向 person.id，历史路径与 DTO 命名暂保留兼容。删除由超级管理员确认人员 ID，在单一事务清理会话、登录绑定、应用权限、组织关系、人员关系、唯一索引、管理员资格和主体；超级管理员和当前操作者不可删除。审计保留；其他人员 created_by/updated_by 对被删除主体的引用置空。已签发的离线 ID Token 和业务端自管会话无法远程擦除。

初始迁移重新从 @empty 生成，目录仅保留 20261203T0316_initial_unified_person 及最终快照。不支持 v0.1.x 数据库升级；仅空库重建。旧章节中的双表、旧迁移目录与升级验证只记录当时决策，不再作为当前实现依据。

## 1. 设计原则

PostgreSQL 18 + Prisma 8。单集团、单组织树、统一人员档案、统一账号。实体 ID 采用 BIGINT 雪花 ID；外部 JSON 以十进制字符串表示。纯关联表优先使用联合主键，避免为没有独立业务标识的关联记录额外分配 ID（提议）。表名、字段名采用 snake_case，时间采用 timestamptz；具体字段与约束在审核后落到 Prisma 8 contract.prisma。没有租户 ID、组织类型、业务角色、独立服务账号或跨组织特殊权限模型。

## 2. 核心实体及关键约束（建议）

| 表 | 关键字段（省略通用时间字段） | 约束与职责 |
| --- | --- | --- |
| person | id, name, mobile, id_card, status, extra_fields, created_app_id, created_by, updated_app_id, updated_by | 人员统一档案；基础资料可空；扩展字段 JSONB；来源不可被重复建档覆盖 |
| person_field | id, code, name, type, required, unique_enabled, enabled, options, sort | 基础资料与动态字段的规则目录；code 唯一；系统 ID 不可修改 |
| person_unique_value | field_id, value_key, person_id | (field_id,value_key) 唯一；(field_id,person_id) 唯一；只登记已启用规则的有效非空值；可由资料及规则重建 |
| organization | id, parent_id, name | 自引用父节点；仅一个根、禁止环；不固定深度 |
| person_organization | person_id, organization_id | 联合主键；人员多节点绑定，用于组织授权及管理员范围 |
| identity_type | id, code, name, enabled | 动态身份类型，code 唯一 |
| person_identity | person_id, identity_type_id, organization_id | 联合唯一；身份对应具体组织节点；与直接组织归属的一致性待确认 |
| relation_type | id, code, forward_name, reverse_name, enabled | 动态有向关系类型，code 唯一 |
| person_relation | id, relation_type_id, from_person_id, to_person_id | (类型,起点,终点) 唯一；一条关系双向查询，不新增关联人权限 |
| account | person_id, username, password_hash, status, created_app_id, created_by, updated_app_id, updated_by | person_id 为主键及人员外键；username 非空时唯一；密码可空 |
| login_identity | id, account_id, provider, namespace, subject | (provider,namespace,subject) 唯一；第三方可信绑定；命名空间按平台实际规则确定 |
| application | id, name, status, registration_policy, access_policy, auth_config | 独立应用；id 为唯一标识及 OAuth Client ID；认证公开配置与秘密材料分开保护 |
| application_org_grant | app_id, organization_id | 联合主键；节点允许向下继承 |
| application_person_grant | app_id, person_id, decision | 联合主键；只存 allow/deny，缺失代表默认 |
| application_api_grant | app_id, operation_code | 联合主键；稳定接口操作编码；默认无权 |
| application_field_grant | app_id, field_id, can_read, can_write | 联合主键；新增字段默认不开放；身份返回权限另按应用配置表达 |
| administrator | account_id, kind, enabled, capabilities | account_id 唯一；仅 super/normal；普通管理员功能编码集合 |
| administrator_org | account_id, organization_id | 联合主键；节点及后代；独立于应用权限 |
| audit_log | id, app_id, actor_account_id, action, resource_type, resource_id, occurred_at, result, detail | 操作主体来源可信；敏感字段与凭证不进日志 |

以上为逻辑候选表，不是已定稿物理结构。业务 ID 的字段类型、可空性、状态枚举、审计引用保留、软删除方式等在正式契约设计时逐项校验。created_by/updated_by 建议引用真实操作账号；自动调用及系统初始化允许为空。created_at/updated_at 与来源字段分别保留；审计日志不能因对象删除而丢失。

会话与协议存储不在此稿提前锁定表结构。OIDC 库选型后依据协议所需持久化对象、会话撤销策略确定 PostgreSQL/Redis 的分工。应用数据范围过滤是否需要关联表，等第 5 节确认后再加入。

## 3. ER 关系图（逻辑稿）

```mermaid
erDiagram
  PERSON ||--o| ACCOUNT : "统一账号"
  ACCOUNT ||--o{ LOGIN_IDENTITY : "登录方式"
  ORGANIZATION o|--o{ ORGANIZATION : "父子节点"
  PERSON ||--o{ PERSON_ORGANIZATION : "组织归属"
  ORGANIZATION ||--o{ PERSON_ORGANIZATION : "节点成员"
  PERSON ||--o{ PERSON_IDENTITY : "身份"
  IDENTITY_TYPE ||--o{ PERSON_IDENTITY : "类型"
  ORGANIZATION ||--o{ PERSON_IDENTITY : "所在节点"
  PERSON ||--o{ PERSON_RELATION : "关系起点"
  PERSON ||--o{ PERSON_RELATION : "关系终点"
  RELATION_TYPE ||--o{ PERSON_RELATION : "关系类型"
  PERSON_FIELD ||--o{ PERSON_UNIQUE_VALUE : "唯一规则"
  PERSON ||--o{ PERSON_UNIQUE_VALUE : "唯一值"
  APPLICATION ||--o{ APPLICATION_ORG_GRANT : "组织授权"
  ORGANIZATION ||--o{ APPLICATION_ORG_GRANT : "继承起点"
  APPLICATION ||--o{ APPLICATION_PERSON_GRANT : "个人授权"
  PERSON ||--o{ APPLICATION_PERSON_GRANT : "允许或禁止"
  APPLICATION ||--o{ APPLICATION_API_GRANT : "接口权限"
  APPLICATION ||--o{ APPLICATION_FIELD_GRANT : "字段权限"
  PERSON_FIELD ||--o{ APPLICATION_FIELD_GRANT : "字段"
  ACCOUNT ||--o| ADMINISTRATOR : "管理员资格"
  ADMINISTRATOR ||--o{ ADMINISTRATOR_ORG : "管理范围"
  ORGANIZATION ||--o{ ADMINISTRATOR_ORG : "管理节点"
```

审计来源、应用配置及协议会话省略于图中，避免将主要业务关系画得过于复杂。

## 4. 关键数据策略（建议）

### 动态字段和唯一检测

基础资料列与 JSONB 扩展字段统一通过 person_field 定义校验规则；不为每个自定义字段新增列。唯一登记表使用规范化后的确定性 value_key，敏感资料建议采用带独立密钥的 HMAC 而非明文值或普通无密钥哈希，具体规范化/加密及轮换策略待安全评审。只有经过类型校验的非空值参与。

创建、修改、规则调整、唯一登记均通过同一事务路径处理。建议人员写入取得共享规则锁，变更字段规则取得排他规则锁；数据库唯一约束是并发兜底，冲突后重新读取全部唯一字段匹配结果，不自动覆盖或合并。启用新唯一规则时扫描历史数据，发现冲突拒绝切换；禁用规则时移除对应登记。必填规则变更与历史数据的处理须明确，不静默补值。性能、锁策略与冲突重试需要专项测试。

### 组织与身份

采用邻接表 parent_id，递归 CTE 计算祖先/后代，不先创建闭包表。单根约束、循环检查及并发移动保护需要数据库和事务共同保证。组织授权由 person_organization 推导，不以身份类型作为应用角色；同一人多个身份时每条身份关联自己的节点。

### 账号与访问授权

一人至多一个账号由唯一约束保证。用户名可空，密码使用安全哈希；第三方身份唯一范围按可信认证来源确定。至少一种有效认证方式由账号修改事务保证。组织授权继承，个人 deny 优先；状态检查独立生效。管理员范围与应用权限独立。应用 API 权限与字段读写权限同时校验，关系查询使用已有接口授权，不增加二次授权。

### 雪花 ID 与审计

建议进程级生成器，显式分配不冲突的 worker 标识，检测时钟回拨，序列耗尽时等待或拒绝。多实例分配方式、位布局及起始时间尚待选择；不在业务字段中编码组织信息。数据库 BIGINT 到 API DTO 的转换保持 bigint -> string，绝不经过 Number。

日志与重要修改同事务保存，记录已认证的主体，不接受请求体伪造来源。敏感值只记录必要变化类型，不记录原始密码、令牌和身份证号。

## 5. 实施前需确认

以下是需求说明书第 12 节的设计影响，不是额外功能。

| 问题 | 本稿建议（尚未批准） |
| --- | --- |
| 身份与组织归属 | 保留直接绑定；创建某节点身份时自动确保对应 person_organization 存在，删除身份不自动移除归属；无组织身份不创建，未入学家长可以没有身份。 |
| 应用接口范围 | 不设置跨组织特殊规则；仅在用户明确确认后增加普通组织节点过滤配置；不混入管理员组织范围。 |
| 注册及准入 | 先支持注册开关及受授权访问，不预先实现邀请或匿名访问。 |
| 人员删除与合并 | 优先停用、外键保护；手动合并及删除的具体语义不在首批迁移中擅自实现。 |
| 初始化 | 初始化单根与超级管理员；身份和关系类型不预设。 |
| 会话与撤销 | 与协议库选型一起评审后落库。 |

优先确认第一个问题，因为它直接决定 person_identity 与 person_organization 的约束、建立与删除事务。

## 6. 后续任务

P1-01 确认必要边界后，补全 P1-02 字段字典与约束、P1-03 并发及 ID 方案，再开展 P1-04 接口设计。用户评审通过后执行 P1-05，正式编写 Prisma 8 契约和迁移。当前仅设计稿，不创建正式业务表，不改写已有需求。

## 7. 字段字典（P1-02）

本节细化第 2 节候选模型。未标 ? 的字段建议非空；? 表示可空；ID = BIGINT；T = timestamptz(3)；J = JSONB；S = text；B = boolean；I = integer。实体主键由服务生成，不使用数据库自增。所有引用字段与被引用主键类型一致。默认采用 RESTRICT 删除策略，不使用大范围级联删除。数据表和 API 属性分别使用 snake_case / camelCase。

普通可修改实体统一记录 created_at、updated_at（T）；关系表记录 created_at 即可，审计日志只记录 occurred_at。时间由可信服务生成。状态枚举暂用受控字符串与 CHECK，具体取值见下表。

| 表 | 字段及类型 | 主键、唯一约束及索引 |
| --- | --- | --- |
| person | id ID；name S?；mobile S?；id_card S?；status S（active/disabled）；extra_fields J（默认空对象）；created_app_id ID?；created_by ID?；updated_app_id ID?；updated_by ID?；通用时间 | PK id；来源引用 application/account；基础资料不硬编码唯一索引，统一走规则登记。按必要查询评估索引；敏感值存储和查询须经安全设计确认。 |
| person_field | id ID；code S；name S；type S；required B；unique_enabled B；enabled B；options J?；sort I；通用时间 | PK id；UNIQUE code；code 稳定不可重用；系统保留 code 不可删除；options 存稳定选项编码及名称 |
| person_unique_value | field_id ID；value_key S；person_id ID | PK(field_id,value_key)；UNIQUE(field_id,person_id)；INDEX(person_id)；FK field/person |
| organization | id ID；parent_id ID?；name S；通用时间 | PK id；FK parent_id→organization；INDEX(parent_id)；仅一条 parent_id IS NULL（部分唯一表达式索引）；禁止 self-parent 与环 |
| person_organization | person_id ID；organization_id ID；created_at T | PK(person_id,organization_id)；INDEX(organization_id,person_id)；双 FK |
| identity_type | id ID；code S；name S；enabled B；通用时间 | PK id；UNIQUE code |
| person_identity | person_id ID；identity_type_id ID；organization_id ID；created_at T | PK(person_id,identity_type_id,organization_id)；INDEX(organization_id,identity_type_id,person_id)；FK 三个实体；若采纳自动绑定建议，另加复合 FK(person_id,organization_id)→person_organization |
| relation_type | id ID；code S；forward_name S；reverse_name S；enabled B；通用时间 | PK id；UNIQUE code |
| person_relation | id ID；relation_type_id ID；from_person_id ID；to_person_id ID；通用时间 | PK id；UNIQUE(relation_type_id,from_person_id,to_person_id)；INDEX(from_person_id,relation_type_id)；INDEX(to_person_id,relation_type_id)；三个 FK；建议 CHECK 起点不等于终点 |
| account | person_id ID；username S?；password_hash S?；status S（active/disabled）；created_app_id ID?；created_by ID?；updated_app_id ID?；updated_by ID?；通用时间 | PK person_id；UNIQUE username（NULL 不参与）；FK person_id→person；用户名大小写规则须统一；至少一种有效登录方式由事务检查 |
| login_identity | id ID；account_id ID；provider S；namespace S；subject S；通用时间 | PK id；UNIQUE(provider,namespace,subject)；INDEX(account_id)；FK account_id→account.person_id；subject 仅来自可信认证响应 |
| application | id ID；name S；status S（active/disabled）；registration_policy S；access_policy S；auth_config J；通用时间 | PK id；注册/准入枚举待确认；认证公开配置不含明文密钥；协议凭证存储结构待 P4 |
| application_org_grant | app_id ID；organization_id ID；created_at T | PK(app_id,organization_id)；INDEX(organization_id,app_id)；双 FK |
| application_person_grant | app_id ID；person_id ID；decision S（allow/deny）；created_at T；updated_at T | PK(app_id,person_id)；INDEX(person_id,app_id)；双 FK；default 用删除该例外记录表示 |
| application_api_grant | app_id ID；operation_code S；created_at T | PK(app_id,operation_code)；FK app_id；操作编码由服务代码目录维护，不允许运行时创造任意接口 |
| application_field_grant | app_id ID；field_id ID；can_read B；can_write B；created_at T；updated_at T | PK(app_id,field_id)；双 FK；两项均 false 时建议删除该授权记录；身份列表读取由接口/返回信息配置控制 |
| administrator | account_id ID；kind S（super/normal）；enabled B；capabilities J；通用时间 | PK/FK account_id；capabilities 为中心管理功能编码集合，非业务角色 |
| administrator_org | account_id ID；organization_id ID；created_at T | PK(account_id,organization_id)；INDEX(organization_id,account_id)；双 FK |
| audit_log | id ID；app_id ID?；actor_account_id ID?；action S；resource_type S；resource_id ID?；occurred_at T；result S；detail J | PK id；INDEX(occurred_at,id)、INDEX(resource_type,resource_id,occurred_at)、INDEX(app_id,occurred_at)、INDEX(actor_account_id,occurred_at)；不级联删除；保留历史主体 ID |

说明：来源字段不得由外部请求体赋值。人员和账号的源记录允许系统初始化或无用户的应用操作，但应用凭证调用必须记录 app_id。系统状态与人员资料配置不同，不允许动态字段规则取消系统 ID/状态基本约束。动态字段 code 的基础字段保留字、选项编码、状态值和类型编码由契约固定；字段规则与授权记录以字段 ID 引用，显示名称变化不破坏引用。

应用数据范围、身份返回筛选的精确配置、会话/令牌存储和普通管理员可授权的应用范围仍待确认/协议设计，不用本表遗漏来暗示已取消。需要时补充最少的配置或关联表，而非通用权限引擎。

## 8. 写入一致性与唯一检测（P1-03）

### 8.1 字段规则

建议支持 text、number、date、datetime、single_select、multi_select、boolean。首期建议只允许文本、精确数字、日期、日期时间、单选参与唯一性；多选与布尔不启用唯一检测。选择项以稳定编码保存。未知、停用、类型不匹配的提交字段拒绝；已有停用字段历史值保留。扩展字段更新按单个 code 合并，不整体替换 JSON；未提交字段保持不变。清空以 null 表示；空字符串按字段规范转换，不对所有类型做隐式强转。姓名、手机号和身份证号的格式规范须确认，不进行真实性验证。

数字建议限制精度并使用确定性的十进制规范形式，禁止 NaN/Infinity；日期使用 YYYY-MM-DD；日期时间统一为 UTC 毫秒。手机号不可转数字；身份证号可按已确认规则归一化末尾字母。不要擅自删国际区号或把不同号码视为相同。唯一 key 使用字段稳定 ID + 规范值的 HMAC-SHA256，输出固定十六进制字符串；独立密钥管理、轮换和敏感原值加密方案待安全评审。禁止在日志中输出唯一 key 或原值。

### 8.2 创建/匹配事务

1. 鉴别可信调用者、检查接口和提交字段权限；不得靠重复匹配探测未授权数据。对允许用于创建的资料进行类型校验与规范化。
2. 在同一事务中获取共享字段规则锁并读取当前规则，按启用的唯一字段查登记表。匹配多个不同人员返回冲突，不泄露未授权记录 ID。
3. 匹配同一已有人员时只返回授权可见的 personId 与 matched 状态，不改变档案、账号、归属或首次来源。对新建档案才执行完整必填检查；已匹配流程的必填校验细节以接口评审为准。
4. 无匹配则分配雪花 ID，写入人员与唯一值登记、首次来源及审计；任一步失败全部回滚。
5. 唯一冲突可能来自并发请求。必须在失败事务退出后开启新事务重新匹配全部唯一字段，限定重试次数；只有确认为登记表的唯一冲突才走该路径，其他数据库异常正常报错。

### 8.3 修改及规则调整

人员修改按规则锁→人员行锁顺序取得锁。根据当前资料和 patch 计算最终状态并验证必填、类型及唯一性，替换本人的登记记录；所有修改和审计原子提交。唯一值冲突返回 409，不转成对他人的更新。先锁定人员行可以防止两次部分修改互相覆盖。

管理员启用唯一规则须取得排他规则锁，扫描历史非空值，列出冲突并拒绝启用；无冲突才在同一事务生成登记并切换配置。禁用唯一规则时同事务清理登记。所有人员写入与规则变更必须遵守该锁约定。建议用 PostgreSQL 事务级 advisory lock 的共享/排他形式实现，锁 key 由应用固定，避免连接池会话级锁残留。多字段写入按字段 ID 排序，统一锁顺序；数据库死锁/序列化冲突进行有限重试。大数据量规则重建方案根据实测优化，首期不增加异步任务系统。

启用新的必填字段如何处理已有缺失值仍待确认；本稿建议先提示历史不满足记录，不无声补值。规则变更、并发创建和更新冲突必须写专项集成测试。本阶段已通过独立 ORM 并发唯一冲突原子性测试，尚未实现上述正式业务逻辑。

### 8.4 组织树、授权及来源

组织结构修改通过固定事务锁串行化；父节点必须存在且不是自身或后代。根节点不可移动或删除。节点移除需先处理子节点、人员绑定及授权，不静默级联。数据库部分唯一索引只能保证最多一个根；初始化和根删除保护保证至少一个根。

身份与节点绑定自动同步为候选方案：新增身份同时确保组织归属，解除归属前如仍有该节点身份则拒绝，删除身份不自动解除归属。尚未得到明确确认，不写入正式约束。

准入判断：应用、人员、账号有效 → 个人 deny → 个人 allow → 所有直接组织节点及祖先中任一授权 → 否则拒绝（针对受授权应用）。组织权限变更后重新判断，不把祖先 grant 复制到个人记录。普通管理员组织范围计算使用同一递归树查询，但与应用授权独立。

审计对成功业务修改与数据同事务写入；拒绝和失败操作的安全日志在失败事务之外记录，避免回滚时丢失。记录结果、操作编码、可信应用/账号及对象标识，敏感字段仅记录发生变更这一事实。

## 9. 雪花 ID 详细方案（建议，待评审）

采用正数有符号 BIGINT 的 63 位有效空间：41 位毫秒时间差、10 位 worker、12 位序列；最高符号位为 0。建议 epoch 为 2026-01-01T00:00:00Z（上线前确定且不得随意调整）。单 worker 单毫秒最多 4096 个 ID；最大 worker 1023，约 69.7 年时间空间。

ID = ((毫秒时间 - epoch) << 22) | (worker << 12) | sequence，所有位运算必须用 bigint。输入时间早于 epoch、超出范围、worker 非法直接报错。时钟回拨时不得生成旧时间 ID；等待恢复或拒绝请求，禁止无条件重置序列。序列耗尽则等待下一毫秒，不在事件循环忙等。

开发环境单实例使用显式 worker 配置；生产扩容前必须实现 worker 独占分配和进程重启安全：持久化已保留的时间上界，实例启动从安全时间之后生成；若 worker 租约不再有效则停止发号。具体持久化方式按部署设计确定，不能仅凭固定 worker 或 Redis 临时键就保证重启/故障时无重复。生产安全实现尚未编写。

单元测试覆盖边界、回拨、耗尽、不同 worker、重启；集成测试验证多实例/持久化策略。API 接收 ID 只接受正十进制字符串，校验 <= 9223372036854775807；拒绝 JSON number、科学计数法、浮点和负数。返回 DTO 显式 bigint.toString()；OpenAPI 使用 string + pattern，不依赖 int64 在 JS 客户端保精度。

## 10. 本轮评审交付

P1-02 / P1-03 详细设计稿已完成，尚未批准实施；接口设计见 06-api-design.md。P1-01 仍有第 5 节业务边界未确认，尤其是身份自动绑定与应用范围。P1-05 必须在评审通过后才执行。正式数据库保持空白。

## 11. P1-05 核心数据库实施记录

用户要求继续下一阶段，按已确定核心结构实施，未将未确认业务规则视为自动批准。

- 正式契约：apps/server/src/prisma/contract.prisma；生成 contract.json / contract.d.ts。
- Prisma CLI 配置：apps/server/prisma.config.ts；读取项目本地 .env。
- 初始迁移：apps/server/migrations/app/20261201T0651_initial_core，包含 101 个操作，创建 19 张 public 业务表。
- 开发库 127.0.0.1:15432/authsys 已完成迁移；db verify 通过。人员、组织、账号均无数据；未初始化超级管理员、身份/关系类型。
- 数据库访问工厂：apps/server/src/prisma/database.ts；ID 字符串校验与转换：apps/server/src/common/id.ts。雪花 ID 生成器、多实例 worker 分配、Nest 生命周期及审计业务服务尚未实现。
- 部分唯一表达式索引约束最多一个组织根；CHECK 禁止直接自引用；任意深度环检测和禁止删除唯一根仍需 P2 事务实现。
- 基础资料唯一性登记表、账号及外部身份唯一性、关联表主键、状态 CHECK、引用限制已落库。人员动态字段的规则锁、规范化、敏感值保护和自动匹配仍未实现。暂不输入真实敏感人员数据。
- 身份/归属独立外键，未添加复合 FK 或自动同步；注册/准入策略列保留字符串且无默认策略；不提供未确定的应用范围表、会话协议表或权限业务实现。审计主体标识保留历史 ID，不设删除级联。
- 测试 SQL 和 ORM 用例在 tests/server/core-schema，脚本自动创建和清理独立随机命名测试数据库。正式库无测试数据。初始迁移已实测验证 19 表写入、12 项数据库约束、ORM 关联查询和 BIGINT ID 编解码。该结果不等同于业务授权、树循环检测或动态唯一匹配已经实现。
- 设计细节未获明确确认的部分仍见第 5 节。首轮实体结构选择如联合主键、状态受控字符串、表名 snake_case 等为依据设计稿的实施决策，尚可用后续迁移调整。

验证命令：pnpm test:db、pnpm db:verify。P2-01 是下一实现任务。

## 12. P2-01 基础能力实施记录

雪花 ID 沿用第 9 节的位布局及 epoch 2026-01-01T00:00:00Z。实际选择 PostgreSQL 持久化发号进度，而非 worker 租约或本地缓存：新增技术表 snowflake_state(worker INT PK, last_value BIGINT)，worker 0–1023；last_value 保存 41 位时间差与 12 位序列组成的 53 位游标，-1 表示未分配。不是人员或权限业务表。

每次发号在独立事务中确保 worker 行存在、锁定该行、按当前毫秒及历史游标分配、更新并提交后返回 ID。同一 worker 的多个进程由共享数据库串行化，不需要独立租约；不同 worker 的位空间不冲突。回拨时拒绝分配，序列耗尽则异步短暂等待并有限重试。业务回滚不返还已分配编号。调用者须在业务事务外预分配 ID，避免嵌套占用连接。开发配置 SNOWFLAKE_WORKER_ID=0。

此方式优先保证正确性，代价是每次发号产生数据库事务；尚无生产负载测试。所有实例须使用同一权威 PostgreSQL 写库；数据库恢复旧备份、持久化状态丢失、独立写库或异步复制故障切换可能重用已分配编号，须在生产部署/灾备阶段防止回退或重新分配 worker，不能把普通重启测试视为灾备验收。未经评审不增加缓存和批量预分配。

DatabaseModule 提供单例 DatabaseService，启动执行真实查询、退出关闭连接池；FoundationModule 提供 SnowflakeService 与 AuditService。OperationSource 仅为内部可信主体的映射入口，分离应用、用户、管理员及系统来源，不代表已经实现凭证验证。创建和更新来源分开生成，更新不覆盖首次来源。AuditService.mutate 将成功审计与业务写入同一事务提交，回调失败后尝试单独记录失败，denied 记录拒绝；审计写入失败回滚业务，提交状态不明确时不谎报业务失败。日志 detail 暂为空对象，不接受任意请求内容或异常原文。

本轮新增迁移 apps/server/migrations/app/20261201T0706_snowflake_state，已在独立测试库验证并应用开发库，现有 19 张业务表加 1 张发号技术表。未改写初始迁移，无默认人员、账号或组织数据。P2-01 完成；P2-02 下一阶段。

## 13. P2-02 组织服务实施记录

OrganizationModule / OrganizationService 位于 apps/server/src/organization。沿用 organization 与 person_organization 表，不增加模型或迁移。服务支持单根初始化、节点创建、改名和移动、平面树快照、节点详情、包含自身的祖先/后代 ID 集合、受引用保护的叶节点删除、人员多节点幂等绑定及解绑。组织节点名称建议去除首尾空白，长度 1–200 字符；不增加同级名称唯一性、组织类型或固定深度。DTO 中所有 ID 为字符串。

所有组织拓扑与归属写入在 AuditService 业务事务内先获取 PostgreSQL 事务级 advisory lock (81012,1)，再进行查询及变更。根唯一索引保持；根不删除、不移动；不允许新增第二根。移动通过递归 CTE 检查目标祖先是否包含自身，并检测目标是否连通根。递归查询使用 UNION 防止历史异常环导致无限循环；列表为平面快照，前端无需假定层级。读取结果不承诺祖先/后代固定排序。组织删除取得节点行锁并检查子节点、成员、身份、应用授权、管理员范围五类引用，不级联删除。

人员归属绑定不要求已有身份，可关联多个节点。重复绑定和解除已不存在的绑定均幂等（前提是人员和节点存在）。身份与归属联动仍未获确认：作为临时保护，解除仍有同节点身份的归属时返回 IDENTITY_MEMBERSHIP_UNCONFIRMED，不删除身份，也不自动同步归属；不是已经确定的产品规则。正式身份模块及后续业务写入须沿用相同事务锁约定，避免竞争产生不一致。未确认的组织授权范围不在本服务实现。

审计记录操作人和应用来源，归属变更额外记录 organizationId 对应的 relatedResourceId 字符串，不记录任意请求内容。当前服务仅注册为 Nest 内部模块，无业务 HTTP 控制器。未来调用方须在同一授权边界内落实权限、范围及并发撤销检查，不能把内部 OperationSource 当作已完成认证。

独立库通过并发根初始化、节点创建/改名/移动、祖先后代查询、根/环保护、25 层树、两客户端相反方向并发移动、人员多节点重复绑定/解绑、身份保护、五类引用限制及审计验证。正式开发库仍无组织、人员、审计数据，实际根节点和超管初始化留待已确认的初始化任务。

## 14. P2-03 人员及字段服务实施记录

PersonModule / PersonService / person-fields.ts 位于 apps/server/src/person。不新增数据表、依赖或数据库迁移。基础字段定义由内部 initializeFields 幂等初始化，name、mobile、idCard 初始可空、非唯一；尚未在实际开发库初始化。管理员后续配置必填、唯一等规则；基础字段不允许停用或改变类型，所有字段 code 与 type 创建后不变，暂不提供删除字段。选项编码稳定；移除正在使用的选项拒绝。停用扩展字段保留历史值，停用时须同时关闭必填和唯一规则。字段定义排序信息可配置，列表以 ID 稳定排序。

字段支持 text、number、date、datetime、single_select、multi_select、boolean。文本去首尾空白，空串视为 null；手机号/身份证号保持字符串，不自行改区号、号码或证件格式，不验证真实性。数字采用精确十进制字符串（整数最多18位、小数最多12位），允许安全整数 JSON number，拒绝不安全整数、浮点 JSON number、指数及非有限值；去除冗余前后零。日期严格日历校验，日期时间要求显式时区并转 UTC；多选禁止重复选项、空数组视为空；布尔不做隐式强转。仅文本、数字、日期、日期时间、单选允许唯一。未确认的类型格式是首期实现约定，可评审调整，尚未定为公开 HTTP 契约。

人员服务使用 PostgreSQL 事务级排他 advisory lock (81012,2) 统一串行化规则变更及人员写入；这是本期简化选择，区别于第 8 节共享规则锁加冲突重试的候选方案。更新同时锁定人员行，扩展字段逐项合并；未提交字段保留，null 清空；停用字段历史值不因普通更新清理。所有写入必须经过相同锁边界，未来账号注册、身份及其他人员写入不得绕过。并发规模较大时再评估共享锁及重试优化，尚未做吞吐压测。

新增或启用必填规则时，如历史档案缺失则拒绝变更，先补齐资料；启用唯一规则扫描历史非空值，有重复即拒绝并回滚；禁用规则同事务清除登记。规则调整保留人员历史值，不自动覆盖、删除或合并档案。唯一登记使用独立稳定 HMAC-SHA256 密钥，value_key 采用 32 位十六进制密钥指纹前缀、冒号、64 位十六进制 HMAC；因此不同配置的实例不会无声生成不同登记。每次规则/人员写入检查已有登记前缀，检测不一致时拒绝操作。该前缀不是密钥、不得用于登录，原值不进入唯一登记。PERSON_UNIQUE_KEY 在本地 .env 单独配置，示例只保留占位；禁止输出、提交或随意更换。更换密钥须有明确迁移重建方案，尚未实现自动轮换。原始人员资料仍保存在基础列/JSONB，HMAC 仅保护唯一登记，不能视为身份证号、手机号等原始资料的加密存储；在安全设计完成前只使用测试数据。

createOrMatch 根据启用规则查找全部唯一字段；匹配一个已有人员返回 matched，不覆盖资料或首次来源，不自动绑定账号、组织、身份或应用。多个不同人员返回冲突；无匹配时才校验完整必填并创建。修改冲突拒绝，不转为更新其他人。停用人员仍保留唯一登记。审计记录实际匹配到的人员 ID、可信主体，不记录字段原值；资料变更与成功审计同事务，失败回滚。Prisma 8 RC 多行清理使用明确 WHERE 的参数化 DELETE，不依赖 ORM 单条删除语义。

本阶段仅提供内部服务（含稳定 ID 分页与详情），不开放 HTTP，不提供真实应用字段读写授权、字段投影或敏感值脱敏；调用方在后续 P3/P4 必须鉴权并执行权限校验。实际生产密钥管理、原值保护、批量性能仍待验收。

独立测试库验证 12 个并发创建只产生一个档案、其余匹配；多唯一字段冲突、部分更新并发、七种字段、精确数字、必填配置及选项规则、唯一规则冲突回滚、停用历史、密钥不匹配拒绝、首次来源及实际匹配审计、分页。回归构建和本地启动通过。正式开发库 20 张表，人员、字段定义、唯一登记、审计数据均为 0。下一阶段 P2-04。

## 15. P2-04 人员身份及关系服务实施记录

AffiliationModule / AffiliationService 位于 apps/server/src/affiliation，沿用 identity_type、person_identity、relation_type、person_relation 四张现有表，无新增迁移。类型编码创建后固定，名称和启用状态可修改；不内置教师、家长、学生或亲子关系等类型，不提供类型硬删除。类型停用保留历史记录，默认查询及登录身份投影排除停用类型，管理端内部查询可显式包含；禁止新增停用类型的关联，重复提交已有记录保持幂等，仍允许移除原有关联。上述停用语义为本阶段实现约定，待 UI/API 评审。

身份关联由人员、身份类型、组织节点联合标识，同一人员可在同一节点拥有多个身份，也可在多个节点拥有同类型身份。创建及删除身份不自动维护直接人员组织绑定，不授予应用访问权限；仍沿用组织服务对存在身份的归属解绑的临时保护。身份与归属自动联动规则尚未确认。登录内部投影仅含 code、name、organizationId、organizationName，不返回子女、独立组织列表或组织路径；调用者仍须进行应用字段和接口权限检查。

人员关系按照类型、fromPersonId、toPersonId 唯一，in/out 根据查询视角转换实际方向。正向与反向提交同一关系复用同一 relationId，不自动生成逆向记录；同一类型的真实相反方向关系仍可单独存在。禁止自关联，删除时验证路径人员确实是关系一端。查询只读取一跳直接关系，返回关联人员 ID、类型、方向和对应名称，支持类型、方向、关联人员启用身份所在具体节点筛选及分页；节点筛选不是授权边界，不新增跨组织规则，不默认返回关联人员敏感资料。所有 ID 以字符串返回。

身份、关系及类型写入暂统一使用与组织树相同的事务级 advisory lock (81012,1)，串行化节点删除、归属变更、身份增加及类型停用，避免竞态；未做生产吞吐压测。审计同事务记录实际关系 ID；身份审计包含人员、组织、类型 ID，不写入关联人员原始资料。正式鉴权、应用字段投影、HTTP 控制器待 P3/P4。

独立库测试通过动态类型编码并发去重、同人多节点多身份、登录投影、停用类型历史保留、归属独立性、双向并发关系去重、一跳查询、学校节点筛选、分页、非关联人员删除保护、审计。前后端构建、Nest 模块启动及数据库契约验证通过。正式开发库仍未初始化身份或关系类型及关联数据。

## 应用标识简化

按用户确认移除 application.code 及其唯一约束，应用仅使用系统生成的雪花 ID 作为唯一标识及 OAuth Client ID；名称用于展示，不要求唯一。新增迁移 remove_application_code 已应用于本地开发库，不修改其他字段、引用、密钥或历史迁移。

## V1.1 人员资料存储加固

原基础字段及 JSONB 物理列保持兼容。业务写入将姓名、手机号、身份证号及扩展资料统一封装为绑定人员 ID 的 AES-GCM 信封，基础资料列为空，extra_fields 为加密信封。API DTO 解密后按权限过滤；禁止绕过 PersonService 写入明文。旧数据启动迁移与密钥轮换规则见 08-hardening-acceptance.md。

## 应用访问 URL

application.url 为可空 text，记录独立应用的访问入口；HTTP/HTTPS 校验，不允许 URL 携带用户名密码。与 OIDC 精确回调地址分离，不参与应用唯一标识和授权判断。增量迁移 add_application_url 已应用，既有应用可保留空值。

## 人员与账号共用 ID（已确认）

账号表保留，删除独立 id 列，person_id 同时为主键及 person.id 外键。登录身份、管理员资格及范围、操作来源等原 account_id/created_by/updated_by 等内部引用现均保存人员 ID；OIDC 库内部 accountId 为协议模型术语，值为人员 ID。账号、管理员 DTO 仅返回 personId；账号管理路径 /accounts/{id} 的 id 同样为人员 ID。审计既有可映射主体及账号资源引用迁移至人员 ID，保留历史审计记录。迁移先更新所有引用，再删除旧主键并恢复约束，事务执行；旧 OIDC 协议记录清除，需要重新登录，应用及凭证配置保持不变。

## 全局认证提供方

新增 auth_provider、application_auth_provider，平台凭证集中加密，应用仅保存关联；旧 providers_cipher 暂留作升级导入，导入后清空。详见 [全局登录提供方](12-global-auth-providers.md)。
