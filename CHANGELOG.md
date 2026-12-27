# Changelog

## v0.6.0 - 2026-12-27

- 配套 [KuBuddy 服务端 v0.6.0](https://github.com/tuxbuddy/kubuddy-service/releases/tag/v0.6.0)。请将控制台静态资源和服务端一起更新，并使用独立的新数据库。
- 登录和 OIDC、集群、审计、权限、诊断、MCP、快照等接口统一使用 `*.kubuddy.cn`。浏览器不再读取旧版登录与版本提醒数据。
- 项目源码、问题反馈、版本检测和[部署文档](https://tuxbuddy.github.io/kubuddy/)已迁至 tuxbuddy。
- 管理员重置密码时需填写新密码。个人改密和管理操作都通过 JSON 请求体提交，密码不会进入地址栏。
