# Ultrahack Kubernetes deployment

The `ultrahack` chart serves the frontend and backend from one image at one HTTPS origin. The `ultrahack-db` chart is a **separate Helm release** with a single PostgreSQL StatefulSet and an internal-only Service. Do not assign the database chart, its claim, or the namespace to the application release or Argo CD Application.

## Local render check

From the repository root with Helm 3 installed:

```sh
bash scripts/helm-smoke.sh
```

This renders both charts with representative image, ingress, secret references and storage settings. It does not pull images, read secrets or access Kubernetes.

## CI and release versions

The `Ultrahack delivery` workflow runs `Validate` for pull requests to `main` and pushes to `main`. It builds the combined image once (including frontend typecheck and production build), then runs the disposable PostgreSQL smoke check and renders the packaged application chart and the database chart. Pull requests do not transfer or publish releases.

On `main`, the workflow transfers the tested image and packaged chart to a separate publisher job. It pushes the image to `ghcr.io/lockedin-soft/ultrahack` first and the chart to `oci://ghcr.io/lockedin-soft/charts/ultrahack` last. The chart tag is what makes a release eligible for deployment: an image left behind by a failed chart push is not eligible. The image tag and chart version are both `0.<workflow run number>.<run attempt>`. The image's `org.opencontainers.image.revision` label and the chart's `appVersion` record the full source SHA. The application and migration job default to the image tag matching the chart version.

Argo CD's Helm OCI support resolves `0.x` to the highest published matching version and auto-syncs when a new one appears. Run number sorts before attempt, so a late finish or rerun of an older run cannot displace a newer release. Each ref has one running workflow and a bounded queue. Do not rename or replace the workflow with a new run-number sequence, overwrite release tags with different artifacts, or publish other charts into this package. If retrying only a failed publish job, it reuses the validated release; after the seven-day transfer artifact expires, rerun all jobs. Keep deployed and rollback versions of both packages.

### OpenStreetMap basemap

Pushes, scheduled refreshes and manual runs on `main` use the same release path.
Delivery extracts and verifies a dated Protomaps archive for Belgium and
includes it in the tested application image. The app serves that versioned asset
from its own origin. The smoke check requires a valid PMTiles signature and
HTTP `206 Partial Content`. The monthly delivery run on the fifth uses the
first-of-month snapshot. The December 8, 2026 archive is the initial version.
Set the repository variable `ULTRAHACK_BASEMAP_BUILD_DATE` to an available UTC
date (`YYYYMMDD`) and run delivery on `main` to pin an earlier archive or
override the refresh. A failed extraction prevents publication, so it leaves
the previous release in service.

