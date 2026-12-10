#!/usr/bin/env bash
set -Eeuo pipefail

IMAGE="${1:-ultrahack:local}"
PORT="${SMOKE_PORT:-18080}"
NETWORK="ultrahack-smoke-${BASHPID}"
DB_CONTAINER="${NETWORK}-db"
APP_CONTAINER="${NETWORK}-app"
BASE_URL="http://127.0.0.1:${PORT}"

cleanup() {
  local exit_code=$?
  if [[ $exit_code -ne 0 ]]; then
    docker logs "$APP_CONTAINER" 2>&1 || true
  fi
  docker rm --force "$APP_CONTAINER" "$DB_CONTAINER" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup EXIT

docker image inspect "$IMAGE" >/dev/null
docker network create "$NETWORK" >/dev/null
docker run --detach --name "$DB_CONTAINER" --network "$NETWORK" \
  --env POSTGRES_DB=ultrahack \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_PASSWORD=postgres \
  postgres:16-alpine >/dev/null

for _ in {1..30}; do
  if docker exec "$DB_CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d ultrahack >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

docker exec "$DB_CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d ultrahack >/dev/null
docker run --rm --network "$NETWORK" \
  --env DATABASE_URL=postgresql+psycopg://postgres:postgres@${DB_CONTAINER}:5432/ultrahack \
  "$IMAGE" alembic upgrade head >/dev/null

docker run --detach --name "$APP_CONTAINER" --network "$NETWORK" --publish "${PORT}:8080" \
  --env DATABASE_URL=postgresql+psycopg://postgres:postgres@${DB_CONTAINER}:5432/ultrahack \
  "$IMAGE" >/dev/null

for _ in {1..30}; do
  if curl --silent --show-error --fail "$BASE_URL/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

root_response="$(curl --silent --show-error --fail "$BASE_URL/")"
grep --fixed-strings --quiet 'id="root"' <<<"$root_response"
curl --silent --show-error --fail "$BASE_URL/healthz" | grep --fixed-strings --quiet '"status":"ok"'
curl --silent --show-error --fail "$BASE_URL/readyz" | grep --fixed-strings --quiet '"status":"ready"'
if [[ -n "${MAP_TILES_PATH:-}" ]]; then
  signature="$(curl --fail --silent --show-error --range 0-6 --max-filesize 7 \
    "$BASE_URL/$MAP_TILES_PATH" --write-out ':%{http_code}')"
  [[ "$signature" == 'PMTiles:206' ]]
fi

printf '%s\n' "Ultrahack smoke check passed for ${IMAGE}."
