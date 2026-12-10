#!/usr/bin/env bash
set -euo pipefail

container=$(docker run --detach --rm --publish 127.0.0.1::8080 \
  --env ULTRAHACK_SUPABASE_URL=https://demo-test.supabase.co \
  --env ULTRAHACK_SUPABASE_PUBLISHABLE_KEY=sb_publishable_smoke_test "$1")
trap 'docker stop "$container" >/dev/null' EXIT
origin="http://$(docker port "$container" 8080/tcp)"
curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 1 "$origin/healthz" >/dev/null
test "$(curl --silent --output /dev/null --write-out '%{redirect_url}' "$origin/demo?code=test")" = "$origin/demo/?code=test"
html=$(curl --fail --silent --show-error "$origin/demo/")
asset=$(sed -n 's/.*src="\(\/demo\/assets\/[^"]*\.js\)".*/\1/p' <<< "$html")
test -n "$asset"
curl --fail --silent --show-error "$origin$asset" >/dev/null
curl --fail --silent --show-error "$origin/demo/api/auth/config" | jq -e '.url == "https://demo-test.supabase.co"' >/dev/null
test "$(curl --silent --output /dev/null --write-out '%{http_code}' "$origin/demo/api/facts")" = 404
test "$(curl --fail --silent --show-error --range 0-6 "$origin/demo/tiles/ultrahack.pmtiles")" = PMTiles
