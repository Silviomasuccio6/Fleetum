#!/usr/bin/env bash
# Run only on a disposable CI runner with both final images already loaded.
set -euo pipefail
: "${SOURCE_SHA:?expected exact image revision}" "${RUNNER_TEMP:?expected runner scratch directory}"
backend="fleetum-ci-backend:$SOURCE_SHA"
frontend="fleetum-ci-frontend:$SOURCE_SHA"
network=fleetum-runtime-test
dburl=postgresql://postgres@db:5432/runtime_test
scratch=$(mktemp -d "$RUNNER_TEMP/fleetum-runtime.XXXXXX")
docker network create --internal "$network" >/dev/null
cleanup() {
  docker rm -fv runtime-edge runtime-api runtime-db >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name runtime-db --network "$network" --network-alias db \
  --tmpfs /var/lib/postgresql/data -e POSTGRES_DB=runtime_test \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
for attempt in {1..30}; do
  if docker exec runtime-db pg_isready -U postgres >/dev/null; then break; fi
  sleep 2
done
docker run --rm --network "$network" -e NODE_ENV=test -e DATABASE_URL="$dburl" \
  "$backend" node /app/node_modules/prisma/build/index.js migrate deploy --schema=/app/backend/prisma/schema.prisma
docker run -d --name runtime-api --network "$network" --network-alias backend \
  -e NODE_ENV=test -e DATABASE_URL="$dburl" -e PLATFORM_BIND_HOST=0.0.0.0 \
  -e APP_URL=https://app.fleetum.it -e CORS_ORIGIN=https://app.fleetum.it \
  -e PLATFORM_CORS_ORIGIN=https://platform.fleetum.it \
  -e BILLING_DUNNING_CRON_ENABLED=false -e PRIVACY_RETENTION_CRON_ENABLED=false "$backend" >/dev/null

docker run --rm --network none -e CADDY_EMAIL=ci@example.invalid \
  -v "$PWD/deploy/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$frontend" caddy validate --config /etc/caddy/Caddyfile
awk 'NR == 1 {print; print "  local_certs"; print "  skip_install_trust"; next} {print}' \
  deploy/caddy/Caddyfile > "$scratch/Caddyfile"
docker run -d --name runtime-edge --network "$network" -e CADDY_EMAIL=ci@example.invalid \
  -v "$scratch/Caddyfile:/etc/caddy/Caddyfile:ro" "$frontend" >/dev/null
# Resolve the real hostnames only inside this container. Trust its disposable CA.
docker exec -i runtime-edge sh -se <<'CHECKS'
ca=/data/caddy/pki/authorities/local/root.crt
request() {
  host=$1
  shift
  curl -sS --max-time 8 --noproxy '*' --cacert "$ca" --resolve "$host:443:127.0.0.1" "$@"
}
for attempt in $(seq 1 30); do
  if request api.fleetum.it --fail https://api.fleetum.it/api/ready >/dev/null 2>&1; then break; fi
  sleep 2
done
for route in api.fleetum.it/api/ready platform.fleetum.it/platform-api/ready; do
  request "${route%%/*}" --fail "https://$route" | grep -q '"ok":true'
  echo "$route ready"
done
test "$(request api.fleetum.it -o /dev/null -w '%{http_code}' https://api.fleetum.it/api/auth/me)" = 401
test "$(request fleetum.it -o /dev/null -w '%{http_code} %{redirect_url}' https://fleetum.it/login)" = '302 https://app.fleetum.it/login'
for route in fleetum.it/ app.fleetum.it/login platform.fleetum.it/; do
  host=${route%%/*}
  request "$host" --fail "https://$route" -o /tmp/runtime-page
  case "$host" in
    fleetum.it) grep -q '/_next/static/' /tmp/runtime-page ;;
    *) asset=$(grep -Eo 'src="/assets/[^"]+\.js"' /tmp/runtime-page | head -1 | cut -d'"' -f2)
       test -n "$asset"
       mime=$(request "$host" --fail "https://$host$asset" -o /tmp/runtime-asset -w '%{content_type}')
       case "$mime" in *javascript*) ;; *) exit 1 ;; esac
       test -s /tmp/runtime-asset ;;
  esac
  echo "$route HTTPS and static assets OK"
done
echo 'Legacy login redirect and unauthenticated API response OK'
CHECKS
