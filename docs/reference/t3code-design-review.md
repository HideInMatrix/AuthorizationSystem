# T3 Code 架构与工程设计参考

调研日期：2026-12-07
原始仓库：https://github.com/pingdotgg/t3code
读取范围：main 分支仓库目录、README、AGENTS、package.json、内部设计及运维文档；仓库树 SHA 为 e6ed78357d29bf053df95879c6648e5897ca4700。本文是基于已阅读的官方源码仓库文档的中文设计归纳，不是逐文件源码审计，也不是 AuthorizationSystem 的正式变更规范。

## 1. 产品定位与约束

T3 Code 是开源的编程 Agent 控制平面：用户在自己的机器上运行已经安装并登录的 Codex、Claude Code 等 Agent，通过统一界面控制线程、终端、Git、审批和工作区。Web、Electron Desktop、React Native Mobile 共用服务端执行模型。远程连接改变到达服务端的路径，不改变工作实际执行的位置。项目强调开放、性能、远程能力、多端一致和最小正确模型。

## 2. 总体架构

```mermaid
flowchart TB
    Web[Web] --> Runtime[Shared client-runtime]
    Desktop[Electron renderer] --> Runtime
    Mobile[React Native] --> Runtime
    Runtime -->|Authenticated HTTP / WS RPC| Transport[Server transport]
    Contracts[packages/contracts] -. typed boundary .-> Runtime
    Contracts -. typed boundary .-> Transport
    Transport --> Services[Domain Effect services]
    Services --> Orchestrator[Orchestrator]
    Orchestrator --> Sink[EventSink]
    Sink --> DB[(SQLite: events, projections, receipts, outbox)]
    Sink --> Subscribers[Subscriptions]
    DB --> Worker[EffectWorker]
    Worker --> Host[ProviderHost / Git / terminal / workspace]
    Host --> Adapters[Provider adapters]
    Worker -->|Result commands| Orchestrator
```

这是根据官方架构说明重绘的逻辑关系图，不代表每一种服务都必须经过编排器。普通领域服务可直接完成自己的职责。

| 模块 | 责任 |
| --- | --- |
| apps/server | 持有 Agent 进程、终端、Git、检查点、持久化与工作区 |
| packages/client-runtime | 跨端连接管理、重连、订阅、缓存与领域状态 |
| packages/contracts | 类型化的跨版本传输契约与能力描述 |
| packages/provider-core / provider-* | 平台协议、实例凭证、能力与权限隔离 |
| apps/web | Web 界面 |
| apps/desktop | Electron 外壳、服务端运行器及原生集成 |
| apps/mobile | React Native 移动端 |
| infra/relay | T3 Connect 云身份、环境链接和隧道协调 |

设置遵循所有权：本机 UI 偏好属于当前客户端，环境默认配置与项目覆盖属于对应服务器。无法连接的环境不得自动替换成另一个环境。桌面主进程不在启动路径加载可能崩溃的原生模块，危险原生能力放进有期限的隔离进程或 worker。

## 3. 后端服务设计

官方采用 Effect services。领域功能放入已有领域服务，传输层只负责解析、调用一个服务方法、映射类型化错误。WebSocket、HTTP、MCP、定时任务和 CLI 复用同一业务能力。认证与观测放在共同中间件。

服务模块统一包含导入、错误及 schema、Context.Service、make、layer；依赖通过 Effect 环境注入，避免模块级隐式单例。移动服务时更新所有调用方并删除旧文件，不保留转发 shim。测试走真实服务，只替换必要外部依赖。领域方法不自行创建运行时。

## 4. 状态、事务和副作用

- Orchestrator 串行处理命令，纯粹决定事件，不执行外部 I/O。
- EventSink 在同一个数据库事务中提交事件、持久化投影、命令回执和 outbox 副作用，再通知订阅者。
- EffectWorker 在事务提交之后执行外部副作用，并以新命令反馈结果。
- 命令确认表示意图已持久化，不代表所有外部任务结束。
- 已失去原 Provider 进程的副作用在恢复时退出，不盲目重放。
- 持久化投影是当前真实状态。事件日志只保留有限重放窗口，不能假定能够从全量日志重建投影。
- Agent turn 完成与检查点、Diff、PR 后续工作结算分离；前端不根据本地时间推断完成状态。Git 检查点使用隐藏 refs，不污染用户分支；不支持对话回滚的 Provider 必须在修改文件前拒绝回滚。

## 5. Provider 适配器

