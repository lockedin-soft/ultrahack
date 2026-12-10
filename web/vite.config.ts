import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

import { adaptGrid } from './src/map/grid-adapter.ts';

const grid = new URL('../data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json', import.meta.url);
const proxy = {
  '/api/auth/config': 'http://127.0.0.1:8080',
  '/api/incident-topic-incidents': 'http://127.0.0.1:8080',
  '/api/incidents': 'http://127.0.0.1:8080',
  '/api/facts': 'http://127.0.0.1:8080',
  '/env/s1/api': { target: 'https://ultrahack.lockedin.software', changeOrigin: true },
};

export default defineConfig(({ command, isPreview, mode }) => ({
  server: { proxy },
  preview: { proxy },
  define: {
    __BELGIUM_MAP_DATA__: JSON.stringify(adaptGrid(JSON.parse(readFileSync(grid, 'utf8')))),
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
