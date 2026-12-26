import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constrainCenter, visibleOffset, edgeOptionsFromConfig } from '../src/core/ring/edgeSnap.js';
import { createDefaultConfig, normalizeConfig, normalizeAppearance, createDefaultAppearance, SLOT_COUNT } from '../src/core/storage/configSchema.js';
import { PRESETS, listPresets, buildPresetAppearance, applyPresetToConfig, isPresetId, presetPatch } from '../src/core/themes/presets.js';
import { addSlotToConfig, findFreeSlotIndex, freeSlotCount, NoFreeSlotError, normalizeWebsiteInput, nameFromPath, nameFromUrl, setSlotImage } from '../src/core/slots/slotAdd.js';
import { moveSlot } from '../src/core/slots/slotOps.js';
import { springParams, overshoot, stepSpring, simulateSpring, isSettled, dropletShape, neckThickness, slotReveal, pathPosition } from '../src/core/ring/spring.js';
import { stepInertia, decayPerMs } from '../src/core/ring/inertia.js';
import { validateIpc as validate } from '../src/core/ipc/validators.js';
import { themeAppearanceSpec } from '../src/core/storage/configSchema.js';

const R = 40;
const mon = (x, y, w, h) => ({ bounds: { x, y, width: w, height: h }, workArea: { x, y, width: w, height: h } });
const one = [mon(0, 0, 1920, 1080)];
const opts = { keepInside: true, edgeSnap: true, visiblePercent: 50, snapDistance: 24 };

test('edge snap: half of the hub stays visible on all four sides', () => {
  const left = constrainCenter({ x: 30, y: 500 }, R, one, opts);
  assert.equal(left.x, 0); assert.equal(left.y, 500); assert.equal(left.snapped.left, true);
  const right = constrainCenter({ x: 1900, y: 500 }, R, one, opts);
  assert.equal(right.x, 1920); assert.equal(right.snapped.right, true);
  const top = constrainCenter({ x: 800, y: 20 }, R, one, opts);
  assert.equal(top.y, 0); assert.equal(top.snapped.top, true);
  const bottom = constrainCenter({ x: 800, y: 1070 }, R, one, opts);
  assert.equal(bottom.y, 1080); assert.equal(bottom.snapped.bottom, true);
});

test('edge snap: corners snap on both axes', () => {
  const tl = constrainCenter({ x: 10, y: 10 }, R, one, opts);
  assert.deepEqual([tl.x, tl.y], [0, 0]);
  assert.equal(tl.snapped.left && tl.snapped.top, true);
  const br = constrainCenter({ x: 1915, y: 1075 }, R, one, opts);
  assert.deepEqual([br.x, br.y], [1920, 1080]);
  const tr = constrainCenter({ x: 1910, y: 5 }, R, one, opts);
  assert.deepEqual([tr.x, tr.y], [1920, 0]);
  const bl = constrainCenter({ x: 5, y: 1075 }, R, one, opts);
  assert.deepEqual([bl.x, bl.y], [0, 1080]);
});

test('edge snap: away from edges nothing changes; visible percent moves the snap line', () => {
  const mid = constrainCenter({ x: 900, y: 500 }, R, one, opts);
  assert.deepEqual([mid.x, mid.y], [900, 500]);
  assert.equal(visibleOffset(R, 50), 0);
  assert.equal(visibleOffset(R, 100), R);
  assert.equal(visibleOffset(R, 30), -0.4 * R);
  const p30 = constrainCenter({ x: 20, y: 500 }, R, one, { ...opts, visiblePercent: 30 });
  assert.equal(p30.x, -16);
  const p100 = constrainCenter({ x: 20, y: 500 }, R, one, { ...opts, visiblePercent: 100 });
  assert.equal(p100.x, R);
});

test('edge snap: disabled snapping keeps the hub fully visible when keepInside is on', () => {
  const r = constrainCenter({ x: -100, y: 500 }, R, one, { ...opts, edgeSnap: false });
  assert.equal(r.x, R);
  assert.equal(r.snapped.left, false);
});

test('edge snap: free placement (keepInside off) may leave the screen but stays reachable', () => {
  const r = constrainCenter({ x: -500, y: 500 }, R, one, { ...opts, keepInside: false, edgeSnap: false });
  assert.ok(r.x >= visibleOffset(R, 20) - 1 && r.x < 0, `x=${r.x}`);
});

