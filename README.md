# KuBuddy Console

KuBuddy v0.6.2 控制台通过同源 API 连接 [KuBuddy 服务端](https://github.com/tuxbuddy/ku-service)。[官网](https://tuxbuddy.github.io/ku/)提供全新部署说明。

## 获取控制台

> 0.6.2 在会话失效或资源身份变化时清除旧详情。请与同版服务端一起部署，清理代理缓存并重新登录。切换前复核受限用户的列表、详情和撤权结果。[历史验收与回切记录](docs/browser-check.md)

官方服务端镜像内含相同版本的控制台。二进制部署请下载 [v0.6.2 ZIP 与 SHA-256 校验文件](https://github.com/tuxbuddy/ku-frontend/releases/tag/v0.6.2)，核验后将 ZIP 内容解压到空目录，设置服务端 `STATIC_LOCATIONS` 指向该目录。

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
