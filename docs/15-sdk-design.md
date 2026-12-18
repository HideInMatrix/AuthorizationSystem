# 第三方服务端 SDK 设计

## Java SDK

[Java SDK 0.1.0](../sdk/java/README.md) 的 Maven 坐标为 `com.authsys:authsys-sdk:0.1.0`。使用 Java 17 语言和 API 目标，在 JDK 21 上构建和测试。独立 Gradle 工程位于 `sdk/java`，与 TypeScript SDK 共用服务端 OpenAPI。根目录执行 `pnpm sdk:generate` 同步生成两种语言的契约，执行 `pnpm test:sdk:java` 检查 Java 契约、运行本地 HTTP 和 OIDC 测试、生成可供 Maven 和 Gradle 使用的本地仓库压缩包。

Java 版使用 OkHttp 和 Jackson 访问业务 API，使用 Nimbus OAuth 2.0 SDK / OpenID Connect SDK 验证 ID Token。每组机密应用凭证复用一个线程安全的 AuthClient，业务系统可通过 Spring Bean 管理。请求对象按次创建。人员投影通过 has 区分字段省略与 null，动态写入接口要求显式传入相应版本。Java 和 TypeScript 采用相同的应用令牌刷新、GET 401 重试及用户会话边界。

## TypeScript SDK 目标与边界

提供标准 TypeScript SDK，供 NestJS 和其他 Node.js 后端访问授权中心。首版 @authsys/sdk 0.1.0，独立包版本；兼容 Node.js >=22，当前 Node 24 / NestJS 12 实测。NestJS 10、11 peer 范围尚未独立测试。业务接口核心使用 Node fetch，用户认证复用 openid-client，@authsys/sdk/nestjs 可选模块通过 register/registerAsync 导出 AuthClient 单例。SDK 不引入中心运行时依赖、数据库字段、权限缓存或新配置模块，统一封装服务端用户认证，复用成熟 OIDC 库，不自研验签。

## 目录与契约

sdk/typescript/src/index.ts 为客户端、传输、令牌与资源接口；user-auth.ts 为用户认证、签名验证、UserInfo 和令牌撤销；nestjs.ts 为动态模块；contract.ts 由 scripts/generate.mjs 读取服务端编译后的 OpenAPI 生成（16 个业务操作、1 个工作台启动操作），check:contract 检测漂移。所有 ID 为字符串；人员投影中未授权字段可省略；动态新增要求字段版本，动态更新要求资料与字段版本。创建和匹配遵循服务端现有语义，不把匹配视为认证。业务 API 返回 data 或抛出结构化 AuthError，OAuth 标准错误不按 VO 解析。只使用当前公开业务路径，不提供管理员凭证功能。

## 子应用请求身份

两套 SDK 都可从当前会话刷新 UserInfo 并校验组织与身份。见[身份选择规范](17-identity-context.md)。组织接口保留 memberships 查询，写入统一通过 identities.bind 和 identities.unbind 完成。

## 令牌、传输与并发

机密应用使用固定 /oidc/token Client Credentials，HTTP Basic 按表单编码凭证。baseUrl 限定为 HTTPS origin；本地测试才允许显式 HTTP 回环。禁止跟随重定向。应用令牌进程内复用，依据 expires_in 及提前刷新窗口计算有效性，使用单调时钟；并发申请同一实例只发一个请求，失败解除 pending。401 使该令牌失效，仅 GET 自动重新申请并重试一次；写入、403、409、超时和网络错误不重放。请求超时含响应体读取。SDK 不缓存权限及业务数据，中心始终执行实时授权。无内部日志，不暴露密钥与原始 OAuth 错误响应；业务错误保留中心 msg。凭证轮换后重建客户端。

## 使用与交付

详见 sdk/typescript/README.md（普通 TS、NestJS 注入、版本写入、异常）。CommonJS 构建产物提供 ESM 命名导入及 require，声明文件与包 exports 一起打包。当前先以本地 npm tarball 交付，未发布公共 npm registry；后续确定组织命名空间、访问策略和发布凭证后再单独发布。中心 Docker 镜像不包含 SDK 运行时代码，工作区清单加入 SDK，两个 Dockerfile 只同步复制其 package.json 以保持锁文件安装一致。

## 验收

契约生成及漂移检查、TS 编译、真实 HTTP mock 并发/过期/401/403/409/超时/重定向、NestJS register/registerAsync 注入测试；隔离数据库启动实际中心，使用未登记回调地址的机密客户端测试全部 16 个业务操作、动态字段版本冲突、无权限字段省略、权限即时撤销及密钥轮换失效。独立工作台启动和交换提供 SDK 方法；平台真实联调尚未进行。测试按项目约定存于本地 tests/sdk。未修改开发数据库。

本地独立 npm tarball 安装、CommonJS require、ESM 命名导入及 TypeScript 负向类型测试（数字 ID、缺少动态字段版本、非法关系方向）均通过。


## 统一第三方认证入口

所有第三方应用固定使用机密客户端，SDK 的 user.begin / user.complete 封装标准 OIDC，支持普通网页登录、企业微信工作台和首次绑定；user.beginWorkbench / user.completeWorkbench 封装独立工作台扩展 grant；user.mini 封装小程序登录、注册、绑定与手机号授权。用户令牌与应用令牌分离，SDK 不缓存或管理业务用户会话。调用方负责一次性挑战的服务端存储、会话绑定、固定回调及消费；原生 code 每次重新取得。中心 ID Token 必须由 openid-client 验证签名、issuer、audience、exp 和 nonce，并核对 UserInfo sub；只返回给服务端。user.profile 使用用户令牌重新校验准入，user.revoke 撤销访问令牌（不保证销毁所有中心 SSO 会话）。小程序示例使用 NestJS 内存业务会话，前端只持有业务随机凭证。生产业务自行选择持久会话及限流方案。