test('edge snap: shared edge between two monitors does not snap; outer edges still do', () => {
  const two = [mon(0, 0, 1920, 1080), mon(1920, 0, 1920, 1080)];
  const seam = constrainCenter({ x: 1925, y: 500 }, R, two, opts);
  assert.equal(seam.x, 1925); // the hub can be moved across monitors freely
  const seam2 = constrainCenter({ x: 1915, y: 500 }, R, two, opts);
  assert.equal(seam2.x, 1915);
  const outerRight = constrainCenter({ x: 3830, y: 500 }, R, two, opts);
  assert.equal(outerRight.x, 3840);
  const outerLeft = constrainCenter({ x: 10, y: 500 }, R, two, opts);
  assert.equal(outerLeft.x, 0);
});

test('edge snap: monitors with different heights and negative coordinates', () => {
  const layout = [mon(-1280, 100, 1280, 800), mon(0, 0, 1920, 1080)];
  const l = constrainCenter({ x: -1270, y: 400 }, R, layout, opts);
  assert.equal(l.x, -1280);
  const topOfSmall = constrainCenter({ x: -600, y: 110 }, R, layout, opts);
  assert.equal(topOfSmall.y, 100);
  const nearSeam = constrainCenter({ x: -5, y: 400 }, R, layout, opts);
  assert.equal(nearSeam.x, -5);
});

test('edge snap: config options map and legacy defaults', () => {
  const cfg = createDefaultConfig();
  assert.equal(cfg.overlay.edgeSnapEnabled, true);
  assert.equal(cfg.overlay.edgeVisiblePercent, 100);
  assert.deepEqual(edgeOptionsFromConfig(cfg.overlay), { keepInside: true, edgeSnap: true, visiblePercent: 100, snapDistance: 24 });
  const n = normalizeConfig({ ...cfg, overlay: { ...cfg.overlay, edgeVisiblePercent: 5, edgeSnapDistance: 9999 } });
  assert.equal(n.overlay.edgeVisiblePercent, 30);
  assert.equal(n.overlay.edgeSnapDistance, 200);
  const old = { ...cfg, overlay: { visible: true } };
  assert.equal(normalizeConfig(old).overlay.edgeSnapEnabled, true);
});

test('position persists: stored position survives normalization', () => {
  const cfg = createDefaultConfig();
  const n = normalizeConfig({ ...cfg, position: { ...cfg.position, x: -16, y: 1080 } });
  assert.equal(n.position.x, -16);
  assert.equal(n.position.y, 1080);
});

test('presets: fourteen themes with English names', () => {
  const names = listPresets().map((p) => p.name);
  assert.deepEqual(names, ['Black Hole', 'Saturn', 'Solar System', 'Deep Space', 'Neutron Star', 'Ocean', 'Reactor', 'Glass', 'Cyberpunk', 'Magic', 'Jupiter', 'Furry', 'Boykisser', 'Neon Furry']);
  assert.equal(PRESETS.length, 14);
});

test('presets: every theme validates, is idempotent and defines scene/motion', () => {
  const kinds = { blackhole: 'blackhole', saturn: 'saturn', solar: 'solar', deepspace: 'deepspace', neutron: 'neutron', ocean: 'ocean', reactor: 'reactor', glass: 'glass', cyberpunk: 'cyberpunk', magic: 'magic', jupiter: 'jupiter', furry: 'furry', boykisser: 'boykisser', neonfurry: 'neonfurry' };
  for (const p of listPresets()) {
    const ap = buildPresetAppearance(p.id);
    assert.equal(ap.slots.length, SLOT_COUNT);
    assert.equal(ap.scene.kind, kinds[p.key], p.key);
    assert.deepEqual(normalizeAppearance(ap), ap, `${p.key} is already normalized`);
    assert.notDeepEqual(ap.hub, createDefaultAppearance().hub, `${p.key} restyles the hub`);
    assert.notDeepEqual(ap.motion, createDefaultAppearance().motion, `${p.key} sets motion`);
  }
});

