# Changelog

## v0.11.0 - 2027-01-02

### 独立部署

- 新增 `ghcr.io/tuxbuddy/kubuddy-frontend:v0.11.0` 双架构镜像，继续发布 ZIP 和 SHA-256 校验文件。服务端镜像已移除控制台。首次升级请先[部署独立前端并配置同源入口](https://github.com/tuxbuddy/kubuddy-frontend/blob/v0.11.0/scripts/deploy/README.md)。

### 套件市场与扩展

- 在集群详情浏览、搜索、离线导入和自建套件。按集群版本提示已知适用范围，支持安装预览、就绪检查、初始化、启停和按归属卸载。
- 集群、命名空间、节点、工作负载、Pod 和容器详情支持扩展操作。新增隔离服务视图、代理续签和过期重授权。
- 提供 metrics-server 和 metrics-scraper 安装向导，兼容原有采集器和监控入口。

### 资源运维与治理

- 补齐 37 类创建表单，提供结构化编辑、调度配置、关联复制、HPA 诊断、容器文件管理、修订比较与恢复、Helm 上传安装与版本对比。
- 新增集群证书报告、连接测试、同步任务重试、节点池、角色复制、诊断快照和密码策略提示。
- Agent 审批支持规则试算、影子模式、变更集、影响分析、接入自检与治理统计。配置备份页新增 v3 迁移向导。

请配套使用 [KuBuddy 服务端 v0.11.0](https://github.com/tuxbuddy/kubuddy-service/releases/tag/v0.11.0)。旧扩展如依赖控制台 DOM、任意网络访问或 WebSocket，请先在测试环境验证。详见[操作指南](https://github.com/tuxbuddy/kubuddy-frontend/blob/v0.11.0/docs/operations.md)。

## v0.10.1 - 2027-01-02

### 配套服务端修复

- 同步服务端 v0.10.1：观察凭据的实时 Deployment 读取改为按名限定的 list 查询（仍不读同步缓存），修复集群导入身份只有 list 权限时 GetLiveDeployment 返回 50001 的问题。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.10.1.zip 和同名校验文件。

## v0.10.0 - 2027-01-02

### 配套服务端更新

- 同步服务端 v0.10.0：观察凭据支持按名白名单实时读取 ConfigMap 与目标 Deployment（直接读取 apiserver，不读同步缓存），用于发布预览等一致性核验；未声明 configmaps 的旧观察策略行为不变。
- 服务端补充 MIT LICENSE 与 README 许可证节。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.10.0.zip 和同名校验文件。

## v0.9.0 - 2027-01-01

### 配套服务端更新

- 同步服务端 v0.9.0：`kubuddy.cluster_sync_scopes` 改为原生 YAML 映射（配置文件 / Nacos），不再使用 `KUBUDDY_CLUSTER_SYNC_SCOPES` 环境变量或 JSON 字符串。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.9.0.zip 和同名校验文件。

## v0.8.0 - 2027-01-01

### 配套服务端更新

- 同步服务端 v0.8.0：HTTP 统一为 8080、RPC 统一为 9090，新增统一运维接口 `/healthz`、`/readyz`、`/version`、`/status`，探针与指标迁移到 HTTP 8080，并移除旧探针与 `/ping` 路由。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.8.0.zip 和同名校验文件。

## v0.7.0 - 2027-01-01

### 配套服务端更新

- 同步服务端 v0.7.0：Nacos 配置中心支持全量非敏感配置（与 config.yaml 同构分节，兼容旧扁平键），运行期可热更日志级别、访问日志、机器凭据开关、数据库连接池上限与 Helm 状态目录。
- 服务端与 SDK 的 OeKit 依赖升级到最新版本。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.7.0.zip 和同名校验文件。

## v0.6.9 - 2026-12-31

### 配套服务端更新

- 同步服务端 v0.6.9：修复多副本权限缓存跨实例失效（#168）与配置快照含 systemConfigs 时导入/差异预检 400（#169）。

控制台代码、依赖与接口不变；独立部署可下载 kubuddy-frontend-v0.6.9.zip 和同名校验文件。

## v0.6.8 - 2026-12-31

### 修复

- 集群导入：kubeconfig 使用 Bearer Token 认证时透传 users[].user.token，不再以空凭据提交导致 500 I/O error（#136）。
- 系统设置：保存请求携带 metadata.name，修复后端必填校验返回 400 Failed to read request（#137）。

配套服务端 v0.6.8；控制台接口、依赖与页面结构不变，独立部署可下载 kubuddy-frontend-v0.6.8.zip 和同名校验文件。

## v0.6.7 - 2026-12-30

### 配套服务端滚动升级

本版供 KuBuddy 服务端 v0.6.7 镜像打包使用，延续 v0.6.6 的页面、接口和依赖。独立部署可下载 `kubuddy-frontend-v0.6.7.zip` 和同名校验文件。

## v0.6.6 - 2026-12-29

- 控制台、帮助链接和版本提醒统一指向 [KuBuddy](https://tuxbuddy.github.io/kubuddy/) 与 `kubuddy-frontend`、`kubuddy-service`。保留原有偏好键、登录回调和 API 地址。
- 与 [服务端 v0.6.6](https://github.com/tuxbuddy/kubuddy-service/releases/tag/v0.6.6) 配套使用。镜像内置控制台，独立部署时校验 `kubuddy-frontend-v0.6.6.zip.sha256` 再切换静态目录。
- 保留同内容的 `ku-frontend-v0.6.6.zip` 和对应校验文件。回切时恢复原静态目录和同版本服务端。

## v0.6.5 - 2026-12-29

- 集群列表、详情和诊断页显示仅实时访问的连接。选定缓存范围的连接可在列表展开卡片及详情查看资源种类。连接健康状态单独展示。
- 首页对仅实时访问的连接显示说明，不发起资源统计请求。诊断页保留连通性检测，重试按钮仅用于有缓存的连接。
- 与 [KuBuddy 服务端 v0.6.5](https://github.com/tuxbuddy/ku-service/releases/tag/v0.6.5) 配合使用时，控制台读取新的同步范围字段。未配置范围的连接保留原有行为。
- 独立部署时，先用 `ku-frontend-v0.6.5.zip.sha256` 校验 ZIP，再解压到空目录，整体切换入口页和静态资源。保留旧目录以便回切。

## v0.6.4 - 2026-12-29

- 修复默认 K 图标中间的黑色三角，同步登录页、侧栏、浏览器标签页、移动端与安装图标。已配置的自定义品牌图标继续优先使用。
- 本次单独发布控制台静态包，沿用 v0.6.3 的接口和权限要求。现有服务端镜像内置的静态文件保持原样。
- 独立部署时，先用 `ku-frontend-v0.6.4.zip.sha256` 校验 ZIP，再解压到空目录，整体切换入口页和静态资源。保留旧目录以便回切。

## v0.6.3 - 2026-12-29

- 此版本配套 [KuBuddy 服务端 v0.6.3](https://github.com/tuxbuddy/ku-service/releases/tag/v0.6.3) 的 ReplicaSet 缓存。控制台业务逻辑和权限要求保持不变。查看资源前，请确认集群同步任务成功，当前用户拥有对应命名空间的列表权限。
- 官方镜像已配套打包控制台。分开部署时请核验 `ku-frontend-v0.6.3.zip.sha256`，解压到空目录，一起更新入口页和静态资源。

## v0.6.2 - 2026-12-28

- 资源详情页会在会话失效、授权变化或目标对象被替换时停止展示旧数据。切换页面后，迟到的响应不会覆盖当前对象。详见[控制台修复 #122](https://github.com/tuxbuddy/ku-frontend/pull/122)。
- 使用[同版服务端](https://github.com/tuxbuddy/ku-service/releases/tag/v0.6.2)按当前授权过滤缓存列表与总数。单独升级控制台无法修复服务端的权限判断。
- 镜像已内置同版控制台。分开部署时请核验 `ku-frontend-v0.6.2.zip.sha256`，解压到空目录，整体替换入口页与静态资源。清理代理缓存，重新登录并复核受限账号。

## v0.6.1 - 2026-12-27

- 源码、问题反馈和版本提醒均使用 [ku-frontend](https://github.com/tuxbuddy/ku-frontend) 与 [ku-service](https://github.com/tuxbuddy/ku-service)。帮助和版本记录指向 [KuBuddy 官网](https://tuxbuddy.github.io/ku/)。
- 配套 [服务端 v0.6.1](https://github.com/tuxbuddy/ku-service/commit/bff2fa10f3f9571ea06f5075d4b9657e3b13113e)。服务端镜像已内置控制台。历史版本仅限隔离试用。
- 控制台继续使用 `*.kubuddy.cn` 接口。管理员重置密码时须输入新密码，个人改密和管理员重置均通过 JSON 请求体提交。
