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
Build output is written to `web/dist`.

## Frontend

`web/` contains the React and TypeScript application, Vite configuration,
Tailwind CSS theme, local fonts and shared UI components.
The `@/` import alias resolves to `web/src/`.

The initial workspace is an empty state without connected incident sources,
authentication or outbound integrations.

## Demo capture and editing

`demo/` is the source of truth for the isolated desktop-web capture and local
Remotion workflow. See [demo/README.md](demo/README.md) for installation,
synthetic smoke capture, Studio preview, rendering and real-footage retakes.
Its dependencies and generated media are separate from the product workspace.
