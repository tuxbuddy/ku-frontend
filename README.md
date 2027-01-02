# KuBuddy Console

KuBuddy v0.11.0 控制台通过同源 API 连接 [KuBuddy 服务端](https://github.com/tuxbuddy/kubuddy-service)。[官网](https://tuxbuddy.github.io/kubuddy/)提供全新部署说明。

[套件、集群运维、审批与迁移操作指南](docs/operations.md) 适用于当前源码与配套服务端。

## 获取控制台

默认 K 图标沿用 v0.6.4 的修复，自定义图标继续优先使用。配合服务端 v0.11.0 可在集群详情查看缓存范围。仅实时访问的连接显示健康状态，停用缓存相关操作。[历史验收与回切记录](docs/browser-check.md)

新文件名为 `kubuddy-frontend-v0.11.0.zip`。旧脚本仍可下载同内容的 `ku-frontend-v0.11.0.zip`，请配套使用各自的校验文件。

从 v0.11.0 开始，请[独立部署控制台](scripts/deploy/README.md)。使用 `ghcr.io/tuxbuddy/kubuddy-frontend:v0.11.0`，或将经校验的 [v0.11.0 ZIP](https://github.com/tuxbuddy/kubuddy-frontend/releases/tag/v0.11.0) 部署到静态服务器。入口按路径将页面和 API 分发到各自的服务。

## 开发

使用 `.node-version` 和根目录 `package.json` 中指定的 Node.js、pnpm 版本。启动前把开发代理指向自己的 KuBuddy 测试实例。

```sh
pnpm install --frozen-lockfile
pnpm run dev:ele
```

## 验证

```sh
node scripts/check-api-groups.mjs
node scripts/check-version-consistency.mjs
node scripts/gen-changelog.mjs --check
pnpm run lint
pnpm run check:cspell
pnpm run check:type
pnpm run test:unit
pnpm run build:ele
```

生产构建输出在 `apps/web-ele/dist`。API 请求组统一为 `*.kubuddy.cn/v4`。身份提供方登记的 OIDC 回调须使用服务端的 `/api/anonymous.kubuddy.cn/v4/oidc/callback`，控制台登录后落地页为 `/login/oidc-callback`。

## 发布

同步所有工作区的版本，编写 `docs/releases/vX.Y.Z.md`，执行 `pnpm run gen:changelog`。在通过检查的提交上推送匹配的 `vX.Y.Z` 标签。发布工作流会生成 ZIP 和校验文件，再从同一份校验通过的归档发布控制台镜像。
