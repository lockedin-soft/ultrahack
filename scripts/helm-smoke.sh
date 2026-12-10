#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "$0")/.."

chart="${1:-deploy/charts/ultrahack}"
image_values=(--set-string image.repository=registry.example.invalid/ultrahack,image.tag=smoke-1)
if [[ $# -gt 0 ]]; then
  expected_image="${2:?Pass the tested image with the packaged chart}"
  image_values=()
fi

rendered="$(helm template ultrahack "$chart" --namespace ultrahack \
  "${image_values[@]}" \
  --set-string image.pullSecret=ultrahack-registry,database.secretName=ultrahack-db,supabase.secretName=ultrahack-supabase \
  --set ingress.enabled=true \
  --set-string ingress.className=smoke-ingress,ingress.host=ultrahack.example.invalid,ingress.tlsSecretName=ultrahack-tls)"
if [[ $# -gt 0 ]]; then
  # Both the deployment and its migration job must use the tested image.
  if [[ "$(grep -Fc "image: \"$expected_image\"" <<<"$rendered")" != 2 ]]; then
    printf 'Expected the deployment and migration job to use %s\n' "$expected_image" >&2
    exit 1
  fi
fi

grep --fixed-strings --quiet 'mountPath: /run/ultrahack-supabase' <<<"$rendered"
grep --fixed-strings --quiet 'secretName: "ultrahack-supabase"' <<<"$rendered"

helm template ultrahack-db deploy/charts/ultrahack-db --namespace ultrahack \
  --set-string postgres.secretName=ultrahack-db,storage.className=smoke-storage,storage.size=1Gi \
  >/dev/null

printf '%s\n' 'Ultrahack application and PostgreSQL Helm charts rendered successfully.'
