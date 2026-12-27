# 控制台同版验收与回切

[Web #119](https://github.com/tuxbuddy/ku-frontend/issues/119) · [服务端安装、双空库与恢复](https://github.com/tuxbuddy/ku-service/issues/149) · [官网入口 #4](https://github.com/tuxbuddy/tuxbuddy.github.io/issues/4) · 2026-12-27 UTC

**使用建议**　0.6.0 和 0.6.1 只用于隔离、可信的试用环境。面向多个权限域提供访问前，应等服务端和控制台发布新的同版制品，重新执行下列检查。缓存列表和过期详情页的修复仅完成源码验证。

## 本轮制品

在 Linux arm64 容器复核发行 ZIP 的校验文件，逐一比对解压后的相对路径、文件内容 SHA-256 和文件总数。两套新服务均内置同版静态包，根页禁用缓存后字节一致。旧入口用于回切，单独保留。

| Web | ZIP SHA-256 | 服务端与交付方式 | 比对 |
| --- | --- | --- | --- |
| [v0.6.0](https://github.com/tuxbuddy/ku-frontend/releases/tag/v0.6.0) | `cedac031ee7d87e7d406bd38733462d7427979b745dae94ba148f77024b3efd8` | 0.6.0 · `ghcr.io/tuxbuddy/kubuddy-service@sha256:4d2fb6c359dfb194b61b4bee39b42008c55b1bd2496a400ac2e84027be992581` | 595/595 |
| [v0.6.1](https://github.com/tuxbuddy/ku-frontend/releases/tag/v0.6.1) | `755c417f9033f125424dc4f445e94dd47cf39bd5e5d4809d7dcf22abbfac9e11` | 0.6.1 · `ghcr.io/tuxbuddy/ku-service@sha256:c172c3abaff2924bdfccda5d3cc13f68ccb61bece746c25bf010e5aad42a336e` | 595/595 |
| [v0.5.3](https://github.com/tuxbuddy/ku-frontend/releases/tag/v0.5.3) | `5d5d6a7b025ed25f4a9d535853eb7b0f67eea62159fdaa9ea1b45065f1649a8d` | 原 0.5.5 发行二进制与旧包本地装配，原镜像未测 | 593/593 |

新入口各自使用独立空库。MySQL 8.0.46、PostgreSQL 16.16 均通过首次改密与移除初始化口令的重启。浏览器用 PostgreSQL 入口。切换版本时应整体切换服务、index.html 和散列资源，清理代理的旧入口页，使用全新浏览器上下文登录，不合并目录、不沿用旧会话。入口为站点根路径，未认证时转至 `/login`。每个来源独立登记客户端、允许来源和精确回调，0.6.x 为 `/api/anonymous.kubuddy.cn/v4/oidc/callback`，旧版为 `/api/anonymous.kuboard.cn/v4/oidc/callback`。本地模拟发现、授权跳转与用户取消通过，取消后回到本入口登录页，未验证企业单点登录。

## 浏览器记录

在隔离 Chrome 中连接一次性 Kubernetes 1.31.0。先核对真实 Deployment → ReplicaSet → Pod 的控制关系与 UID，再在页面核对同一组对象。受限用户只能在 `phase-a` 读取部署、ReplicaSet、Pod、事件、服务和端点，还具有导航所需的集群元信息、节点和命名空间读权限。另建无角色账号对照。对象均为回放样本。

| 场景 | 发行包及原始问题 | [Web #122](https://github.com/tuxbuddy/ku-frontend/pull/122) 与 [服务端 #152](https://github.com/tuxbuddy/ku-service/pull/152) 的本地构建 |
| --- | --- | --- |
| 新用户与列表 | 两版都能读目标树，但全局部署列表能看到范围外记录。0.6.1 也看到了系统部署 | 登录成功，只见授权部署。接口总数 1，第二页空，撤权后总数 0。无角色用户登录后获取集群返回 403，页面不显示原集群和对象 |
| 树与重登 | 0.6.0 注销 200，后退无旧 Pod，重登后能读取原树 | 展开 panel-api → panel-api-667d87f455 → panel-api-667d87f455-d4vmp。注销、后退时均无旧对象，重登后重新加载同一棵树 |
| 已打开的页面撤权 | 0.6.0 详情仍显示旧 Pod，刷新后才消失 | 16:52:07.993 撤回命名空间角色，16:52:36.174 资源读取 401，16:52:37.073 页面已清除并转登录，后退无旧对象 |
| 同一账号在另一窗口登录 | 中间构建仅检查对象，65 秒后仍显示原值，资源读取命中权限缓存 | 16:51:15.690 第二窗口登录，16:51:44.088 旧窗口会话重查被拒（服务端兼容响应 500），16:51:44.290 原详情清空，后退无原对象 |

复测构建为 Web `e918482` 与服务端 `f0ef47a`，没有替换官方包。详情在前台每 30 秒先重查会话、再读取对象并核对 UID，后台遮蔽，返回前台后重新核验。约 28.6 和 29.1 秒是本次观测，实际暴露时长受轮询相位和网络影响。服务端仍须独立校验每次访问。跨域跳转、浏览器全矩阵、真实令牌自然到期和生产缓存节点未测。

复跑时使用干净的工作区，按锁文件安装依赖。在仓库根执行以下命令，然后重复表中浏览器步骤。45 个资源测试文件共 440 项通过，含 9 个会话、定时器、UID 变化和迟到响应检查。生产构建通过。

```sh
pnpm exec vitest run --dom --maxWorkers=1 apps/web-ele/src/views/k8s/resource/__tests__
pnpm --filter '@kubuddy/web-ele' run build
```

## 切回旧入口

1. 暂停变更提交和审批，核对两侧计划、步骤和目标 UID。本轮未完成计划为 0。保留原实例、数据库、回调及原 Go 消费方，独立恢复旧库后确认登记 ID 一致。
2. 16:06:31.973 打开原服务和原 Web，16:06:34.452 收到原登录配置 200。16:06:50.476 重新提交原账号登录，1.149 秒后返回 200。16:07:11.667 核对首页、旧集群与三级对象通过。总计约 39.7 秒，含人工等待。
3. 原会话与新会话交叉请求均被拒。切回原 Go 消费方后独立复读三个 UID，3/3 一致。真实场景须另行对账已下发的变更，切换数据库不会撤销集群操作。上述耗时仅覆盖回环入口，未含 DNS、代理刷新及数据恢复。