A custom build can set the public `VITE_MAP_TILES_URL` build argument to a
versioned archive on object storage or a CDN. Verify the public endpoint
returns `206` for `Range: bytes=0-6` and the body is `PMTiles`. On a separate
origin, allow the app origin, range requests and `If-Match`, and expose
`ETag`. No storage credentials belong in the frontend.
[PMTiles hosting docs](https://docs.protomaps.com/pmtiles/cloud-storage)

After rollout, check that roads and waterways appear on desktop and mobile
and the map displays the linked OpenStreetMap attribution. If the tiles are
unavailable, the map logs the fallback and keeps the incident overlays visible
over Natural Earth boundaries. Monitor the deployed tile URL with a range
probe. OpenStreetMap data is available under the ODbL.
[OpenStreetMap copyright and license](https://www.openstreetmap.org/copyright)

### GitHub and GHCR setup (one time)

1. Enable GitHub Actions and fork PR validation without sending write tokens or secrets to forks. Protect `main` against unreviewed changes and force pushes, and require `Validate` to pass.
2. Before the first `main` run, create the `ultrahack-release` Actions environment. Under **Deployment branches and tags**, allow only the `main` **branch**, not tags or pull request refs. Do not require manual approval. Set the environment variable `ULTRAHACK_GHCR_USERNAME` and environment secret `ULTRAHACK_GHCR_TOKEN` there only. Use a dedicated machine account with a classic PAT scoped to `write:packages` (no `repo` or `delete:packages` scope); authorize it for org SSO if required. The account needs permission to create the two packages on first publish and write to them thereafter. Do not give it write access to other applications' packages.
3. Use granular permissions on both Ultrahack GHCR packages. Do not inherit repository permissions or grant repository Actions tokens write access to either package; only the dedicated publisher should have routine write access. For private packages, grant a dedicated pull-only identity `read:packages` and access to the Ultrahack packages it pulls. Keep the chart reader and Kubernetes image credentials separate from the publisher. No workflow needs cluster credentials.

## Bootstrap order (operator)

1. Select the target cluster explicitly and create the dedicated `ultrahack` namespace (or consistently substitute the approved namespace). Check that a suitable `ReadWriteOnce` volume can bind there. The database chart omits `storageClassName` by default; confirm a suitable default class exists or specify `storage.className`. Set `storage.className: ""` only for a matching classless PV. Set `storage.size` to the required capacity before first install. Check the provisioner's reclaim policy before deploying.
2. Provision namespace-local secrets through the operator's secret store. The example uses one database Secret for both charts, with two keys. Set `POSTGRES_PASSWORD` to a generated password and `DATABASE_URL` to `postgresql+psycopg://ultrahack:<URL-encoded-password>@ultrahack-db:5432/ultrahack`. Both must represent the same raw password. If you change the database role, name or Helm release name, change the URL to match. The PostgreSQL image uses these settings only to initialize an empty volume, and the initial role is administrator of this dedicated instance. To rotate the password on an existing volume, change the role in PostgreSQL and synchronize both keys, restarting the application pods to pick up their new environment. Changing the Secret alone does not rotate the PostgreSQL role.
3. For a private app repository, provision a dedicated `kubernetes.io/dockerconfigjson` Secret with pull-only access to the Ultrahack image. Use only a registry config provisioned for this release. Set `image.pullSecret` to its name; both the application and migration Job use it. Omit the setting for a public image. Ensure nodes can pull the PostgreSQL image configured in the database chart.
4. Install PostgreSQL and wait for readiness before deploying the application. In this example, the service name is `ultrahack-db` and the retained claim is `data-ultrahack-db-0`.
5. Prepare a public ingress class/controller, its HTTPS endpoint and HTTPS-only routing (disable or redirect HTTP according to the controller). Point the chosen hostname's DNS at the controller and provision a valid certificate for that hostname as a TLS Secret in the same namespace. The chart references that Secret; it does not provision certificates or DNS. Supply controller-specific options through `ingress.annotations` if needed. The foundation has no authentication; publish only synthetic demo data.
6. Wait for the first successful `main` publication. Bootstrap the dedicated Argo CD project and Application as described below, **or** install the app chart with Helm. Never manage the same app resources through both.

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

Use Argo CD with Helm OCI repository support and automated sync. Register `ghcr.io/lockedin-soft/charts` as a Helm repository with **Enable OCI** (type `helm`, not `oci`; no `oci://` prefix in Argo CD). For a private chart, configure the pull-only username and token in the Argo CD repository settings or materialize a repository Secret with `type: helm`, `enableOCI: "true"`, `url: ghcr.io/lockedin-soft/charts`, `username`, and `password` from the operator's secret store. Do not put credentials in the Application.

In an operator copy of `deploy/argocd/ultrahack.yaml`, set the Argo CD control namespace and ingress host, class, and TLS Secret for the cluster. Adjust the image pull Secret and database Secret names if needed. Do not override `image.repository` or `image.tag` when using GHCR releases. Apply the manifest once after the database is ready:

```sh
kubectl apply -f ultrahack-argocd.yaml
```

The Application targets the existing `ultrahack` namespace; it does not manage the namespace, database, or operator Secrets. Argo CD polls the chart repository; allow the installation's normal reconciliation interval for a new version to appear. Sync the entire Application, not individual resources; selective sync skips hooks.

For a manual Helm install instead, put the same `valuesObject` contents in `app-values.yaml`, authenticate to GHCR if needed, and select an exact published version:

```sh
helm upgrade --install ultrahack oci://ghcr.io/lockedin-soft/charts/ultrahack --version "$RELEASE_VERSION" \
  --namespace ultrahack --values app-values.yaml --wait
```

For Google sign-in, provision a namespace-local Secret with two keys,
`project_url` and `publishable_key`, from the Google-enabled Supabase
project. On the Vault-backed cluster, apply
`deploy/argocd/ultrahack-supabase.yaml` so External Secrets Operator syncs
those fields from `secret/apps/ultrahack-supabase`. The chart mounts the
resulting `ultrahack-supabase` Secret by default. Override `supabase.secretName`
in Helm or Argo CD if the Secret uses another name.
The deployment uses the settings for both workspace sign-in and import
audit. Add the ingress root URL (with its trailing slash) and the ingress
`/audit-login` URL to the project's Supabase Auth Redirect URLs.

Argo CD `PreSync` and Helm pre-install/pre-upgrade hooks run `alembic upgrade head` from the exact application image before applying the new workload. If the Job fails, fix the cause and retry the full sync or upgrade; inspect `kubectl -n ultrahack logs job/ultrahack-migrate` before retrying. Do not bypass the hook. `/healthz` measures process health; `/readyz` checks that the database is reachable and at the revision expected by that app image.

## Rollback and retention

- Roll back the app only to a release that supports the **current database schema**. In the operator's source of truth for the Argo CD Application, change `spec.source.targetRevision` from `0.x` to the exact previous chart version (for example `0.41.1`) and apply it. Argo CD syncs that version using its matching image. Leave the exact version pinned until ready to resume automatic selection; then restore `0.x` and apply it. With Helm, run `helm rollback ultrahack <revision> --namespace ultrahack --wait`. An app rollback does not downgrade Alembic or undo a migration, including one that completed before a later rollout failure. If revisions are incompatible, fix forward or make a separate database recovery plan. Downtime is acceptable.
- Upgrading, rolling back or removing the application does not touch the database release or its storage. The database StatefulSet retains `data-ultrahack-db-0` after database release removal; keep the namespace and PVC intact. Reusing the same database release name and namespace reattaches that claim. Do not change the PostgreSQL major version against existing data without a database upgrade plan.
- **No HA or automated backups.** A retained PVC persists across restarts and release changes, not volume loss or corruption. Deleting the namespace or PVC can delete the data; what happens to the backing volume also depends on the PV reclaim policy.

## Pre-backend demo

A push to `demo/pre-backend` runs `Ultrahack demo delivery`. The workflow builds
the fixture-backed workspace for `/demo/` and checks the image before publishing
it to `ghcr.io/lockedin-soft/ultrahack-demo`. It publishes the matching
`oci://ghcr.io/lockedin-soft/charts/ultrahack-demo` chart last. Argo CD's
`ultrahack-demo` Application in homelab-gitops follows the latest `0.x` chart.

The demo runs a separate service and exposes the workspace and its sign-in
configuration at https://ultrahack.lockedin.software/demo/. It uses the existing
Supabase project with separate browser session and fixture state. Include that
exact URL, with the trailing slash, in Supabase Auth Redirect URLs. The GitOps
registry reader needs pull access to the demo image and chart packages.
