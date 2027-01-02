# 独立部署控制台

从 v0.11.0 开始，控制台与 API 各有镜像、Deployment、Service 和回滚记录。发布工作流从同一提交生成控制台 ZIP，验证 SHA-256 后构建 `ghcr.io/tuxbuddy/kubuddy-frontend` 的 amd64 和 arm64 镜像。静态服务监听 8080，使用非 root 身份、只读根文件系统和可写的临时目录。不要把数据库、集群凭据或后端配置传给前端。

## 镜像访问

拉取私有包需先使用有包读取权限的身份登录 `ghcr.io`，或使用已同步并核对摘要的内部镜像仓库。不具备镜像仓库权限时，可在对应版本的前端源代码目录中，用已下载的同版公开 ZIP 和校验文件构建独立镜像。

```sh
sha256sum --check kubuddy-frontend-v0.11.0.zip.sha256
ctx=$(mktemp -d)
cp scripts/deploy/Dockerfile scripts/deploy/nginx.conf "$ctx/"
unzip -q kubuddy-frontend-v0.11.0.zip -d "$ctx/public"
docker build -t kubuddy-frontend-local:v0.11.0 "$ctx"
./scripts/deploy/smoke.sh kubuddy-frontend-local:v0.11.0 "$ctx/public"
```

## Kubernetes

以下示例假定同一命名空间内已有 `kubuddy:8080` 后端服务、可用的入口控制器和 TLS 证书。镜像仓库需要认证时追加 `--pull-secret`。

```sh
image=ghcr.io/tuxbuddy/kubuddy-frontend:v0.11.0
digest=$(crane digest "$image")
python3 scripts/deploy/render.py --image "$image@$digest" --namespace kubuddy \
  --host console.example.com --ingress-class nginx --tls-secret console-tls > console.json
kubectl apply --dry-run=server -f console.json
kubectl apply -f console.json
kubectl -n kubuddy rollout status deployment/kubuddy-frontend
```

已有 Ingress 时，省略 `--host`、`--ingress-class`、`--tls-secret`，仅部署 Deployment 和 Service。把示例 Ingress 中的路径合并到原域名规则，保留原证书、入口策略和其他服务的路径。请勿为同一域名重复创建根路由。后端服务名可用 `--api-service` 指定。所有路径均使用 Prefix，按完整路径段匹配，保留请求路径、查询串和 Host。

| 路径 | 目标 |
| --- | --- |
| `/api`、`/k8s-api`、`/k8s-proxy`、`/k8s-ws`、`/k8s-upload`、`/k8s-download` | 服务端 HTTP 端口 8080 |
| `/mcp`、`/mcp-subscriptions`、`/v3/api-docs` | 服务端 HTTP 端口 8080 |
| `/healthz`、`/readyz`、`/version`、`/status`、`/metrics` | 服务端 HTTP 端口 8080，沿用运维访问限制 |
| `/` 及其余前端路由（含 `/auth`、`/k8s` 和 `/swagger-ui`） | `kubuddy-frontend:8080` |

入口需保留 WebSocket 升级、长连接、流式响应、文件上传和服务视图的安全响应头。RPC、数据库、消息通道及其端口保留在内网。不要把 API 错误页重写为 `index.html`。

## 首次切换及回滚

1. 保留原版本、镜像摘要和路由。先部署独立控制台，核对 `/index.html`、`/login`、`/_app.config.js`，静态服务直连 `/api/missing` 应返回 404。
2. 切换同源入口，确认登录页和深层链接可刷新，`/version`、`/readyz` 返回服务端 JSON。再滚动升级后端。配套升级后验证登录、退出、套件和代理访问。
3. 控制台可通过 Deployment 历史或前一镜像摘要单独回滚。首次拆分若需回到旧版，先恢复旧版带控制台的后端，确认可提供页面后再恢复旧入口。后续发布先核对接口兼容性。

## 本地运行与自检

[快速开始](https://tuxbuddy.github.io/kubuddy/guide/quickstart.html) 中的 Docker 示例使用 [local-gateway.conf](local-gateway.conf) 在同一 Docker 网络内解析 `kubuddy` 和 `kubuddy-frontend`，只在本机开放入口。Kubernetes 直接使用入口控制器分流。

```sh
python3 scripts/deploy/test_render.py
./scripts/deploy/build-local-docker-image.sh
```

自有静态服务器也可以直接部署经校验的 ZIP。页面入口和运行时配置要禁用缓存，缺失的脚本、字体和样式文件应返回 404。
