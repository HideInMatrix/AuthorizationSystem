# AuthorizationSystem TypeScript SDK

面向业务服务端的 TypeScript/JavaScript 客户端，兼容 Node.js CommonJS 与 ESM，提供可选 NestJS 集成。首版 SDK 0.1.0 对应当前授权中心 API（v0.2.17）。Node.js >=22；项目实测 Node.js 24、NestJS 12.6.3。NestJS 10/11 采用相同动态模块 API，尚未独立验证。

## 安装

当前为仓库内首版 SDK，尚未上传 npm registry。维护者在仓库根目录执行：

```sh
pnpm --filter @authsys/sdk pack --pack-destination /tmp
```

将生成的 authsys-sdk-0.1.0.tgz 交给第三方开发者，在其项目执行：

```sh
npm install /path/to/authsys-sdk-0.1.0.tgz
```

业务 API 使用 Node fetch，用户认证使用 openid-client；NestJS 集成使用业务服务已经安装的 @nestjs/common。禁止在浏览器、小程序、客户端前端中使用本 SDK，Client Secret 仅由业务后端保存。

## 授权中心配置

登记机密客户端并启用，取得 Client ID、Secret；按需配置接口权限及人员字段读写权限。纯服务调用无需回调地址。SDK 自动调用 /oidc/token（client_credentials），按 expires_in 复用和提前更新 Access Token；无需手动获取令牌。

## 普通 TypeScript / Node.js

```ts
import { AuthClient } from '@authsys/sdk'

const auth = new AuthClient({
  baseUrl: process.env.AUTH_URL!,
  clientId: process.env.AUTH_CLIENT_ID!,
  clientSecret: process.env.AUTH_CLIENT_SECRET!,
})

const { items } = await auth.persons.list({ page: 1, pageSize: 20 })
const person = await auth.persons.get('124013660732391424')
const organizations = await auth.organizations.list()
```

baseUrl 是授权中心的 HTTPS origin，例如 https://auth.example.com，不含 /api、/oidc 或其他路径。仅本地测试可显式启用 allowInsecureLocalhost: true（仅 HTTP localhost/127.0.0.1/[::1]），生产不使用。每次 HTTP 请求默认 15 秒超时，可通过 timeoutMs 配置。每个业务应用复用一个 AuthClient，避免每个请求创建新实例。

## NestJS

业务模块一次导入 AuthModule，使用 registerAsync 从环境配置加载。可以改用 register 传入同步配置。若使用 @nestjs/config，可在 imports 中导入 ConfigModule、inject 中传入 ConfigService，然后在 useFactory 中读取配置；SDK 不依赖该模块。

```ts
import { Module, Injectable } from '@nestjs/common'
import { AuthModule } from '@authsys/sdk/nestjs'
import { AuthClient } from '@authsys/sdk'

@Injectable()
export class DirectoryService {
  constructor(private readonly auth: AuthClient) {}

  getPerson(personId: string) {
    return this.auth.persons.get(personId)
  }

  listOrganizations() {
    return this.auth.organizations.list()
  }
}

@Module({
  imports: [
    AuthModule.registerAsync({
      useFactory: () => ({
        baseUrl: process.env.AUTH_URL!,
        clientId: process.env.AUTH_CLIENT_ID!,
        clientSecret: process.env.AUTH_CLIENT_SECRET!,
      }),
    }),
  ],
  providers: [DirectoryService],
  exports: [DirectoryService],
})
export class DirectoryModule {}
```

AuthModule 默认非全局，AuthClient 在该模块内为单例。不同应用凭证不要混用同一个客户端实例；多凭证场景由业务项目自行以不同注入 token 创建实例。

## 业务操作

| 资源 | SDK 方法 |
| --- | --- |
| 人员 | persons.list(query), get(id), createOrMatch(body), update(id, body), fields() |
| 组织 | organizations.list(), get(id), memberships(personId) |
| 身份 | identities.types(), list(personId), bind(personId, typeId, orgId), unbind(personId, typeId, orgId) |
| 关系 | relations.types(), list(personId, query), create(personId, body), remove(personId, relationId) |
| 企业微信 | wecom.startWorkbench({redirectUri, nonce}) |

全部 ID 使用字符串，禁止用 number 转换 Snowflake ID。所有业务方法返回实际 data，不包含外层 VO。列表 persons.list 返回 {items}，其他列表按 OpenAPI 定义返回数组，不自行添加 total。未授权人员字段可能不存在（undefined），已授权但未填写为 null（具体以服务响应为准）。

创建或匹配：只有真实新增需要用户提供个人密码及有效登录标识，匹配既有人员时可以不提交密码；匹配不代表完成身份验证，也不覆盖资料或密码。

```ts
const fields = await auth.persons.fields()
const fieldRevision = fields[0]?.fieldRevision
if (!fieldRevision) throw new Error('没有可用的字段配置')
const result = await auth.persons.createOrMatch({
  name: '张三',
  email: 'person@example.com',
  password: userProvidedPassword, // 来自安全注册流程，不使用共享初始密码
  extraFields: { studentNo: 'S-001' },
  expectedFields: fieldRevision,
})
```

