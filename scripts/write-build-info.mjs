import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = resolve(root, 'web', 'dist');
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const revision = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
  encoding: 'utf8',
}).trim();

if (!/^[0-9a-f]{7,64}$/i.test(revision)) {
  throw new Error(`Invalid source revision: ${revision}`);
}

writeFileSync(
  resolve(dist, 'build-info.json'),
  `${JSON.stringify({ name: packageJson.name, version: packageJson.version, sourceRevision: revision }, null, 2)}\n`,
);
