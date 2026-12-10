# 微信小程序服务端认证示例

本示例由原生微信小程序前端和独立 NestJS 后台组成。前端只调用业务后台，后端通过 @authsys/sdk 接入授权中心；微信 AppID/Secret 仅在授权中心配置，业务 Client ID/Secret 仅在业务后台配置。

```mermaid
sequenceDiagram
  participant M as 小程序
  participant B as NestJS 业务后台
  participant A as 授权中心
  participant W as 微信平台
  M->>W: wx.login
  W-->>M: 临时 code
  M->>B: code / 注册或绑定资料
  B->>A: Client Secret Basic + code + nonce
  A->>W: 服务端验证平台身份
  W-->>A: 可信用户身份
  A->>A: 注册绑定、统一人员及准入
  A-->>B: 中心用户令牌
  B->>A: 校验后的 UserInfo 请求
  A-->>B: 授权资料
  B-->>M: 业务会话凭证 + 人员资料
```

## 配置

1. 授权中心新建并启用微信小程序提供方（真实 AppID/Secret）；登记机密应用、关联提供方、启用小程序渠道，按需配置注册、自动授权及字段权限。无需回调地址。
2. 将 .env.example 复制为 .env，配置 AUTH_URL（中心 HTTPS origin）、AUTH_CLIENT_ID、AUTH_CLIENT_SECRET。此文件只属于业务后台，不打包到小程序。仓库根目录执行：

```bash
pnpm --filter @authsys/sdk build
pnpm --filter @authsys/mini-program-demo build
pnpm --filter @authsys/mini-program-demo start
```

3. 为业务后台配置 HTTPS 反向代理（默认监听 127.0.0.1:5190）；微信公众平台 request 合法域名使用业务后台 HTTPS 地址。修改 miniprogram/config.js 中 backendUrl；微信开发者工具导入本目录，选择实际小程序 AppID。

## 前端接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | /auth/login | code，按需提交注册、绑定或手机号授权信息 |
| GET | /auth/profile | 业务会话 Bearer 凭证 |
| POST | /auth/logout | 清除业务会话、撤销中心访问令牌 |

注册须提供独立个人密码和合法登录标识，已有账号绑定须验证原账号密码。每次重新取得 wx.login code；手机号授权独立 code。已登录补充手机号由后台从业务会话取得 expectedSub，不信任前端提供的人员 ID。中心检查身份冲突、注册和应用准入，拒绝自动合并。

后台使用 SDK user.mini 调用 urn:authsys:grant-type:wechat-mini-code，Client Secret Basic，服务端生成 nonce，验证 ID Token 签名/iss/aud/exp/nonce 与 UserInfo sub。前端只接收 sessionToken、expiresAt、profile，不包含中心令牌、OpenID、UnionID、session_key。注册动态字段按实际字段配置携带 expectedFields。OAuth 错误通过安全错误标识映射为页面提示。

业务会话为限量、短期内存演示，重启后失效；生产自行实现可靠会话存储、限流、审计与失效策略。退出撤销当前中心 Access Token，不承诺清除其他中心会话。真实 HTTPS 集成使用模拟微信上游，未在微信开发者工具或真机联调。
