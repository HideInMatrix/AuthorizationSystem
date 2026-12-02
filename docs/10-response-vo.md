# VO 统一业务响应

参考用户文章：https://blog.micromatrix.org/archives/f96486c4ce6c 中 VO 层的 ResultVO<T> 与 VOUtils.success/error，按最新确认调整为统一 HTTP 200。

- REST 业务 JSON（管理员、第三方应用、个人会话、健康检查、初始化状态）固定返回 HTTP 200，结构为 code:number、msg:string、data:T|null。
- 成功 code=0（包括原 HTTP 201 的创建操作），msg=接口调用成功；失败 code 为原 HTTP 错误状态（400、401、403、404、405、409、413、415、422、429、500、503 等），data=null。取消此前独立 1001–1056 编码。同类错误可以共用状态码，具体原因由后端 msg 区分。
- ResultVO 定义于 src/vo/result.vo.ts，VOUtils 定义于 src/utils/vo-utils.ts。全局 ResultInterceptor 将 Controller 成功响应设为 HTTP 200；SafeHttpErrors 将异常转为 HTTP 200 的失败 VO；初始化状态的中间件同样包装。Service 保持纯业务返回，已有 ResultVO 不重复包装。保留 false、0、空字符串。
- 错误状态及安全中文说明集中维护在 result-errors.ts。未知异常不暴露堆栈、数据库细节或凭证。前端统一按 code 判定成功/失败，401 处理会话失效，直接展示 msg，不维护业务错误消息映射。
- OAuth/OIDC discovery、JWKS、token、UserInfo、revocation 等协议端点保留标准 HTTP 状态及原格式。Swagger、HTML、静态资源、CORS 预检不属于业务 JSON。网络中断、代理故障等未进入应用的请求不能保证 HTTP 200，客户端仍应处理传输异常。
- OpenAPI 全部业务操作使用 HTTP 200，响应 schema 为成功/失败 oneOf；测试应用显示真实 HTTP 状态及业务 code。旧外部客户端需要更新业务状态判断。监控不能只看 HTTP 200，需统计 VO code 及异常日志；无需数据库迁移。

## 错误状态与消息

| 业务 code | 内部错误名 | 后端 msg |
| --- | --- | --- |
| 429 | RATE_LIMITED | 请求过于频繁，请稍后重试。 |
| 401 | UNAUTHENTICATED | 登录已失效，请重新登录。 |
| 403 | FORBIDDEN | 没有执行此操作的权限。 |
| 400 | INVALID_REQUEST | 提交内容不符合要求。 |
| 400 | INVALID_NAME | 请输入有效名称。 |
| 400 | INVALID_APP_URL | 请输入合法的 HTTP 或 HTTPS 应用地址。 |
| 400 | INVALID_CODE | 编码格式不正确。 |
| 400 | INVALID_CONFIG | 配置不合法。 |
| 400 | INVALID_POLICY | 策略不合法。 |
| 400 | INVALID_USERNAME | 用户名须为 3–64 位字母、数字或 _ . -。 |
| 400 | INVALID_PASSWORD | 密码至少 12 个字符。 |
| 401 | INVALID_CREDENTIALS | 用户名或密码错误。 |
| 400 | INVALID_IDENTITY | 登录身份不合法。 |
| 400 | INVALID_REDIRECT_URI | 回调地址须为 HTTPS 或本地回环地址。 |
| 400 | INVALID_CLIENT_MODE | 客户端类型不合法。 |
| 400 | INVALID_OPERATION | 接口操作不合法。 |
| 400 | INVALID_FIELD_RULE | 字段规则不合法。 |
| 400 | INVALID_FIELD_OPTIONS | 选项格式不合法。 |
| 400 | INVALID_FIELD_CODE | 字段编码不合法。 |
| 422 | FIELD_NOT_AVAILABLE | 字段不存在或未启用。 |
| 422 | FIELD_VALIDATION_FAILED | 字段值或必填规则校验失败。 |
| 400 | PASSWORD_PAIR_REQUIRED | 用户名与密码必须同时提供。 |
| 400 | LOGIN_REQUIRED | 需要登录凭证。 |
| 404 | NOT_FOUND | 记录不存在或已删除。 |
| 409 | PERSON_UNAVAILABLE | 人员状态不可用。 |
| 409 | ROOT_EXISTS | 根组织已存在。 |
| 400 | ROOT_REQUIRED | 请先创建根组织。 |
| 409 | ROOT_PROTECTED | 根组织不能删除或移动。 |
| 409 | ORGANIZATION_CYCLE | 不能移动到自身或后代节点。 |
| 409 | REFERENCE_CONFLICT | 记录仍被引用，不能删除。 |
| 409 | IDENTITY_MEMBERSHIP_UNCONFIRMED | 该归属仍存在身份记录，请先处理身份。 |
| 503 | TREE_INCONSISTENT | 组织树状态异常。 |
| 409 | TYPE_CODE_EXISTS | 类型编码已存在。 |
| 409 | TYPE_DISABLED | 类型已停用。 |
| 400 | SELF_RELATION | 不能与本人建立该关系。 |
| 409 | FIELD_CODE_EXISTS | 字段编码已存在。 |
| 409 | FIELD_RULE_CONFLICT | 现有人员资料不满足新规则，请先处理历史数据。 |
| 409 | PERSON_MATCH_CONFLICT | 多个唯一字段匹配到不同人员，不能自动合并。 |
| 409 | PERSON_UNIQUE_CONFLICT | 该字段值已被另一位人员使用。 |
| 503 | FIELD_RULES_NOT_INITIALIZED | 请先完成系统初始化。 |
| 503 | UNIQUE_KEY_MISMATCH | 唯一性登记配置异常。 |
| 409 | ACCOUNT_EXISTS | 该人员已有账号。 |
| 409 | USERNAME_EXISTS | 用户名已被使用。 |
| 409 | IDENTITY_BOUND | 该登录身份已绑定其他账号。 |
| 409 | LAST_LOGIN_REQUIRED | 至少保留一种登录方式。 |
| 409 | SUPER_ADMIN_PROTECTED | 超级管理员不可通过此操作停用或降级。 |
| 409 | CODE_EXISTS | 编码已存在。 |
| 403 | REGISTRATION_CLOSED | 应用已关闭注册。 |
| 409 | REGISTRATION_EXISTING_PERSON | 已有人员档案，请通过可信身份绑定流程开通账号。 |
| 400 | EXTERNAL_PROVIDER_UNAVAILABLE | 第三方登录尚未配置。 |
| 400 | EXTERNAL_CREDENTIAL_INVALID | 第三方登录凭证无效。 |
| 400 | EXTERNAL_HTTPS_REQUIRED | 第三方授权回调必须使用 HTTPS。 |
| 500 | INTERNAL_ERROR | 服务器暂时无法完成请求。 |
| 500 | HTTP_ERROR | HTTP 请求失败。 |
| 413 | PAYLOAD_TOO_LARGE | 请求内容过大。 |
| 415 | UNSUPPORTED_MEDIA_TYPE | 请求内容类型不受支持。 |
| 405 | METHOD_NOT_ALLOWED | 请求方法不受支持。 |
| 503 | SERVICE_UNAVAILABLE | 服务暂不可用。 |
