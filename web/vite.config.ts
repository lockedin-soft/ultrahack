import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

import { adaptGrid } from './src/map/grid-adapter.ts';

const grid = new URL('../data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json', import.meta.url);
const proxy = { '/api/auth/config': 'http://127.0.0.1:8080' };

export default defineConfig(({ command, isPreview, mode }) => ({
  server: { proxy },
  preview: { proxy },
  define: {
    __BELGIUM_MAP_DATA__: JSON.stringify(adaptGrid(JSON.parse(readFileSync(grid, 'utf8')))),
    __BELGIUM_MAP_BOUNDARIES__: JSON.stringify(
      (JSON.parse(readFileSync(new URL('./public/belgium-basemap.geojson', import.meta.url), 'utf8')) as {
        features: { geometry: { coordinates: [number, number][][] } }[];
      }).features.flatMap(({ geometry }) => geometry.coordinates),
    ),
    __HAS_MAP_TILES__: JSON.stringify(existsSync(new URL('./public/tiles/ultrahack.pmtiles', import.meta.url))),
    __LOCAL_AUTH_DISABLED__: JSON.stringify(
      command === 'serve' && !isPreview &&
      loadEnv(mode, import.meta.dirname, 'VITE_DISABLE_AUTH').VITE_DISABLE_AUTH === '1',
    ),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
}));
