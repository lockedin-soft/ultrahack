# Ultrahack

Crisis response intelligence workspace with a standalone backend and
infrastructure foundation. The backend and frontend ship together in one
container image; no authentication, business schema, seed data, or external
integrations are included.

## Local development

Requires Node.js 22.12+, npm, Python 3.12+, and a PostgreSQL instance.

```sh
npm ci
npm run typecheck
npm run build
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://postgres:postgres@127.0.0.1:5432/ultrahack
alembic upgrade head
uvicorn backend.app.main:app --host 127.0.0.1 --port 8080
```

Open `http://127.0.0.1:8080`. The API exposes `/healthz` for process health
and `/readyz` for database and migration readiness.

## PostgreSQL and combined application

Docker Compose starts an isolated PostgreSQL service and the combined
application:

```sh
docker compose up -d db
docker compose build app
docker compose run --rm app alembic upgrade head
docker compose up app
```

Reset the local database with `docker compose down -v`.

## Container build and smoke check

Build the image once; its frontend build stage runs the frontend typecheck and
production build before the backend runtime image is assembled. Then run the
deterministic disposable-PostgreSQL smoke check:

```sh
docker build -t ultrahack:local .
npm run smoke
```

The smoke check applies the empty infrastructure-only Alembic baseline, starts
the image, and verifies `/`, `/healthz`, and `/readyz`. It uses only local
container credentials and removes its containers and network on exit.

## Kubernetes deployment

See the [deployment runbook](deploy/README.md) for pull request validation,
GHCR releases, and automatic deployment through Argo CD.

## Frontend

`web/` contains the React and TypeScript application, Vite configuration,
Tailwind CSS theme, local fonts and shared UI components. The `@/` import alias
resolves to `web/src/`.

The initial workspace is an empty state without connected incident sources,
authentication or outbound integrations.

## Demo capture and editing

`demo/` is the source of truth for the isolated desktop-web capture and local
Remotion workflow. See [demo/README.md](demo/README.md) for installation,
synthetic smoke capture, Studio preview, rendering and real-footage retakes.
Its dependencies and generated media are separate from the product workspace.
