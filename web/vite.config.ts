import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { adaptGrid } from './src/map/grid-adapter.ts';

const grid = new URL('../data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json', import.meta.url);
const proxy = { '/api/auth/config': 'http://127.0.0.1:8080' };

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  define: {
    __BELGIUM_MAP_DATA__: JSON.stringify(adaptGrid(JSON.parse(readFileSync(grid, 'utf8')))),
    __HAS_MAP_TILES__: JSON.stringify(existsSync(new URL('./public/tiles/ultrahack.pmtiles', import.meta.url))),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
