#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "$0")/.."

helm template ultrahack deploy/charts/ultrahack --namespace ultrahack \
  --set-string image.repository=registry.example.invalid/ultrahack,image.tag=smoke-1 \
  --set-string image.pullSecret=ultrahack-registry,database.secretName=ultrahack-db \
  --set ingress.enabled=true \
  --set-string ingress.className=smoke-ingress,ingress.host=ultrahack.example.invalid,ingress.tlsSecretName=ultrahack-tls \
  >/dev/null
helm template ultrahack-db deploy/charts/ultrahack-db --namespace ultrahack \
  --set-string postgres.secretName=ultrahack-db,storage.className=smoke-storage,storage.size=1Gi \
  >/dev/null

printf '%s\n' 'Ultrahack application and PostgreSQL Helm charts rendered successfully.'
