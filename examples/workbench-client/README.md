# 统一认证多渠道示例应用

独立 OIDC 机密客户端，只读演示。无需 PostgreSQL/Redis，也无需保存企业微信 Secret。单实例内存会话，最多 10 分钟，重启失效。不用于正式业务。

## 线上部署

先将授权中心升级至 v0.2.3 或更高版本，登记测试应用，启用机密客户端并登记 https://demo.example.com/callback，保存 Client ID/Secret。关联企业微信提供方，在认证接入启用企业微信工作台免登和 PC 扫码，按需启用密码与 SSO；明确选择注册与自动授权渠道，选择自动授权，或在指定授权模式下授权测试人员访问。企业微信应用主页直接填写 https://demo.example.com/auth/wecom/start，无需在认证中心登记发起地址。

使用独立 HTTPS 域名（例 demo.example.com），配置反向代理到业务示例容器 5180，保留实际 Host。根路径部署适用于独立域名；同域名测试可使用下文的独立路径前缀。以下示例采用 1Panel 宿主机反向代理 + 仅回环端口映射：

```yaml
services:
  authsys-workbench-demo:
    image: ghcr.io/hideinmatrix/authorizationsystem-workbench-demo:v0.2.4
    container_name: authsys-workbench-demo
    restart: unless-stopped
    env_file:
      - .env
    ports:
      - "127.0.0.1:5180:5180"
    networks:
      - 1panel-network
networks:
  1panel-network:
    external: true
```

.env （替换为真实值，保留权限 0600，不提交、不分享）：

```dotenv
OIDC_ISSUER=https://auth.example.com/oidc
APP_ORIGIN=https://demo.example.com
CLIENT_ID=实际应用ID
CLIENT_SECRET=实际应用ClientSecret
```

确保业务示例容器能够访问授权中心 HTTPS discovery/JWKS/token/UserInfo；启动时读取 discovery，DNS、证书必须有效。若新 GHCR 包为私有，需要在部署端登录 registry 或由仓库所有者设置包可见性。可自行从仓库根目录构建：docker build -f examples/workbench-client/Dockerfile -t authsys-workbench-demo:local .。

## 同域名子路径部署（v0.1.4 新增 APP_BASE_PATH）

仅限受信任的只读测试应用。同源路径不是浏览器安全隔离边界，正式第三方业务仍应使用独立 HTTPS Origin。保持授权中心 issuer 和管理后台配置不变。

以现有授权中心域名 `https://crm.shenquanedu.com` 为例：

- 应用 URL：`https://crm.shenquanedu.com/workbench-demo/`
- 精确 OIDC 回调：`https://crm.shenquanedu.com/workbench-demo/callback`
- 企业微信应用主页（推荐，业务主动发起）：`https://crm.shenquanedu.com/workbench-demo/auth/wecom/start`。

测试应用环境文件：

```dotenv
OIDC_ISSUER=https://crm.shenquanedu.com/oidc
APP_ORIGIN=https://crm.shenquanedu.com
APP_BASE_PATH=/workbench-demo
CLIENT_ID=实际应用ID
CLIENT_SECRET=实际应用ClientSecret
```

`APP_ORIGIN` 不含路径，`APP_BASE_PATH` 以 `/` 开头、不以 `/` 结尾。不设置前缀时继续使用独立域名根路径模式。

在现有 HTTPS 站点的 server 块加入以下路径代理（不另建同域名站点；OpenResty 与测试容器均在 1panel-network 时无需端口映射）：

```nginx
location = /workbench-demo {
    return 308 /workbench-demo/;
}
location ^~ /workbench-demo/ {
    proxy_pass http://authsys-workbench-demo:5180;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

`proxy_pass` 不带尾部斜杠，必须保留原始路径与查询参数。不要覆盖现有 `/`、`/api/`、`/oidc/`、`/callback` 等路由。新增 location 后先检查配置，再重载 OpenResty。

## 验收

1. 首次打开企业微信工作台应用，中心验证企微身份后，未绑定成员直接在中心页面确认已有统一账号；开放注册时也可新建并激活账号，自动绑定当前企业微信身份。准入通过后自动返回业务应用；需授权时在中心提示等待授权。电脑端也可选择「企业微信首次绑定」，先扫码授权再绑定。
2. 将业务应用的 /auth/wecom/start 完整 HTTPS 地址填写到企业微信自建应用的主页地址中，并按平台要求配置授权中心可信域名和服务器出口 IP。
3. 在企业微信客户端点击应用。业务示例通过自己的登录发起地址创建安全状态，中心静默认证并回跳，应用验证 ID Token 后显示「认证成功」、统一人员 ID、UserInfo；令牌留在业务服务端。
4. 停用提供方、解除关联或拒绝该人员应用准入后，重新打开工作台应不能完成新认证。示例退出仅清除自身业务会话，不退出全局 SSO。
5. 测试结束后停用示例应用及容器，撤销不必要的授权。

接口说明见 docs/09-wecom-workbench.md。v0.1.5 之前已完成真实平台基础登录验证；v0.1.6 新增绑定流程仍需真机验收。本地 HTTPS 集成测试模拟平台返回，但其余授权码、PKCE、ID Token、UserInfo 及业务会话均通过真实服务执行。

开放注册时，配置 email 字段写权限，注册页填写邮箱即可生成唯一登录名，不需要额外填写用户名。

### v0.2.0 空库初始化

授权中心重建后必须重新登记应用并替换 CLIENT_ID、CLIENT_SECRET ；Demo 协议和路径不变。

### v0.2.1 PC 登录与首次设置密码

普通 PC 登录入口 /auth/pc 使用标准 OIDC，不强制企业微信。首页同时保留工作台免登与首次绑定，新增 /auth/password/setup（重新验证已绑定身份后设置初始密码，不能覆盖已有密码）。同一人员通过不同渠道获得相同 sub。参见 [渠道配置](../../docs/13-multi-channel-login.md)。升级 v0.2.0 不用重新初始化或修改原 Client ID、Secret 和回调。

### v0.2.2 业务主动免登

直接访问 /auth/wecom/start 不带任何查询参数；业务端以自身固定 issuer、clientId 及 callback 发起 OIDC 工作台认证。入口不接受任何查询参数，使用固定业务端配置。首页免登入口也改为业务端自己的路由。原回调、Client ID、Client Secret 保持不变。

### v0.2.3 注册与绑定页面

首次第三方身份验证后的注册及绑定选择由统一认证中心渲染，业务 Demo 不需要改变接入协议；v0.2.3 同时移除旧托管入口参数处理，部署时使用新版 Demo。

### v0.2.4 初始密码

中心可配置新第三方账号初始密码；初始密码不可单独登录，可通过现有 /auth/password/setup 入口在重新验证绑定身份后设置个人密码，或者由已认证用户调用个人密码修改接口。原有 Demo 的 OIDC 请求参数和回调无需改变。
