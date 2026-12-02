# 企业微信工作台免登示例应用

独立 OIDC 机密客户端，只读演示。无需 PostgreSQL/Redis，也无需保存企业微信 Secret。单实例内存会话，最多 10 分钟，重启失效。不用于正式业务。

## 线上部署

先将授权中心升级至 v0.1.3，登记测试应用，启用机密客户端并登记 https://demo.example.com/callback，保存 Client ID/Secret。关联企业微信提供方并授权测试人员访问。将工作台登录发起地址设置为 https://demo.example.com/auth/wecom/start。

使用独立 HTTPS 域名（例 demo.example.com），配置反向代理到业务示例容器 5180，保留实际 Host。不要把它与授权中心或 CRM 的根路径混在同一个站点。以下示例采用 1Panel 宿主机反向代理 + 仅回环端口映射：

```yaml
services:
  authsys-workbench-demo:
    image: ghcr.io/hideinmatrix/authorizationsystem-workbench-demo:v0.1.3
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

## 验收

1. 打开测试应用 HTTPS 首页；若当前企微成员未绑定，使用电脑浏览器选择「首次绑定 / 普通 OIDC 登录」，扫码并使用已存在统一账号确认绑定。
2. 将授权中心生成的工作台主页 URL 粘贴到企业微信自建应用的主页地址中，并按平台要求配置授权中心可信域名和服务器出口 IP。
3. 在企业微信客户端点击应用。业务示例通过自己的登录发起地址创建安全状态，中心静默认证并回跳，应用验证 ID Token 后显示「认证成功」、统一人员 ID、UserInfo；令牌留在业务服务端。
4. 停用提供方、解除关联或拒绝该人员应用准入后，重新打开工作台应不能完成新认证。示例退出仅清除自身业务会话，不退出全局 SSO。
5. 测试结束后停用示例应用及容器，撤销不必要的授权。

接口说明见 docs/09-wecom-workbench.md。真实企业微信平台尚未联调；本地 HTTPS 集成测试模拟平台返回，但其余授权码、PKCE、ID Token、UserInfo 及业务会话均通过真实服务执行。
