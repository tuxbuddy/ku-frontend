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
# Docker can accept TCP connections before nginx starts listening. In that
# interval clients see either ECONNREFUSED or a reset. Retry transport errors
# only during startup, and still require the very first HTTP response to be 200.
status=""
for attempt in {1..20}; do
  if status=$(curl --connect-timeout 2 --max-time 4 -sS -o /dev/null -w '%{http_code}' "$url/index.html" 2>"$tmp/curl-error"); then
    break
  fi
  if [[ "$(docker inspect -f '{{.State.Running}}' "$container")" != true || "$attempt" == 20 ]]; then
    cat "$tmp/curl-error" >&2
    docker logs --tail 15 "$container" >&2
    exit 1
  fi
  sleep 1
done
[[ "$status" == 200 ]] || { echo "Unexpected index status: $status" >&2; exit 1; }
for path in / /login /cluster/clusters/example /k8s/a/networking.k8s.io/v1/namespaces/qa/ingresses; do
  curl -fsS --max-time 10 -D "$tmp/headers" "$url$path" -o "$tmp/index"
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
