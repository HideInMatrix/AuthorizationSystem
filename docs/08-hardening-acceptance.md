# 安全加固及收尾验收 V1.1

## 本轮实施

- 人员姓名、手机号、身份证号、动态字段统一使用独立 PERSON_DATA_KEY 的 AES-256-GCM 加密信封，绑定人员 ID 作为 AAD。当前物理资料列仅存空值：基础资料列写 NULL，extra_fields 存加密信封。启动时在规则写锁下验证并轮换现行信封；拒绝旧明文资料。错误密钥、篡改或跨人员替换拒绝读取。唯一登记继续用独立 HMAC。
- 人员 HMAC 轮换从解密后的真实值核对旧登记，再事务重建，不允许未知密钥、漏登记或冲突。OIDC 协议、客户端密钥及外部配置加密信封仅接受 oidc-v1 格式并支持密钥版本。密钥轮换进行完整扫描，生产大库必须预演并安排维护窗口。旧 PostgreSQL 物理页、WAL、旧备份中的历史明文不能靠应用更新保证消除；迁移生产历史库需安全重建/备份保管及按保留策略处理旧介质。账号名、组织名称、外部身份标识及授权关联不属于本轮人员资料信封保护范围。
- OAuth 扩展授权 urn:authsys:grant-type:wechat-mini-code 实现原生小程序代码交换、注册、登录、标准访问令牌/ID Token、UserInfo、会话及撤销。微信交换仍需真实平台验收。不会把 OpenID、手机号或身份证号直接当作可信凭证。
- OpenAPI 3.1 文档覆盖 92 个 REST/系统 HTTP 操作，与实际控制器路径一致；通过 Swagger Parser 校验。OIDC 标准协议由 discovery 描述。Swagger 页面实际浏览器验证通过。动态字段及授权返回由运行时配置决定，机器契约不代替权限校验。
- shadcn 官方 new-york-v4 registry 的 Button、Input、Textarea、Label、Card、Table 已实际安装使用。CLI 两次超时，采用官方 registry JSON，按项目配置调整 cn 导入路径。radix-ui 依赖已安装；保留原生 select/checkbox 及现有整体布局。
- 普通管理员关系查询复用既有人员管理范围，在 SQL 分页前过滤不可管理的关联人员；按组织节点筛选须具备该节点的普通组织读取权限。这不是新增关系专属权限或应用数据隔离。
- 生产模板 deploy/Caddyfile；可信回环 TLS 代理配置、HTTPS Cookie 及 API no-store。本地代理测试使用一次性自签名证书并在测试进程信任该证书，未关闭 TLS 校验。不是正式域名证书签发或真实生产 Caddy 部署验收。

## 密钥轮换运行手册

所有轮换测试均用独立测试库和临时测试密钥，未替换实际用户运行密钥。实际操作前停止所有旧版后端及多实例写入，安全备份数据库与匹配密钥版本。使用运维密钥管理器准备新随机 32 字节密钥（十六进制）或新的 RSA 签名 JWK，保留旧密钥作为过渡配置。不要将实际密钥写进文档、shell 历史、提交或日志。首次启动的 keys:init 不会轮换已有密钥。

| 当前配置 | 旧版本过渡配置 | 轮换机制 |
| --- | --- | --- |
| PERSON_DATA_KEY | PERSON_DATA_PREVIOUS_KEYS | 解密验证并重新加密人员资料 |
| PERSON_UNIQUE_KEY | PERSON_UNIQUE_PREVIOUS_KEYS | 验证所有原登记，原子重建唯一登记 |
| OIDC_STORAGE_KEY | OIDC_STORAGE_PREVIOUS_KEYS | 重新加密协议记录、应用密钥及平台配置 |
| OIDC_COOKIE_KEY | OIDC_COOKIE_PREVIOUS_KEYS | 新 Cookie 签名及旧 Cookie 验证 |
| OIDC_SIGNING_JWK | OIDC_SIGNING_PREVIOUS_JWKS | 新签名密钥优先；旧公钥继续由 JWKS 发布 |

过渡配置是逗号分隔的旧密钥值；签名 JWK 仍采用 base64url JSON。当前 oidc-provider 要求配置签名私钥，旧签名私钥在过渡期需受保护，JWKS 只发布公钥。应用支持上述轮换机制；实际安全配置注入、密钥保管及退役由运维执行，未提供自动改写真实密钥文件的命令。

新配置启动后完成扫描迁移，验证接口、人员匹配、令牌、会话、客户端及平台配置。按令牌有效期和客户端 JWKS 缓存等待签名旧钥退役；Cookie 过渡至少覆盖现有会话期限（24h），OIDC 临时交互过渡至少覆盖其 TTL（10min）。资料与索引旧钥也需保留到独立验证通过。旧备份需对应历史密钥。轮换失败不删除旧密钥，不用随机新钥强行启动，不回滚到无法读取新密文的旧二进制。密钥操作记录应进入运维审计。多实例无停机轮换及外部 KMS 尚未实施。

