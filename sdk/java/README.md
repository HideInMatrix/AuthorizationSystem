# AuthorizationSystem Java SDK

`com.authsys:authsys-sdk:0.1.0` 面向 Java 17+ 服务端，对应授权中心 v0.2.17。使用 JDK 21 及 `--release 17` 构建和测试。同步 API，可直接在普通 Java 或 Spring 中使用。仅用于持有机密客户端凭证的业务后端。

## 安装

当前通过 `authsys-sdk-0.1.0.zip` 交付，未发布到 Maven Central。将压缩包内的 `repository/` 解压到业务工程的 `vendor/authsys/repository/`。保留仓库目录结构，POM 中声明了 Nimbus、Jackson 和 OkHttp，构建工具从 Maven Central 或公司镜像解析这些依赖。

Maven 的 `pom.xml` 添加以下配置，已有对应节点时合并内容。

```xml
<repositories>
  <repository>
    <id>authsys</id>
    <url>file://${project.basedir}/vendor/authsys/repository</url>
  </repository>
</repositories>
<dependencies>
  <dependency>
    <groupId>com.authsys</groupId>
    <artifactId>authsys-sdk</artifactId>
    <version>0.1.0</version>
  </dependency>
</dependencies>
```

Gradle Kotlin DSL 使用相同的仓库目录。

```kotlin
repositories {
    maven { url = uri("vendor/authsys/repository") }
    mavenCentral()
}
dependencies {
    implementation("com.authsys:authsys-sdk:0.1.0")
}
```

## 创建客户端

在授权中心登记并启用机密应用，按需授予接口权限和人员字段读写权限。纯服务调用无需回调地址。每组凭证复用一个线程安全的客户端，密钥轮换后用新凭证重建实例。

```java
import com.authsys.sdk.*;
import com.authsys.sdk.Models.*;
import java.util.Map;

AuthClient auth = new AuthClient(
    System.getenv("AUTH_URL"),
    System.getenv("AUTH_CLIENT_ID"),
    System.getenv("AUTH_CLIENT_SECRET")
);
var people = auth.persons().list(1, 20).items();
var organizations = auth.organizations().list();
```

`AUTH_URL` 填授权中心 HTTPS origin，例如 `https://auth.example.com`，不含路径。每次 HTTP 请求默认超时 15 秒，含响应体读取。五参数构造器可指定 `timeoutMs`（1 至 120000）和 `allowInsecureLocalhost`（默认 false）。仅本地测试允许显式打开 HTTP 回环地址 localhost、127.0.0.1 或 [::1]。

Spring 可在已有的 `@Configuration` 类中声明 Bean，然后使用构造器注入 `AuthClient`。SDK 无 Spring 运行时依赖。

```java
@Bean
AuthClient authClient(org.springframework.core.env.Environment env) {
    return new AuthClient(env.getRequiredProperty("AUTH_URL"),
        env.getRequiredProperty("AUTH_CLIENT_ID"), env.getRequiredProperty("AUTH_CLIENT_SECRET"));
}
```

## 应用调用

| 入口 | 方法 |
| --- | --- |
| `auth.persons()` | `list()`、`list(page, pageSize)`、`get(id)`、`createOrMatch(input)`、`update(id, patch)`、`fields()` |
| `auth.organizations()` | `list()`、`get(id)`、`memberships(id)` |
| `auth.identities()` | `types()`、`list(id)`、`bind(id, type, org)`、`unbind(id, type, org)` |
| `auth.relations()` | `types()`、`list(id)`、`list(id, filter)`、`create(id, input)`、`remove(id, relation)` |
| `auth.wecom()` | `startWorkbench(redirectUri, nonce)` |

所有 ID 使用正十进制字符串，最长 19 位且不超过有符号 BIGINT 上限。接口成功时直接返回 data。人员列表使用 `items()`，其他列表返回 List。人员投影用 `person.has("mobile")` 判断授权中心是否返回字段，已返回但没有填写时 `person.mobile()` 可以为 null。

```java
var fields = auth.persons().fields();
String fieldVersion = fields.stream()
    .filter(f -> f.code().equals("studentNo") && f.canWrite())
    .findFirst().orElseThrow().fieldRevision();

var result = auth.persons().createOrMatch(new PersonInput()
    .name("张三").email("person@example.com").password(userProvidedPassword)
    .extraFields(Map.of("studentNo", "S-001"), fieldVersion));

var person = auth.persons().get(result.personId());
var updated = auth.persons().update(person.personId(), new PersonPatch()
    .extraFields(Map.of("studentNo", "S-002"), person.revision(), person.fieldRevision()));

var filter = new AuthClient.RelationQuery(1, 20, relationTypeId, null, Direction.OUT);
var edges = auth.relations().list(person.personId(), filter);
```

示例中的 studentNo 需事先获授权。仅新增时必须提供用户自设密码和有效登录标识。匹配既有人员不会覆盖资料或证明身份，后续修改需另行确认业务权限。PersonInput、PersonPatch、MiniLoginInput 按请求创建。未调用的 setter 不提交，`new PersonPatch().mobile(null)` 明确请求清空手机号。动态字段值支持字符串、有限数值、布尔值、字符串列表和 null。

