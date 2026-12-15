import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const html = readFileSync('public/index.html', 'utf8');
for (const [, asset] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  assert.match(asset, /^[a-z0-9.-]+$/);
  assert.ok(existsSync('public/' + asset), 'Missing ' + asset);
}
for (const folder of ['public', 'server']) {
  for (const name of readdirSync(folder)) {
    if (folder === 'public') assert.match(name, /^[a-z0-9-]+\.(css|js|html|svg)$/);
    if (name.endsWith('.js') || name.endsWith('.mjs')) execFileSync(process.execPath, ['--check', folder + '/' + name]);
  }
}
console.log('Static assets, relative paths and JavaScript syntax checked.');
