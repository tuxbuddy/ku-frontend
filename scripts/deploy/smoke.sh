#!/usr/bin/env bash
set -euo pipefail
image="${1:?expected local image}"
public="${2:?expected path to extracted frontend}"
tmp="$(mktemp -d)"
container=""
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
container=$(docker run -d --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --cap-drop=ALL --security-opt=no-new-privileges -p 127.0.0.1::8080 "$image")
port=$(docker port "$container" 8080/tcp)
[[ "$port" == 127.0.0.1:* ]]
url="http://$port"
for path in / /login /cluster/clusters/example /k8s/a/networking.k8s.io/v1/namespaces/qa/ingresses; do
  curl -fsS --retry 6 --retry-connrefused --retry-delay 1 -D "$tmp/headers" "$url$path" -o "$tmp/index"
  cmp "$tmp/index" "$public/index.html"
  grep -iq '^Cache-Control: no-store' "$tmp/headers"
  grep -iq '^X-Content-Type-Options: nosniff' "$tmp/headers"
done
for path in /_app.config.js /logo.svg /swagger-ui/index.html; do
  curl -fsS "$url$path" -o "$tmp/asset"
  cmp "$tmp/asset" "$public$path"
done
for path in /js/does-not-exist.js /jse/missing.js /svg/missing.svg /ttf/missing.ttf /woff/missing.woff \
  /api/missing /k8s-api/missing /mcp /mcp-subscriptions /k8s-ws/example /k8s-proxy/example \
  /k8s-download/example /k8s-upload/example /v3/api-docs /healthz /readyz /version /status /metrics; do
  test "$(curl -sS -o /dev/null -w '%{http_code}' "$url$path")" = 404
done
echo 'Static console, deep links, assets, cache and API separation verified.'
