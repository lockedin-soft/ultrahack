# Ultrahack

Crisis response intelligence workspace.

## Development

Requires Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`.

## Checks and production build

```sh
npm run typecheck
npm run build
npm run preview
```

The local production preview runs at `http://127.0.0.1:4173`.
Build output is written to `web/dist`. The build records the source revision
in `web/dist/build-info.json` and verifies that the referenced static assets
exist.

## CI and delivery

Pull requests and pushes to `main` run `npm ci`, `npm run typecheck`, and
`npm run build` with Node.js 22.12.0. The workflow uses read-only repository
permissions, disables checkout credentials, pins its Actions to commit SHAs,
and cancels obsolete pull-request runs.

Successful `main` builds upload a revisioned GitHub Actions artifact named
`ultrahack-web-<commit-sha>`, retained for 14 days. Download the artifact
from the workflow run, extract `web/dist`, and serve it with any static file
server. No production host, container registry, deployment credential, or
secret is configured.

The transferable guarantees from the reference project are deterministic
dependency installation, PR/main validation, least-privilege workflow
permissions, source-revision traceability, asset verification, and bounded
artifact retention. Helm/K3s/ArgoCD, OCI image publishing, database smoke
tests, and sponsor-specific integrations are intentionally omitted because
this repository is a static Vite web app.

Repository maintainers should protect `main`, require the `Validate web app`
status check before merging, require reviews as appropriate, and keep Actions
workflow permissions read-only. Branch protection and release policy are
repository settings; workflow code cannot enforce them.

## Frontend

`web/` contains the React and TypeScript application, Vite configuration,
Tailwind CSS theme, local fonts and shared UI components.
The `@/` import alias resolves to `web/src/`.

The initial workspace is an empty state without connected incident sources,
authentication or outbound integrations.
