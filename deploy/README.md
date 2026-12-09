# Ultrahack Kubernetes deployment

The `ultrahack` chart serves the frontend and backend from one image at one HTTPS origin. The `ultrahack-db` chart is a **separate Helm release** with a single PostgreSQL StatefulSet and an internal-only Service. Do not assign the database chart, its claim, or the namespace to the application release or Argo CD Application.

## Local render check

From the repository root with Helm 3 installed:

```sh
bash scripts/helm-smoke.sh
```

This renders both charts with representative image, ingress, secret references and storage settings. It does not pull images, read secrets or access Kubernetes.

## Bootstrap order (operator)

1. Select the target cluster explicitly and create the dedicated `ultrahack` namespace (or consistently substitute the approved namespace). Check that a suitable `ReadWriteOnce` volume can bind there. The database chart omits `storageClassName` by default; confirm a suitable default class exists or specify `storage.className`. Set `storage.className: ""` only for a matching classless PV. Set `storage.size` to the required capacity before first install. Check the provisioner's reclaim policy before deploying.
2. Provision namespace-local secrets through the operator's secret store. The example uses one database Secret for both charts, with two keys. Set `POSTGRES_PASSWORD` to a generated password and `DATABASE_URL` to `postgresql+psycopg://ultrahack:<URL-encoded-password>@ultrahack-db:5432/ultrahack`. Both must represent the same raw password. If you change the database role, name or Helm release name, change the URL to match. The PostgreSQL image uses these settings only to initialize an empty volume, and the initial role is administrator of this dedicated instance. To rotate the password on an existing volume, change the role in PostgreSQL and synchronize both keys, restarting the application pods to pick up their new environment. Changing the Secret alone does not rotate the PostgreSQL role.
3. For a private app repository, provision a dedicated `kubernetes.io/dockerconfigjson` Secret with pull-only access to the Ultrahack image. Use only a registry config provisioned for this release. Set `image.pullSecret` to its name; both the application and migration Job use it. Omit the setting for a public image. Ensure nodes can pull the PostgreSQL image configured in the database chart.
4. Install PostgreSQL and wait for readiness before deploying the application. In this example, the service name is `ultrahack-db` and the retained claim is `data-ultrahack-db-0`.
5. Prepare a public ingress class/controller, its HTTPS endpoint and HTTPS-only routing (disable or redirect HTTP according to the controller). Point the chosen hostname's DNS at the controller and provision a valid certificate for that hostname as a TLS Secret in the same namespace. The chart references that Secret; it does not provision certificates or DNS. Supply controller-specific options through `ingress.annotations` if needed. The foundation has no authentication; publish only synthetic demo data.
6. Configure a standalone Argo CD Application for the app chart (preferred), **or** install the app chart with Helm. Never manage the same app resources through both. The first rollout needs an already-published, uniquely tagged app image from the Ultrahack registry repository. `image.repository` and `image.tag` are separate values so release delivery can update the tag automatically without operator approval or digest edits. Automatic release selection is not part of this package.

### Namespace-local secret and database setup

If not materialized by the secret store, create these Secrets from protected files (database values must have no trailing newlines). Never commit the files or pass their contents as command-line literals. Replace `db-values.yaml` with your non-secret storage settings; it must set `postgres.secretName: ultrahack-db` for this example.

```sh
kubectl create namespace ultrahack
kubectl -n ultrahack create secret generic ultrahack-db \
  --from-file=POSTGRES_PASSWORD="$PG_PASSWORD_FILE" \
  --from-file=DATABASE_URL="$DATABASE_URL_FILE"

# For a private image repository:
kubectl -n ultrahack create secret generic ultrahack-registry \
  --type=kubernetes.io/dockerconfigjson \
  --from-file=.dockerconfigjson="$REGISTRY_CONFIG_FILE"

# If the certificate is not already provisioned by the certificate operator:
kubectl -n ultrahack create secret tls ultrahack-tls \
  --cert="$TLS_CERT_FILE" --key="$TLS_KEY_FILE"

helm upgrade --install ultrahack-db deploy/charts/ultrahack-db \
  --namespace ultrahack --values db-values.yaml --wait
```

### Application release

Example Argo CD Application. Replace the illustrative project, image and ingress settings. Use an Argo CD project that permits this source and destination; set the metadata namespace to the Argo CD control namespace. The example uses the Argo CD cluster and an existing destination namespace. It tracks **only** the application chart and does not create or own the namespace. Sync the entire Application, not selected resources; selective sync skips hooks.

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: ultrahack
  namespace: argocd
spec:
  project: ultrahack
  source:
    repoURL: https://github.com/lockedin-soft/ultrahack.git
    targetRevision: main
    path: deploy/charts/ultrahack
    helm:
      valuesObject:
        image:
          repository: registry.example.invalid/ultrahack
          tag: release-123
          pullSecret: ultrahack-registry
        database:
          secretName: ultrahack-db
        ingress:
          enabled: true
          className: public-ingress
          host: ultrahack.example.invalid
          tlsSecretName: ultrahack-tls
  destination:
    server: https://kubernetes.default.svc
    namespace: ultrahack
```

With Helm instead, use the same `valuesObject` contents in `app-values.yaml`:

```sh
helm upgrade --install ultrahack deploy/charts/ultrahack \
  --namespace ultrahack --values app-values.yaml --wait
```

Argo CD `PreSync` and Helm pre-install/pre-upgrade hooks run `alembic upgrade head` from the exact application image before applying the new workload. If the Job fails, fix the cause and retry the full sync or upgrade; inspect `kubectl -n ultrahack logs job/ultrahack-migrate` before retrying. Do not bypass the hook. `/healthz` measures process health; `/readyz` checks that the database is reachable and at the revision expected by that app image.

## Rollback and retention

- Roll back the app only to a release that supports the **current database schema**. With Argo CD, restore the compatible app revision and values in the source of truth and run a full sync. With Helm, run `helm rollback ultrahack <revision> --namespace ultrahack --wait`. An app rollback does not downgrade Alembic or undo a migration, including one that completed before a later rollout failure. If revisions are incompatible, fix forward or make a separate database recovery plan. Downtime is acceptable.
- Upgrading, rolling back or removing the application does not touch the database release or its storage. The database StatefulSet retains `data-ultrahack-db-0` after database release removal; keep the namespace and PVC intact. Reusing the same database release name and namespace reattaches that claim. Do not change the PostgreSQL major version against existing data without a database upgrade plan.
- **No HA or automated backups.** A retained PVC persists across restarts and release changes, not volume loss or corruption. Deleting the namespace or PVC can delete the data; what happens to the backing volume also depends on the PV reclaim policy.
