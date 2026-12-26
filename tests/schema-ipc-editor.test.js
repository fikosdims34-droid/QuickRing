import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createDefaultConfig, createDefaultAppearance, normalizeConfig, normalizeAppearance, configSpec } from '../src/core/storage/configSchema.js';
import { specAtPath } from '../src/core/storage/schemaDsl.js';
import { validateIpc, IpcValidationError, validators } from '../src/core/ipc/validators.js';
import { History } from '../src/core/editor/history.js';
import { setByPath, getByPath, splitPath } from '../src/core/util/objectPath.js';
import { moveSlot, clearSlot, extractStyle, applyStyle, hubStyleToSlotStyle } from '../src/core/slots/slotOps.js';
import { rgba, shapeCss, backgroundCss, filterCss, elementCss, assetUrl, collapsedTransform } from '../src/renderer/components/styleBuilder.js';
import { SIGNATURES } from '../src/platform/windows/win32api.js';

test('defaults: 8 slots with different styling, normalization is idempotent', () => {
  const cfg = createDefaultConfig();
  assert.equal(cfg.slots.length, 8);
  assert.equal(cfg.appearance.slots.length, 8);
  const gradients = new Set(cfg.appearance.slots.map((s) => s.gradient.from));
  assert.equal(gradients.size, 8, 'each slot has its own default color');
  assert.deepEqual(normalizeConfig(cfg), cfg);
  assert.deepEqual(normalizeConfig(normalizeConfig({})), createDefaultConfig());
});

test('type normalization: numbers from strings, limits, colors, enums', () => {
  const ap = normalizeAppearance({ hub: { size: '90', background: '#ABC', shape: 'star', image: 'C:\\evil.png' }, ring: { radius: -1, inertia: 5 } });
  assert.equal(ap.hub.size, 90);
  assert.equal(ap.hub.background, '#aabbcc');
  assert.equal(ap.hub.shape, 'circle');
  assert.equal(ap.hub.image, '', 'image only via asset: reference');
  assert.equal(ap.ring.radius, 40);
  assert.equal(ap.ring.inertia, 0.98);
  const fallback = createDefaultAppearance();
  fallback.hub.size = 120;
  assert.equal(normalizeAppearance({ hub: { size: 'abc' } }, fallback).hub.size, 120, 'invalid value is replaced with the previous one, not the default');
});

test('allowlist of commands and URL schemes: duplicates and junk are discarded', () => {
  const cfg = normalizeConfig({ security: { commandAllowlist: ['C:\\a.exe', 'C:\\a.exe', 5, ''], extraUrlSchemes: ['steam', 'JavaScript!', 'tg'] } });
  assert.deepEqual(cfg.security.commandAllowlist, ['C:\\a.exe']);
  assert.deepEqual(cfg.security.extraUrlSchemes, ['steam', 'tg']);
});

test('specAtPath finds fields and rejects nonexistent ones', () => {
  assert.equal(specAtPath(configSpec, ['appearance', 'slots', '7', 'glow', 'color']).t, 'color');
  assert.equal(specAtPath(configSpec, ['appearance', 'slots', '8', 'size']), null);
  assert.equal(specAtPath(configSpec, ['general', 'nope']), null);
});

test('objectPath: immutable write and prototype pollution protection', () => {
  const a = { x: { y: [1, 2] } };
  const b = setByPath(a, 'x.y.1', 5);
  assert.deepEqual(a, { x: { y: [1, 2] } });
  assert.deepEqual(b, { x: { y: [1, 5] } });
  assert.equal(getByPath(b, 'x.y.1'), 5);
  assert.throws(() => splitPath('__proto__.polluted'), /Invalid/);
  assert.throws(() => setByPath({}, 'a.constructor.prototype', 1));
});

