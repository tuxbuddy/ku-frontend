# KuBuddy Console

KuBuddy v0.6.4 控制台通过同源 API 连接 [KuBuddy 服务端](https://github.com/tuxbuddy/ku-service)。[官网](https://tuxbuddy.github.io/ku/)提供全新部署说明。

## 获取控制台

本次单独发布控制台静态包，修复默认 K 图标的黑色填充。自定义品牌图标继续优先使用。接口和权限要求与 v0.6.3 相同。[历史验收与回切记录](docs/browser-check.md)

官方服务端镜像内置构建时配套的控制台。独立部署时请下载 [v0.6.4 ZIP 与 SHA-256 校验文件](https://github.com/tuxbuddy/ku-frontend/releases/tag/v0.6.4)，核验后将 ZIP 内容解压到空目录，设置服务端 `STATIC_LOCATIONS` 指向该目录。保留上一版静态目录以便回切。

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

同步所有工作区的版本，编写 `docs/releases/vX.Y.Z.md`，执行 `pnpm run gen:changelog`。在通过检查的提交上推送匹配的 `vX.Y.Z` 标签。发布工作流会生成 ZIP 和校验文件，服务端镜像按标签获取并验证该归档。