ProviderAdapter 隔离平台协议、平台 ID、账号归属、能力与权限。ProviderHost 提供宿主能力，适配器不直接依赖 apps/server。客户端能力定义必须可用于浏览器和 React Native。应用内部 ID 为主标识，平台 ID 必须带实例、会话等作用域；运行态按 Provider 实例而非类型路由，隔离同类型不同账号的凭证和状态。

编排与 UI 读取声明的 capability，不按平台名称分支；不支持的能力应关闭，不伪造权限。非官方 Agent 使用严格 ACP 通用适配；特殊协议需要明确维护决策。后台健康探测不得隐式启动 Agent、MCP 或登录流程。实录协议回放用于验证适配器真实行为。

## 6. 认证、授权与远程连接

环境自己的 session 是最终权限主体，云账号和 relay 凭证不是环境登录凭据。配对、bootstrap 兑换只能缩小 scope；访问管理发放凭证必须拥有相应权限。设备标签等元数据不作为授权依据。配对密钥只在创建时返回，读模型不保存可恢复的明文。

浏览器 Cookie、Bearer、DPoP 使用同一 scoped session 模型。DPoP 校验失败不能降级成 Bearer。长效凭证不放在 WebSocket URL，客户端通过已认证 HTTP 申请短时 ticket；socket 认证不等于每个 RPC 都获准，每个操作检查自己的 scope。

远程环境有独立稳定 ID；连接地址只是提示，发送凭证前验证目标环境，HTTPS 不能降级到 HTTP。T3 Connect 使用 Clerk 管理云身份，由 relay 协调环境链接、一次性 bootstrap 与隧道；通常 HTTP/WS 流量直接连接环境隧道，不经过 relay Worker。自动化 webhook 是明确例外。云身份与环境身份边界不混用。

## 7. 客户端状态与连接

一个环境只设一个重连 owner（supervisor），使用带抖动且有上限的指数退避；网络变化先验证健康连接，不盲目重连。HTTP 凭证刷新失败与健康 WebSocket 的生命周期分开。按环境隔离连接、凭证、缓存、草稿；显式删除环境才清理这些数据，临时断开保留状态。

订阅生命周期与缓存生命周期分离，多个消费者共享一个订阅；最后一个离开后停止订阅，短期缓存用于返回页面。应用状态与 replay cursor 一起提交，取消操作不能推进未应用的 cursor。重连不自动重放写请求，幂等与重试归具体操作。服务端仅传输当前需要的数据。

## 8. 前端设计系统

官方 Web UI 文档给出以下规则：

1. components/ui 的基础组件拥有自身视觉样式。使用 variant / size，不在调用处用 className 覆盖基础组件视觉；通用新样式加入组件变体，业务特有样式留在业务组件。
2. 布局类由父容器决定；不要用原生 button/input/select 模拟已有基础控件。
3. 样式优先写在拥有该元素的组件内的 Tailwind 类；全局 CSS 只保留运行时主题变量、生成内容、动画或平台集成等必要情况。
4. 用 slots 和组合表达复杂组件，业务调用处不复制公共 markup 与样式。
5. Web 使用 React Compiler，配套 lint 禁止不必要的手工 memo 并检查编译跳过；长生命周期组件明确稳定回调边界，避免闭包持有过多历史渲染状态。
6. 移动端 router、workspace shell、feature screen、design system、native 五层分别负责导航、尺寸/列布局、业务内容、公共栏与原生实现。业务页面不直接判断平台或屏幕宽度；选择详情与推入新页面是独立导航语义。

## 9. 工程质量

T3 Code 区分临时验证与永久测试。修复必须有证明，但不要求每次修复都留下新测试。长期保留的测试应防止真实、高影响且类型/schema/lint 或现有测试不能覆盖的回归；权限、密钥、数据完整性、协议、迁移、Git 安全和性能尤其重要。优先在原测试加断言，在最低有效层测试；浏览器测试留给真正需要浏览器的行为。

事件型测试等待实际事件、Deferred 或 worker drain，而非 sleep 和任意超时。场景测试使用 Replay(dev) 提供方复现记录的协议，不消耗真实模型资源。开发 worktree 使用隔离状态，不能直接连接真实用户数据目录。

性能是工程约束：分别测 server CPU/RSS/heap、web、mobile、wire 和冷启动；CI 约束传输体积。历史记录有行数与字节边界，完整工具输出按需获取，高频输出不灌入持久化编排事件。性能比较在同一机器交替运行基线与变更。观测输出包括标准输出、NDJSON trace 和可选 OTLP，例行高频 trace 可以采样。