test('IPC: channel and data validation', () => {
  assert.throws(() => validateIpc('fs:readFile', {}), IpcValidationError);
  assert.deepEqual(validateIpc('slot:activate', { index: 3 }), { index: 3 });
  for (const bad of [{ index: 8 }, { index: -1 }, { index: 1.5 }, { index: '2' }, null]) assert.throws(() => validateIpc('slot:activate', bad), IpcValidationError);
  assert.deepEqual(validateIpc('config:update', { path: 'appearance.slots.2.size', value: 80 }), { path: 'appearance.slots.2.size', value: 80 });
  assert.throws(() => validateIpc('config:update', { path: 'security.allowCommands', value: true }), /forbidden/);
  assert.throws(() => validateIpc('config:update', { path: 'general.__proto__', value: 1 }), IpcValidationError);
  assert.throws(() => validateIpc('config:update', { path: 'general.unknown', value: 1 }), /Unknown setting/);
  assert.throws(() => validateIpc('config:update', { path: 'appearance', value: 'x'.repeat(300000) }), /too large/i);
  assert.equal(validateIpc('overlay:set-interactive', true), true);
  assert.throws(() => validateIpc('overlay:set-interactive', 'yes'), IpcValidationError);
  assert.throws(() => validateIpc('overlay:drag', { phase: 'teleport' }), IpcValidationError);
  assert.throws(() => validateIpc('overlay:rotation', { rotation: Infinity }), IpcValidationError);
  assert.throws(() => validateIpc('window:open', { name: 'devtools' }), IpcValidationError);
  assert.throws(() => validateIpc('editor:select-element', { element: 'slot:9' }), IpcValidationError);
  assert.throws(() => validateIpc('storage:reset', { scope: 'disk' }), IpcValidationError);
  assert.throws(() => validateIpc('dialog:pick-path', { kind: 'registry' }), IpcValidationError);
});

test('IPC: preload channel list matches main validators', () => {
  const require = createRequire(import.meta.url);
  const fs = require('node:fs');
  const src = fs.readFileSync(new URL('../src/preload/preload.cjs', import.meta.url), 'utf8');
  const block = (name) => src.slice(src.indexOf(`const ${name}`), src.indexOf(']);', src.indexOf(`const ${name}`)));
  const listed = [...block('INVOKE_CHANNELS').matchAll(/'([a-z]+:[a-z-]+)'/g), ...block('SEND_CHANNELS').matchAll(/'([a-z]+:[a-z-]+)'/g)].map((m) => m[1]);
  for (const c of listed) assert.ok(validators[c], `channel ${c} has no validator`);
  for (const c of Object.keys(validators)) assert.ok(listed.includes(c), `channel ${c} is not allowed in preload`);
});

test('Undo/Redo: history, merging rapid changes, clearing the redo branch', () => {
  let now = 0;
  const hst = new History({ v: 0 }, { coalesceMs: 500, now: () => now });
  hst.push({ v: 1 }, 'size'); now += 100;
  hst.push({ v: 2 }, 'size'); now += 100;
  hst.push({ v: 3 }, 'size'); now += 1000;
  hst.push({ v: 4 }, 'color');
  assert.deepEqual(hst.undo(), { v: 3 }, 'a series of changes to one field — one step');
  assert.deepEqual(hst.undo(), { v: 0 });
  assert.equal(hst.canUndo(), false);
  assert.deepEqual(hst.redo(), { v: 3 });
  hst.push({ v: 9 }, 'other');
  assert.equal(hst.canRedo(), false, 'a new change clears redo');
  assert.equal(hst.push({ v: 9 }), false, 'identical state is not recorded');
  const limited = new History(0, { limit: 3 });
  for (let i = 1; i <= 10; i += 1) limited.push(i);
  let n = 0;
  while (limited.undo() !== null) n += 1;
  assert.equal(n, 3);
});