动态字段修改必须同时携带人员版本和字段版本，SDK 不会自动获取新版本覆盖冲突。

```ts
const person = await auth.persons.get(personId)
await auth.persons.update(personId, {
  extraFields: { studentNo: 'S-002' },
  expectedRevision: person.revision,
  expectedFields: person.fieldRevision,
})
```

字段编码取自该应用授权字段配置，示例编码不代表系统默认存在。创建或修改 extraFields 的版本要求由类型与运行时共同校验。所有接口、字段授权和唯一性校验仍由授权中心执行。

## 异常、重试和安全

```ts
import { AuthError } from '@authsys/sdk'
try {
  await auth.persons.get(personId)
} catch (error) {
  if (error instanceof AuthError) {
    if (error.code === 403) {
      // 应用无权限，检查中心授权
    } else if (error.code === 409) {
      // 提示重新读取、由业务重新确认变更
    }
  }
  throw error
}
```

AuthError.kind 区分 configuration、validation、network、timeout、oauth、http、protocol、business；业务 code 是中心 VO 的原状态码（HTTP 200 也可能失败），httpStatus 是实际 HTTP 状态。业务 msg 由中心返回。SDK 不记录请求、令牌、密钥、密码及原始异常响应，也不跟随 HTTP 重定向。并发申请令牌合并为一次；令牌只存内存，不缓存权限或人员数据。GET 遇到 401 最多重新申请令牌并重试一次，写操作、403、409、网络超时均不自动重试。密钥轮换后须使用新凭证重建客户端。

应用令牌代表应用，不代表登录用户。所有第三方应用由业务后端持有机密客户端凭证；用户认证复用 openid-client 实现签名与声明验证。业务后端独立管理会话，不把中心令牌返回前端。

## 用户认证

标准浏览器 OIDC（包括密码、SSO、扫码和企业微信工作台）：

```ts
const challenge = await auth.user.begin('https://business.example.com/callback')
// 企业微信工作台使用第二个参数 'wecom_workbench'
// challenge 必须保存在服务端并绑定发起登录的浏览器，回调时原子一次性消费。
// 浏览器跳转 challenge.authorizationUrl
const user = await auth.user.complete(callbackUrl, challenge)
```

callbackUrl 必须使用登记的固定回调及真实 query，不能信任任意 Host 或前端传入的回调地址。user.sub 为验证后的统一人员 ID，user.profile 为授权资料，user.accessToken 仅在业务后端保留。auth.user.profile(user) 重新读取用户资料，auth.user.revoke(user) 撤销该访问令牌。

小程序后台收到 wx.login code 后：

```ts
const user = await auth.user.mini({ code })
// 首次注册：{ code, registration: { email }, newPassword }
// 已有账号绑定：{ code, bindUsername, bindPassword }
// 已登录补充手机号：{ code, phoneCode, expectedSub: verifiedBusinessSession.sub }
```

每次提交必须使用新的平台 code。expectedSub 由业务后台根据已验证的业务会话确定，不接受前端自行声明。AuthError.reason 返回允许公开的认证错误标识。业务后台以 user.sub 创建自己的业务会话，前端只取得自己的业务凭证和授权资料。参见小程序 NestJS 示例。

独立企业微信扩展 grant 可使用 user.beginWorkbench(redirectUri) 和 user.completeWorkbench(code, state, challenge)，挑战同样由业务后端绑定浏览器并一次性消费；仅支持已绑定成员，首次注册/绑定使用标准 OIDC 工作台模式。

## 维护

在仓库根目录执行 pnpm sdk:generate 更新 OpenAPI 生成类型与路由，pnpm test:sdk 检查契约并运行本地单元和隔离数据库集成测试。生成契约保留在 SDK 源码目录中，外部安装不依赖授权中心源码或构建环境。

## 业务请求的组织与身份

在应用配置开启 UserInfo 返回身份，按[子应用规范](../../docs/17-identity-context.md)传入 `X-Organization-Id` 和 `X-Identity-Code`。以下中间件在本地会话认证后运行。用自己的会话读取函数替换 `loadSession`。

```ts
import {createIdentityMiddleware, identitiesForOrganization, type IdentityRequest, type UserSession} from '@authsys/sdk'

type RequestWithSession = IdentityRequest & {sessionId: string}
declare function loadSession(id: string): Promise<UserSession | undefined>
const session = (req: RequestWithSession) => loadSession(req.sessionId)
const requireIdentity = createIdentityMiddleware(auth, session)
const readNotices = createIdentityMiddleware(auth, session, {allowAll: true})
// app.post('/school/grades', requireIdentity, saveGrades)
// app.get('/school/notices', readNotices, listNotices)
// 处理器使用 req.identityContext 中的 sub、organizationId、identityCode、identities 校验业务权限。

const choices = identitiesForOrganization(await auth.user.profile(user), '101')
```

通过 `next(error)` 交给应用处理异常。仅明确开放的 GET 路由接受 `all`。手动集成可用 `resolveIdentityContext(verifiedProfile, request, options)`。归属由有效身份推导，原组织写方法改用 `auth.identities.bind(personId, typeId, orgId)` 和 `unbind`。
