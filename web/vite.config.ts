import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { FeatureCollection, Polygon } from 'geojson';
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

import { adaptGrid } from './src/map/grid-adapter.ts';

const grid = new URL('../data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json', import.meta.url);
const geography = new URL('./public/belgium-basemap.geojson', import.meta.url);
const basemap: FeatureCollection<Polygon> = JSON.parse(readFileSync(geography, 'utf8'));
const belgium = basemap.features.find(({ id }) => id === 'BE');
if (!belgium) throw new Error('Belgium is missing from the offline basemap');
const localApi = 'http://127.0.0.1:8080';
const sharedReplay = { target: 'https://ultrahack.lockedin.software', changeOrigin: true };
const proxy = {
  '/api/auth/config': localApi,
  '/api/facts': localApi,
  '/api/incidents': localApi,
  '/api/analysis': localApi,
  '/env/s1/api/facts': sharedReplay,
  '/env/s1/api/incidents': sharedReplay,
};

export default defineConfig(({ command, isPreview, mode }) => {
  const localAuthDisabled = command === 'serve' && !isPreview &&
    loadEnv(mode, import.meta.dirname, 'VITE_DISABLE_AUTH').VITE_DISABLE_AUTH === '1';
  const localToken = localAuthDisabled ? process.env.ULTRAHACK_IMPORT_TOKEN : undefined;
  const authenticatedProxy = localToken ? {
    target: localApi,
    configure: (server) => {
      server.on('proxyReq', (request, incoming) => {
        if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(incoming.socket.remoteAddress ?? '')) {
          request.setHeader('Authorization', `Bearer ${localToken}`);
        }
      });
    },
  } satisfies ProxyOptions : localApi;
  const devProxy = { ...proxy, '/api/incidents': authenticatedProxy, '/api/analysis': authenticatedProxy };
  return {
    server: { proxy: devProxy },
    preview: { proxy },
    define: {
      __BELGIUM_BASEMAP__: JSON.stringify({
        belgium: belgium.geometry.coordinates,
        neighbours: basemap.features.filter(({ id }) => id !== 'BE').map(({ geometry }) => geometry.coordinates),
      }),
      __BELGIUM_MAP_DATA__: JSON.stringify(adaptGrid(JSON.parse(readFileSync(grid, 'utf8')))),
      __HAS_MAP_TILES__: JSON.stringify(existsSync(new URL('./public/tiles/ultrahack.pmtiles', import.meta.url))),
      __LOCAL_AUTH_DISABLED__: JSON.stringify(localAuthDisabled),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
  };
});
