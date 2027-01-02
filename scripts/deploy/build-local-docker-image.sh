#!/usr/bin/env bash
# Build the production static server without sending project files to Docker.
set -euo pipefail
cd "$(dirname "$0")/../.."
image="${1:-kubuddy-frontend-local}"
ctx="$(mktemp -d)"
trap 'rm -rf "$ctx"' EXIT
pnpm install --frozen-lockfile
pnpm run build:ele
test -s apps/web-ele/dist/index.html
test -z "$(find apps/web-ele/dist -type l -print -quit)"
cp scripts/deploy/{Dockerfile,nginx.conf} "$ctx/"
cp -R apps/web-ele/dist "$ctx/public"
docker build -t "$image" "$ctx"
./scripts/deploy/smoke.sh "$image" "$ctx/public"
