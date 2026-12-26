// Runs the Electron app's built-in self-test in a temporary data folder.
// On Linux without a display, a virtual X server Xvfb is started automatically (if installed).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const electron = require('electron');
const dataDir = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'quickring-smoke-'));

const args = [root, '--cpu-bench', `--data-dir=${dataDir}`];
const env = { ...process.env };
if (process.env.QR_EXTRA_ARGS) args.push(...process.env.QR_EXTRA_ARGS.split(' ').filter(Boolean));
let xvfb = null;
if (process.platform === 'linux') {
  args.push('--no-sandbox');
  if (!env.DISPLAY) {
    const display = `:${90 + Math.floor(Math.random() * 9)}`;
    xvfb = spawn('Xvfb', [display, '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
    env.DISPLAY = display;
    spawnSync('sleep', ['1']);
  }
}
console.log(`CPU benchmark: ${electron} ${args.join(' ')}`);
const r = spawnSync(electron, args, { stdio: 'inherit', env, timeout: 180000 });
if (xvfb) xvfb.kill();
console.log(`CPU benchmark data folder: ${dataDir}`);
process.exit(r.status ?? 1);
