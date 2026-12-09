import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = resolve(root, 'web', 'dist');
const requiredFiles = ['index.html', 'build-info.json'];

const files = [];
function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) collect(path);
    else files.push(relative(dist, path).split(sep).join('/'));
  }
}

collect(dist);
for (const file of requiredFiles) {
  if (!files.includes(file)) throw new Error(`Missing required build asset: ${file}`);
}
for (const file of files) {
  if (statSync(resolve(dist, file)).size === 0) throw new Error(`Empty build asset: ${file}`);
}

const index = readFileSync(resolve(dist, 'index.html'), 'utf8');
for (const match of index.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const reference = match[1];
  if (reference.startsWith('/') || reference.startsWith('./')) {
    const asset = reference.replace(/^\//, '').replace(/^\.\//, '').split(/[?#]/, 1)[0];
    if (asset && !files.includes(asset)) throw new Error(`Missing asset referenced by index.html: ${asset}`);
  }
}

const buildInfo = JSON.parse(readFileSync(resolve(dist, 'build-info.json'), 'utf8'));
if (typeof buildInfo.sourceRevision !== 'string' || !/^[0-9a-f]{7,64}$/i.test(buildInfo.sourceRevision)) {
  throw new Error('build-info.json does not contain a valid sourceRevision');
}

console.log(`Verified ${files.length} static assets for ${buildInfo.sourceRevision}`);