## 小程序接入

超级管理员登记独立应用，协议配置选 public，纯小程序允许无回调；在认证管理创建 wechat_mini 平台提供方（AppID/Secret），再在应用认证接入中关联。需 HTTPS 域名及微信小程序合法请求域名。平台 Secret 不放在小程序中。

小程序每次调用 wx.login 获取新的临时 code，通过 HTTPS form-urlencoded 请求 discovery 返回的 token_endpoint：

```text
grant_type=urn:authsys:grant-type:wechat-mini-code
client_id=系统应用ID
wechat_code=wx.login返回的临时凭证
nonce=客户端生成的16至128位安全随机字符串
```

无绑定时 token 端点返回 invalid_grant（registration_required）。用户确认后重新 wx.login，附加 registration JSON 字符串；邮箱仅在管理员设为必填时要求，普通密码自主注册需要有效且唯一的邮箱或手机号登录名。v0.2.6 新增 phone_code、bind_username/bind_password、new_password、expected_sub；中心使用微信服务器验证手机号授权及 UnionID，范围限定于管理员确认的同一开放平台。任何冲突均不自动合并。已绑定人员始终得到相同 sub，应用准入独立，未授权拒绝签发令牌。返回 access_token、token_type、expires_in、scope、id_token；验证 ID Token 签名/iss/aud/nonce/exp；UserInfo 与个人会话接口沿用现有标准流程。重新认证必须使用新平台 code；第三方自行管理业务会话，无 refresh token grant。详见 examples/mini-program/README.md。实际 HTTPS 联调使用模拟平台，真机仍待验收。

平台资料参考微信开发文档：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html 和 https://developers.weixin.qq.com/miniprogram/dev/api-backend/open-api/login/auth.code2Session.html 。本项目扩展授权与标准授权码流程独立，不宣称微信官方支持自定义 grant。

## 实测

所有写入测试均为独立临时数据库；测试账户、模拟应用和证书均为临时夹具。

| 命令 | 实测结果 |
| --- | --- |
| pnpm typecheck / build | 通过 |
| pnpm test:db | P2、P3、真实 OIDC/HTTP、小程序模拟、人员资料/HMAC/协议密钥轮换全部通过 |
| pnpm test:openapi | OpenAPI 3.1 与 75 个控制器操作一致，通过规范校验 |
| pnpm test:browser | 初始化、登录/退出、八视图、组织、字段、人员、身份/关系、账号、应用三类授权、协议配置、普通管理员配置、移动端宽度及 Swagger 页面通过 |
| pnpm test:security | 密文篡改、跨人员替换、错误密钥事务回滚、三类存储/登记密钥轮换通过 |
| pnpm test:backup-load | pg_dump/pg_restore 独立库恢复，密文读取、唯一匹配、密码登录、契约一致性通过 |
| pnpm test:https | TLS 代理、证书验证、安全 Cookie、PKCE、签名验证、重启后新签名密钥及旧 JWKS/Cookie 过渡通过 |
| pnpm audit --prod | 本次查询无已知漏洞；不是完整渗透测试 |
| pnpm db:verify | 开发库契约一致 |

最终一轮本机性能基线（不是生产容量承诺）：

| 操作 | 请求数 | 并发 | 吞吐/秒 | P95 | 错误 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 不同人员创建（内部服务） | 100 | 10 | 118.4 | 168ms | 0 |
| 重复人员匹配（内部服务） | 100 | 10 | 211.7 | 66ms | 0 |
| 加密人员读取（内部服务） | 200 | 20 | 6226.7 | 6ms | 0 |
| HTTPS 管理员人员列表 | 200 | 20 | 282.4 | 118ms | 0 |

## 必须由外部条件支持的验收门槛

- 微信、企业微信真实平台配置、回调域名及真机：代码和模拟集成不等于真实平台成功。正式环境由管理后台输入凭证，不在聊天中提交 Secret。
- 正式部署主机、域名、DNS/证书、生产基础设施、容量目标及安全验收：已有模板和本地 HTTPS/恢复/并发基线；未实际部署、未进行第三方渗透测试、多实例及生产灾备。
- 两项产品规则仍需确认，避免将未批准设计实施为强制行为：应用 API 继续按集团共享资源的接口及字段权限执行，不使用应用准入组织做 API 数据范围；身份节点关联与直接组织归属继续独立维护，解绑仍有身份的节点暂拒绝，不自动授予组织准入。原需求第12节不因此删除。已在应用后台明确提示当前数据范围。
- 其他原需求中待确认的合并删除、找回方式、第三方注销边界仍按最小实现。不增加关系权限、跨组织隔离、预设业务身份或角色体系。
