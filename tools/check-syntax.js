// Syntax check of all project JS modules (node --check) and check
// of ES module relative imports for correctness (file exists).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dirs = ['src', 'tests', 'tools'];
const files = [];
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|cjs|mjs)$/.test(e.name)) files.push(p);
  }
}
for (const d of dirs) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));

let errors = 0;
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)|^\s*import\s+['"](\.[^'"]+)['"]/gm;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    errors += 1;
    console.error(`SYNTAX ${path.relative(root, f)}\n${err.stderr.toString()}`);
    continue;
  }
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3];
    const target = path.resolve(path.dirname(f), spec);
    if (!fs.existsSync(target)) {
      errors += 1;
      console.error(`IMPORT ${path.relative(root, f)}: not found ${spec}`);
    }
  }
}
// HTML: check links to scripts and styles
function walkHtml(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walkHtml(p);
    else if (e.name.endsWith('.html')) {
      const html = fs.readFileSync(p, 'utf8');
      for (const m of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) {
        if (!fs.existsSync(path.resolve(path.dirname(p), m[1]))) {
          errors += 1;
          console.error(`HTML ${path.relative(root, p)}: not found ${m[1]}`);
        }
      }
    }
  }
}
walkHtml(path.join(root, 'src', 'renderer'));
console.log(`Files checked: ${files.length}, errors: ${errors}`);
process.exit(errors ? 1 : 0);