## 10. 对 AuthorizationSystem 的参考建议（非 T3 原文、未实施）

| 优先级 | 建议 | 落地边界 |
| --- | --- | --- |
| P0 | 按认证能力注册表驱动认证配置和 UI | 保持现有 Authentication Adapter / Identity Resolver / Access Control / OIDC 分层；平台差异留在适配器 |
| P0 | 明确每层身份与凭证所有权 | Person.id 为唯一主体；平台 ID、认证提供方实例与应用 ID 分开；不能隐式认领、切换应用或扩大权限 |
| P0 | 控制器轻量化 | Controller 负责解析、鉴权边界及响应；核心策略、查询、事务进入所属 Service；保留 NestJS，不必迁移 Effect |
| P0 | 类型和契约单一来源 | Prisma contract 和 OpenAPI 作为机器契约；前端避免手工重复 DTO；关键规则同步类型、文档与测试 |
| P1 | 前端公共组件拥有视觉规范 | 在现有 shadcn/ui + UnoCSS 中增加 variant/size/slots 与统一布局，不因参考仓库改成 Tailwind 或 React Compiler |
| P1 | 建立最小高价值测试策略 | 权限、身份唯一性、渠道隔离、OIDC 签发与回调、空库初始化、安全密钥轮换为核心；视觉截图用于设计验收 |
| P1 | 当前设计作为唯一规范 | 变更直接移除废弃代码和引用；保留 Git 历史，不保留旧迁移链；AuthorizationSystem 在现阶段采用空库初始化策略 |
| P2 | 观察性能并按需引入 outbox | 先统一请求追踪、审计与关键接口延迟；只有确需可靠异步任务时再引入 outbox，不照搬事件编排、SQLite 或跨端重连体系 |

特别区别：T3 Code 为已部署的不同版本客户端和有限事件重放窗口保留跨版本解码约束；这不是 AuthorizationSystem 必须兼容旧数据的依据。本项目用户已明确当前开发阶段不维护旧数据和逐版本迁移链。两者的业务目标不同。

## 11. 阅读依据

- [README](https://github.com/pingdotgg/t3code/blob/main/README.md)、[AGENTS](https://github.com/pingdotgg/t3code/blob/main/AGENTS.md)、[文档目录](https://github.com/pingdotgg/t3code/blob/main/docs/README.md)
- [Architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)
- [Effect services](https://github.com/pingdotgg/t3code/blob/main/docs/internals/02_effect-services.md)
- [Providers](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md)
- [Environment authentication](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md)
- [Remote architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/05_remote.md)、[T3 Connect](https://github.com/pingdotgg/t3code/blob/main/docs/internals/06_t3-connect.md)
- [Connection runtime](https://github.com/pingdotgg/t3code/blob/main/docs/internals/09_connection-runtime.md)
- [Web UI](https://github.com/pingdotgg/t3code/blob/main/docs/internals/10_web-ui.md)
- [Mobile layout](https://github.com/pingdotgg/t3code/blob/main/docs/internals/11_mobile-layout.md)、[Mobile navigation](https://github.com/pingdotgg/t3code/blob/main/docs/internals/12_mobile-navigation.md)
- [Testing](https://github.com/pingdotgg/t3code/blob/main/docs/internals/15_testing.md)、[Performance](https://github.com/pingdotgg/t3code/blob/main/docs/internals/16_performance-regressions.md)
- [Development](https://github.com/pingdotgg/t3code/blob/main/docs/operations/00_development.md)、[Observability](https://github.com/pingdotgg/t3code/blob/main/docs/operations/04_observability.md)

部分长篇文档读取了与本次主题相关的开头及关键章节，未全面阅读全部实现和移动端、云基础设施、发布流程；技术建议需在本项目内再验证，不能视为已完成重构。


## 12. Web 布局与交互实现补充

实际源码补充：[AppSidebarLayout](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/AppSidebarLayout.tsx)、[Sidebar](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/sidebar.tsx)、[panelAnimations](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/panelAnimations.ts)、[Popover](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/popover.tsx)、[Select](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/select.tsx)、[Calendar](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/calendar.tsx)。

源码表明侧栏尺寸由布局 provider 持有，支持保存和调整；路由切换抑制面板动画，布局完成后恢复。浮层通过 Base UI 生命周期属性及 transform-origin 进行低幅度缩放、透明度过渡；Calendar 基于 DayPicker 与本地化日期格式。对授权中心的具体适配与独立参数见 [管理后台设计规范](../14-admin-ui-design.md#9-t3-code-布局与动态交互)。