test('slots: moving together with styling, and clearing', () => {
  const cfg = createDefaultConfig();
  cfg.slots[0] = { ...cfg.slots[0], name: 'A', actionType: 'url', url: 'https://a' };
  cfg.appearance.slots[0] = { ...cfg.appearance.slots[0], size: 77 };
  const moved = moveSlot(cfg, 0, 3);
  assert.equal(moved.slots[3].name, 'A');
  assert.equal(moved.appearance.slots[3].size, 77);
  assert.equal(moved.slots[0].name, 'Slot 2');
  const cleared = clearSlot(moved, 3, { withStyle: true });
  assert.equal(cleared.slots[3].actionType, 'none');
  assert.equal(cleared.appearance.slots[3].size, 54);
  assert.throws(() => moveSlot(cfg, 0, 8), RangeError);
});

test('copying style between slots and from hub to slot', () => {
  const ap = createDefaultAppearance();
  ap.slots[1] = { ...ap.slots[1], size: 90, shape: 'hexagon', icon: 'svg:mail' };
  const copied = extractStyle(ap.slots[1]);
  assert.equal(copied.icon, undefined, 'icon is not copied by default');
  const target = applyStyle(ap.slots[6], copied);
  assert.equal(target.size, 90);
  assert.equal(target.shape, 'hexagon');
  assert.equal(target.icon, ap.slots[6].icon);
  const withIcon = applyStyle(ap.slots[6], extractStyle(ap.slots[1], { includeContent: true }));
  assert.equal(withIcon.icon, 'svg:mail');
  const fromHub = hubStyleToSlotStyle({ ...ap.hub, shape: 'diamond', glow: { ...ap.hub.glow, color: '#00ff00' } }, ap.slots[2]);
  assert.equal(fromHub.shape, 'diamond');
  assert.equal(fromHub.glow.color, '#00ff00');
  assert.equal(fromHub.size, ap.slots[2].size, 'slot size is preserved');
});

test('building appearance CSS', () => {
  assert.equal(rgba('#ff8000', 0.5), 'rgba(255, 128, 0, 0.5)');
  assert.deepEqual(shapeCss('circle', 10), { borderRadius: '50%', clipPath: 'none' });
  assert.match(shapeCss('hexagon', 0).clipPath, /^polygon/);
  const ap = createDefaultAppearance();
  assert.match(backgroundCss(ap.hub, {}), /^linear-gradient\(135deg/);
  assert.match(backgroundCss(ap.hub, { gradient: false }), /^rgba/);
  assert.equal(filterCss(ap.hub, { shadow: false, glow: false }), 'none');
  assert.match(filterCss(ap.hub, {}), /drop-shadow/);
  assert.equal(assetUrl('asset:img-1.png'), 'qr-asset://assets/img-1.png');
  assert.equal(assetUrl('C:\\x.png'), '');
  const css = elementCss({ ...ap.slots[0], image: 'asset:a.png', size: 60 }, {}, { scale: 0.5 });
  assert.equal(css.size, 30);
  assert.equal(css.image.src, 'qr-asset://assets/a.png');
  assert.equal(collapsedTransform('fan', 10, 20).transform, 'translate(0px, 0px) scale(0.2)');
});

test('Windows API signatures are parsed correctly by koffi', (t) => {
  if (process.platform !== 'linux') { t.skip('parsing check via libc is available on Linux'); return; }
  const require = createRequire(import.meta.url);
  const koffi = require('koffi');
  koffi.proto(SIGNATURES.callback.replace('QREnumWindowsProc', 'QREnumWindowsProcTest'));
  const libc = koffi.load('libc.so.6');
  let n = 0;
  for (const [lib, fns] of Object.entries(SIGNATURES)) {
    if (lib === 'callback') continue;
    for (const sig of Object.values(fns)) {
      // The function name is replaced with an existing libc symbol — type and parameter parsing is verified.
      libc.func(sig.replace(/__stdcall \w+\(/, '__stdcall getpid(').replace('QREnumWindowsProc *', 'QREnumWindowsProcTest *'));
      n += 1;
    }
  }
  assert.equal(n, 31);
});