test('presets: all theme values are inside schema limits (nothing silently clamped)', () => {
  const walk = (a, b, path, out) => {
    if (a && typeof a === 'object') for (const k of Object.keys(a)) walk(a[k], b?.[k], `${path}.${k}`, out);
    else if (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) > 1e-9) out.push(`${path}: ${a} -> ${b}`);
  };
  for (const p of listPresets()) {
    const patch = presetPatch(p.id);
    const normalized = buildPresetAppearance(p.id);
    const out = [];
    for (const key of ['hub', 'ring', 'scene', 'motion']) walk(patch[key], normalized[key], key, out);
    patch.slots.forEach((s, i) => walk(s, normalized.slots[i], `slot${i}`, out));
    assert.deepEqual(out, [], `${p.key} has clamped values`);
  }
});

test('presets: all themes differ from one another', () => {
  const sigs = new Set(listPresets().map((p) => JSON.stringify(buildPresetAppearance(p.id))));
  assert.equal(sigs.size, 14);
  const paths = new Set(listPresets().map((p) => buildPresetAppearance(p.id).motion.path + buildPresetAppearance(p.id).motion.highlight));
  assert.ok(paths.size >= 2);
});

test('presets: applying keeps slot content/images, sets active theme, stays editable', () => {
  let cfg = createDefaultConfig();
  cfg = setSlotImage(cfg, 2, 'asset:keep.png');
  const applied = normalizeConfig(applyPresetToConfig(cfg, 'preset:saturn'));
  assert.equal(applied.activeThemeId, 'preset:saturn');
  assert.equal(applied.appearance.scene.kind, 'saturn');
  assert.equal(applied.appearance.slots[2].image, 'asset:keep.png');
  assert.deepEqual(applied.slots, cfg.slots);
  const edited = normalizeAppearance({ ...applied.appearance, hub: { ...applied.appearance.hub, size: 77 }, scene: { ...applied.appearance.scene, accent: '#ff0000' } });
  assert.equal(edited.hub.size, 77);
  assert.equal(edited.scene.accent, '#ff0000');
  assert.ok(isPresetId('preset:saturn'));
  assert.ok(!isPresetId('preset:nope'));
  assert.throws(() => applyPresetToConfig(cfg, 'preset:nope'));
});

test('presets: user theme schema accepts preset appearance (export/import compatible)', () => {
  const ap = buildPresetAppearance('preset:neutron');
  const round = themeAppearanceSpec.normalize ? themeAppearanceSpec.normalize(JSON.parse(JSON.stringify(ap))) : normalizeAppearance(JSON.parse(JSON.stringify(ap)));
  assert.deepEqual(round, ap);
  // an old theme without scene/motion normalizes to defaults
  const old = createDefaultAppearance();
  delete old.scene; delete old.motion;
  const n = normalizeAppearance(old);
  assert.equal(n.scene.kind, 'none');
  assert.ok(n.motion.springiness >= 0);
});

test('new settings: schema limits and IPC validation', () => {
  const cfg = createDefaultConfig();
  assert.equal(cfg.animations.gooEnabled, true);
  assert.equal(cfg.performance.lowPowerMode, false);
  const n = normalizeAppearance({ ...cfg.appearance, motion: { ...cfg.appearance.motion, gooIntensity: 9, springiness: -3, activeScale: 0.1 } });
  assert.equal(n.motion.gooIntensity, 2);
  assert.equal(n.motion.springiness, 0);
  assert.equal(n.motion.activeScale, 1);
  assert.equal(normalizeAppearance({ ...cfg.appearance, scene: { kind: 'bogus' } }).scene.kind, 'none');
  assert.deepEqual(validate('slot:add-menu', { targetIndex: 3 }), { targetIndex: 3 });
  assert.deepEqual(validate('slot:add-menu', { targetIndex: 99 }), { targetIndex: -1 });
  assert.throws(() => validate('slot:add', { kind: 'app', target: 'C:\\x.exe' }), /system dialog/);
  assert.throws(() => validate('slot:add', { kind: 'bogus' }));
  assert.equal(validate('slot:add', { kind: 'website', url: 'example.com' }).kind, 'website');
  assert.deepEqual(validate('theme:apply-preset', { id: 'preset:saturn' }), { id: 'preset:saturn' });
});