## 用户登录

浏览器登录需要在中心登记固定回调地址。业务后端将 challenge 保存在服务端并绑定当前浏览器，向浏览器只发送跳转地址。回调时原子取出并删除该 challenge，使用可信固定地址与实际原始查询串组合 callbackUrl，不信任请求 Host。时间戳 expiresAt 为 Unix 毫秒。

```java
var challenge = auth.user().begin("https://business.example.com/callback");
// 保存 challenge 后，将浏览器重定向到 challenge.authorizationUrl()

// 在回调处理器中使用已取出的一次性挑战
var session = auth.user().complete(callbackUrl, challenge);
String personId = session.sub();
var profile = session.profile();
var refreshed = auth.user().profile(session);
auth.user().revoke(session);
```

`begin` 的可选第二参数为 `UserAuth.Channel.WECOM_WORKBENCH` 或 `UserAuth.Channel.WECOM_BIND`。独立工作台扩展授权使用 `beginWorkbench(redirectUri)` 和 `completeWorkbench(code, state, challenge)`，仅支持已绑定成员，同样要求一次性消费挑战。

小程序后端根据需要选择一种调用。每次调用都要使用新的 wx.login code，补充手机号时 expectedSub 来自已验证的业务会话。

```java
auth.user().mini(MiniLoginInput.login(code));
auth.user().mini(MiniLoginInput.register(code, new PersonInput().email(email), newPassword));
auth.user().mini(MiniLoginInput.bind(code, username, password));
auth.user().mini(MiniLoginInput.login(code).phoneCode(phoneCode).expectedSub(verifiedSub));
```

SDK 固定发现端点，校验 ID Token 的 RS256 签名、issuer、audience、有效期、nonce 和 UserInfo 的 sub。业务后端根据已验证的 sub 建立自己的会话，不向前端发送中心令牌、密钥或完整 UserSession。应用令牌独立缓存，SDK 不持久化用户会话。revoke 撤销该访问令牌，不负责清理业务会话及全部中心 SSO 会话。

## 错误和重试

```java
try {
    return auth.persons().get(personId);
} catch (AuthError error) {
    if (Integer.valueOf(403).equals(error.code())) {
        // 检查应用准入与接口权限
    }
    throw error;
}
```

`AuthError.kind()` 区分 CONFIGURATION、VALIDATION、NETWORK、TIMEOUT、OAUTH、HTTP、PROTOCOL 和 BUSINESS。`code()` 为业务或 HTTP 错误码，`httpStatus()` 为 HTTP 状态，两者都可能为空。HTTP 200 也可能携带业务失败。业务错误保留中心消息，OAuth 错误仅通过 `reason()` 提供允许公开的标识，如 registration_required、account_binding_required、binding_credentials_invalid。不要记录凭证、用户资料、请求体或授权回调。

并发请求合并应用令牌申请，根据有效期提前刷新。仅业务 GET 在 401 后重新取令牌并重试一次。写操作、403、409、网络错误和超时不自动重放。遇到 409 应重新读取并让业务方确认修改。SDK 不跟随 HTTP 重定向，不缓存接口权限或人员数据。

## 维护者构建

在源代码仓库根目录设置 JDK 17 或 21 的 JAVA_HOME 后执行。

```sh
pnpm sdk:generate       # OpenAPI 变化时更新两个 SDK 的契约
pnpm test:sdk:java      # 构建服务端、检查契约、运行 Java 测试并打包
```

独立构建可在 `sdk/java` 执行 `./gradlew clean bundleSdk`，Windows 使用 `gradlew.bat clean bundleSdk`。产物为 `build/distributions/authsys-sdk-0.1.0.zip`，包含 SDK JAR、源码 JAR、Maven POM、Gradle 元数据和接入说明。Gradle Wrapper 已固定发行包校验值。

## 业务请求的组织与身份

开启 UserInfo 返回身份后，在子应用的 Filter 或 Spring MVC 拦截器中调用以下代码。session 来自后端会话，headers 为保留重复值的 `Map<String, List<String>>`，例如 Spring HttpHeaders。前端传 `X-Organization-Id` 和 `X-Identity-Code`。

```java
var guard = new IdentityInterceptor(auth.user());
var context = guard.intercept(session, method, headers);
// 把 context 存入本次请求。按 sub()、organizationId()、identities() 执行业务授权。

var noticeGuard = new IdentityInterceptor(auth.user(), true); // 仅挂在允许汇总的 GET 接口
var choices = IdentityContext.identitiesForOrganization(auth.user().profile(session), "101");
```

拦截器每次按会话读取 UserInfo。校验失败抛出 AuthError，终止业务处理。手动集成可用 `IdentityContext.resolve(verifiedProfile, method, headers, allowAll)`。详见[子应用规范](../../docs/17-identity-context.md)。归属改为只读，维护身份使用 `auth.identities().bind(personId, typeId, orgId)` 和 `unbind`。
