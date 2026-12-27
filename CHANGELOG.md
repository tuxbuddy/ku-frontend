# Changelog

## v0.6.1 - 2026-12-27

- 源码、问题反馈和版本提醒均使用 [ku-frontend](https://github.com/tuxbuddy/ku-frontend) 与 [ku-service](https://github.com/tuxbuddy/ku-service)。帮助和版本记录指向 [KuBuddy 官网](https://tuxbuddy.github.io/ku/)。
- 配套 [服务端 v0.6.1](https://github.com/tuxbuddy/ku-service/releases/tag/v0.6.1)。服务端镜像已内置控制台。单独部署时，请校验 `ku-frontend-v0.6.1.zip.sha256` 后解压同版本 ZIP。
- 控制台继续使用 `*.kubuddy.cn` 接口。管理员重置密码时须输入新密码，个人改密和管理员重置均通过 JSON 请求体提交。