test('"+" flow: first free slot, names, defaults, all kinds', () => {
  let cfg = createDefaultConfig();
  const emptyIdx = findFreeSlotIndex(cfg);
  assert.equal(emptyIdx, cfg.slots.findIndex((s) => s.actionType === 'none'));
  const a = addSlotToConfig(cfg, { kind: 'app', target: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' }, { image: 'asset:ico.png' });
  assert.equal(a.index, 0);
  assert.equal(a.config.slots[0].actionType, 'app');
  assert.equal(a.config.slots[0].name, 'Firefox');
  assert.equal(a.config.appearance.slots[0].image, 'asset:ico.png');
  cfg = a.config;
  const w = addSlotToConfig(cfg, { kind: 'website', url: 'github.com/openai' });
  assert.equal(w.config.slots[w.index].url, 'https://github.com/openai');
  assert.equal(w.index, 1);
  const f = addSlotToConfig(w.config, { kind: 'file', target: 'C:\\Docs\\report.pdf' });
  assert.equal(f.config.slots[f.index].actionType, 'file');
  const d = addSlotToConfig(f.config, { kind: 'folder', target: 'D:\\Projects\\' });
  assert.equal(d.config.slots[d.index].name, 'Projects');
  const c = addSlotToConfig(d.config, { kind: 'internal', internalCommand: 'openSettings' });
  assert.equal(c.config.slots[c.index].actionType, 'internal');
  const s = addSlotToConfig(c.config, { kind: 'switch', target: 'C:\\x\\code.exe' });
  assert.equal(s.config.slots[s.index].actionType, 'switch');
  assert.equal(s.config.slots[s.index].behavior.matchBy, 'name');
});

test('"+" flow: preferred slot, full ring message, input validation', () => {
  let cfg = createDefaultConfig();
  const pref = addSlotToConfig(cfg, { kind: 'website', url: 'https://example.org' }, { preferred: 5 });
  assert.equal(pref.index, 5);
  // a taken preferred slot falls back to the first free one
  const fb = addSlotToConfig(pref.config, { kind: 'website', url: 'https://example.net' }, { preferred: 5 });
  assert.notEqual(fb.index, 5);
  for (let i = 0; i < SLOT_COUNT; i++) {
    if (findFreeSlotIndex(cfg) < 0) break;
    cfg = addSlotToConfig(cfg, { kind: 'website', url: `https://site${i}.example.com` }).config;
  }
  assert.equal(freeSlotCount(cfg), 0);
  assert.throws(() => addSlotToConfig(cfg, { kind: 'website', url: 'https://x.com' }), (e) => e instanceof NoFreeSlotError && /All 8 slots are in use/.test(e.message));
  assert.equal(normalizeWebsiteInput('').ok, false);
  assert.equal(normalizeWebsiteInput('javascript:alert(1)').ok, false);
  assert.equal(normalizeWebsiteInput('https://a.com/x').url, 'https://a.com/x');
  assert.equal(nameFromPath('C:\\a\\notepad++.exe', 'app'), 'Notepad++');
  assert.ok(nameFromUrl('https://www.youtube.com/watch').toLowerCase().includes('youtube'));
});

test('slot reorder (drag-and-drop): move keeps content and style together', () => {
  let cfg = addSlotToConfig(createDefaultConfig(), { kind: 'website', url: 'https://moved.example.com' }).config;
  const idx = cfg.slots.findIndex((s) => s.actionType === 'url');
  const style = cfg.appearance.slots[idx];
  const moved = moveSlot(cfg, idx, 7);
  assert.equal(moved.slots[7].actionType, 'url');
  assert.deepEqual(moved.appearance.slots[7].gradient, style.gradient);
  assert.equal(moved.slots.length, SLOT_COUNT);
});

test('droplet physics: spring overshoot grows with springiness and settles', () => {
  const lo = springParams({ springiness: 0, durationMs: 500 });
  const hi = springParams({ springiness: 1, durationMs: 500 });
  assert.ok(hi.zeta < lo.zeta);
  assert.ok(overshoot(hi.zeta) > overshoot(lo.zeta));
  const run = (p) => simulateSpring({ params: p });
  const tHi = run(hi); const tLo = run(lo);
  const peak = (t) => Math.max(...t.map((s) => s.x));
  assert.ok(peak(tHi) > 1.02, `peak ${peak(tHi)}`);
  assert.ok(peak(tLo) < 1.01, `peak ${peak(tLo)}`);
  const last = tHi[tHi.length - 1];
  assert.ok(isSettled({ x: last.x, v: last.v }, 1), 'settled');
  assert.ok(last.t < 3000, 'settles in time');
  assert.ok(Math.abs(peak(tHi) - (1 + overshoot(hi.zeta))) < 0.03, 'matches analytic overshoot');
});

test('droplet physics: speed scales time, stable for huge frame times', () => {
  const slow = simulateSpring({ params: springParams({ speed: 1 }) });
  const fast = simulateSpring({ params: springParams({ speed: 3 }) });
  assert.ok(fast[fast.length - 1].t < slow[slow.length - 1].t);
  let s = { x: 0, v: 0 };
  const p = springParams({ springiness: 1 });
  for (let i = 0; i < 40; i++) s = stepSpring(s, 1, 500, p);
  assert.ok(Number.isFinite(s.x) && Math.abs(s.x - 1) < 0.05);
});

test('droplet physics: stretch, neck pinch-off and reveal', () => {
  assert.deepEqual(dropletShape(0), { along: 1, across: 1 });
  const fast = dropletShape(4, 1);
  assert.ok(fast.along > 1 && fast.across < 1);
  assert.ok(Math.abs(fast.along * fast.across * fast.across - 1) < 1e-9, 'volume preserved');
  assert.ok(dropletShape(4, 0).along === 1, 'zero intensity = no stretch');
  assert.ok(dropletShape(100, 2).along <= 1.9 + 1e-9, 'stretch is capped');
  assert.equal(neckThickness(0), 0);
  const early = neckThickness(0.1); const late = neckThickness(0.5);
  assert.ok(early > late && late > 0, 'neck thins');
  assert.equal(neckThickness(0.95), 0, 'neck breaks');
  assert.ok(neckThickness(0.1, 2) > neckThickness(0.1, 0.5), 'intensity thickens the neck');
  assert.equal(slotReveal(0).opacity, 0);
  assert.equal(slotReveal(1).opacity, 1);
  assert.ok(slotReveal(1.2).scale > slotReveal(1).scale, 'overshoot enlarges slightly');
});

test('motion paths: start in the hub, end at the slot, valid for every path', () => {
  const base = { x: 100, y: -50, angle: 0, radius: 111 };
  for (const kind of ['radial', 'spiral', 'ellipse', 'swing', 'burst', 'drift']) {
    const a = pathPosition(kind, base, 1, 90);
    assert.ok(Math.hypot(a.x - base.x, a.y - base.y) < 1e-6, `${kind} ends at slot`);
    const z = pathPosition(kind, base, 0, 90);
    assert.ok(Math.hypot(z.x, z.y) < 1e-6, `${kind} starts at hub`);
    for (const p of [0.25, 0.6, 1.15]) {
      const q = pathPosition(kind, base, p, 90);
      assert.ok(Number.isFinite(q.x) && Number.isFinite(q.y));
    }
  }
});

test('inertia: rotation decays to rest without jumping', () => {
  let rot = 0; let v = 2; let steps = 0;
  const intensity = 0.9;
  assert.ok(decayPerMs(intensity) < 1);
  while (steps < 5000) {
    const r = stepInertia(rot, v, 16, intensity);
    assert.ok(r.rotation >= rot, 'monotonic');
    rot = r.rotation; v = r.velocity; steps++;
    if (v === 0 || Math.abs(v) < 1e-9) break;
  }
  assert.ok(steps < 5000 && rot > 0);
});

test('position persistence: edge-snapped centres round-trip through save/restore on every side and corner', async () => {
  const { makeStoredPosition, resolveCenter } = await import('../src/core/ring/geometry.js');
  const two = [{ id: 1, ...mon(0, 0, 1920, 1080) }, { id: 2, ...mon(1920, 0, 1920, 1080) }];
  const eo = { keepInside: true, edgeSnap: true, visiblePercent: 50, snapDistance: 24 };
  const centers = [[0, 500], [3840, 500], [900, 0], [900, 1080], [0, 0], [3840, 1080], [3840, 0], [0, 1080], [1700, 300], [2300, 400]];
  for (const [x, y] of centers) {
    const stored = makeStoredPosition({ x, y }, two);
    const back = resolveCenter(stored, two, two[0], R, eo);
    assert.deepEqual([back.x, back.y], [x, y], `centre ${x},${y}`);
  }
  // second monitor unplugged: the hub moves to the primary display
  const gone = resolveCenter(makeStoredPosition({ x: 3840, y: 500 }, two), [two[0]], two[0], R, eo);
  assert.ok(gone.x >= 0 && gone.x <= 1920);
});
