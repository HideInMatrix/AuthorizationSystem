# AuthorizationSystem

**面向企业、集团和组织的私有化统一认证与授权中心。**

[![Version](https://img.shields.io/badge/version-v0.2.17-blue)](https://github.com/HideInMatrix/AuthorizationSystem/tree/v0.2.17)
[![Docker](https://img.shields.io/badge/Docker-GHCR-2496ED)](https://github.com/HideInMatrix/AuthorizationSystem/pkgs/container/authorizationsystem)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

## 软件介绍

AuthorizationSystem 为 CRM、OA、教务等业务系统提供统一的人员管理、身份认证、单点登录和应用授权。人员即账号，每个人拥有唯一的统一身份，各业务系统通过自身后台接入标准 OAuth 2.0 / OpenID Connect，前端仅持有业务会话。

## 解决的问题

- **账号重复**：多个业务系统共享统一人员身份，无需分别维护账号和密码。
- **登录分散**：集中管理第三方登录，实现跨应用单点登录。
- **人员资料不一致**：统一维护人员、组织、身份及人员关系。
- **授权不统一**：集中控制应用准入、API 权限及人员字段读写权限。
- **重复开发**：提供标准认证协议及服务端 SDK，降低业务应用接入成本。

## 当前支持

| 认证方式 | 支持能力 |
| --- | --- |
| 账号密码 | 邮箱或手机号 + 密码 |
| 单点登录（SSO） | 跨应用统一登录 |
| 企业微信 | PC 扫码、工作台免登 |
| 微信 | 网页扫码、原生小程序登录 |
| OAuth 2.0 / OIDC | Authorization Code + PKCE、Client Credentials 服务端授权 |

第三方认证已实现协议接入，正式平台仍需实际环境联调。

## 后续认证计划

拟扩展以下认证提供方及协议，具体实施顺序按实际接入需求确定：

- [ ] 飞书登录
- [ ] 钉钉登录
- [ ] LDAP / Active Directory 认证
- [ ] SAML 2.0 企业单点登录

[部署说明](deploy/README.md) · [本地开发](docs/07-local-delivery.md) · [接口文档](docs/06-api-design.md) · [子应用身份选择](docs/17-identity-context.md) · [TypeScript SDK](sdk/typescript/README.md) · [Java SDK](sdk/java/README.md)
