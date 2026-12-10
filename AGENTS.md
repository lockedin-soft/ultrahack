# Agent guide

## Original dataset

Treat `data/1_dataset_for_teams/` and all its contents as read-only. Do not create, edit, overwrite, move, rename, or delete anything in this directory. This applies to agents and to any scripts, tests, imports, or other tools they run. Keep generated data, reports, caches, and modified copies outside the original dataset directory.

## Design system

Read this before you build or change UI in `web/`.

- **Where things are**, all under `web/src/`:
  - tokens and theme: `index.css`;
  - components: `components/ui/`, with `Pressable` in `components/ui/pressable.tsx`;
  - helpers: `lib/utils.ts` (the `cn` config) and `lib/layout.ts` (spacing helpers);
  - the docs page and the lint: `design-system/`. Run `npm run dev` in `web/` and open `#/design-system`.
- **Build UI only from these components.** Do not hand-build a control that a component already covers. Add a new component with `npx shadcn add` (it uses `web/components.json`), then fit it to the tokens.
- **Clickable areas that are not buttons** (rows, list items, cards, map pins) use `Pressable`. Use `Button` for anything that should look like a button.
- **Icons come only from `lucide-react`.** No inline SVG outside the design system and the logo in `app/icons.tsx`.
- **Use only tokens** for colour, type, spacing, radius, shadow, motion, z-index and breakpoints. No raw hex, px, ms or Tailwind palette colours.
- **Run `npm run check:ds` in `web/` before every push.** It must pass.
- **Opt-outs:** a line that must break a rule needs `ds-allow: <reason>` on that line or the line above. The lint lists every opt-out for review.
