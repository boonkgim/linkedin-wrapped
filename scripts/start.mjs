#!/usr/bin/env node
// The one command to run. Uses only built-in modules, so it works before anything is installed.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stop = (status, tellUser) => { console.log(JSON.stringify({ status, tellUser }, null, 2)); process.exit(1); };
if (Number(process.versions.node.split('.')[0]) < 20) stop('node-outdated', `This needs Node.js 20 or later; you have ${process.versions.node}. Install the current version from https://nodejs.org, then ask me again.`);
const needed = ['playwright', 'read-excel-file', '@fontsource-variable/bricolage-grotesque'];
if (!needed.every(name => existsSync(join(root, 'node_modules', name, 'package.json')))) {
  console.error('First run: installing what the skill needs…');
  const done = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: root, stdio: ['ignore', 2, 2], shell: process.platform === 'win32' }); // npm is a .cmd file on Windows
  if (done.status !== 0) stop('install-failed', 'The first-time setup could not download its parts. Check your internet connection, then ask me again.');
}
await import('./wrap.mjs');
