import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeStore } from '../src/core/themes/themeStore.js';
import { AssetStore } from '../src/core/storage/assetStore.js';
import { createDefaultAppearance } from '../src/core/storage/configSchema.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082', 'hex');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-theme-'));
  const assets = new AssetStore(path.join(dir, 'assets'));
  const themes = new ThemeStore(path.join(dir, 'themes'), assets);
  return { dir, assets, themes };
}

function customAppearance() {
  const ap = createDefaultAppearance();
  ap.hub.size = 101;
  ap.hub.gradient.from = '#112233';
  ap.ring.radius = 150;
  ap.slots.forEach((s, i) => { s.size = 40 + i * 5; s.shape = ['circle', 'hexagon', 'diamond', 'square'][i % 4]; });
  return ap;
}

test('creating, listing, loading a theme with individual styles for all slots', () => {
  const { themes } = setup();
  const id = themes.create('Neon', customAppearance());
  const list = themes.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Neon');
  const t = themes.get(id);
  assert.equal(t.appearance.hub.size, 101);
  assert.deepEqual(t.appearance.slots.map((s) => s.size), [40, 45, 50, 55, 60, 65, 70, 75]);
  assert.equal(t.appearance.slots[2].shape, 'diamond');
});

test('updating, renaming and deleting a theme', () => {
  const { themes } = setup();
  const id = themes.create('Theme', createDefaultAppearance());
  const ap = customAppearance();
  themes.update(id, { appearance: ap });
  assert.equal(themes.get(id).appearance.ring.radius, 150);
  themes.update(id, { name: 'New' });
  assert.equal(themes.get(id).name, 'New');
  assert.equal(themes.get(id).appearance.ring.radius, 150, 'renaming does not touch the appearance');
  themes.delete(id);
  assert.equal(themes.list().length, 0);
  assert.throws(() => themes.get(id), /not found/);
});

test('export embeds images, import into another store restores them', () => {
  const a = setup();
  const ref = a.assets.importBuffer(PNG, '.png');
  const ap = customAppearance();
  ap.slots[4].image = ref;
  const id = a.themes.create('With image', ap);
  const exported = JSON.parse(JSON.stringify(a.themes.exportTheme(id)));
  assert.equal(exported.format, 'quickring-theme');
  assert.ok(exported.assets[ref]);

  const b = setup();
  const newId = b.themes.importTheme(exported);
  const t = b.themes.get(newId);
  assert.equal(t.name, 'With image');
  assert.equal(t.appearance.slots[4].image, ref);
  assert.ok(b.assets.exists(ref));
});

test('importing a theme with an existing name gets a unique name', () => {
  const { themes } = setup();
  const id = themes.create('Dark', createDefaultAppearance());
  const data = themes.exportTheme(id);
  themes.importTheme(data);
  themes.importTheme(data);
  assert.deepEqual(themes.list().map((t) => t.name).sort(), ['Dark', 'Dark (2)', 'Dark (3)']);
});

test('invalid themes are rejected, corrupted values are normalized', () => {
  const { themes } = setup();
  assert.throws(() => themes.importTheme({ format: 'nope' }), /is not a QuickRing theme/);
  assert.throws(() => themes.importTheme(null), /is not a QuickRing theme/);
  assert.throws(() => themes.create('   ', createDefaultAppearance()), /empty/);
  const id = themes.importTheme({ format: 'quickring-theme', name: '<b>X</b>', appearance: { hub: { size: -5, background: 'nope' }, slots: [{ size: 9999 }] } });
  const t = themes.get(id);
  assert.equal(t.name, 'bX/b', 'angle brackets removed from the name');
  assert.equal(t.appearance.hub.size, 32);
  assert.equal(t.appearance.slots[0].size, 180);
  assert.equal(t.appearance.slots.length, 8);
  assert.throws(() => themes.get('../../etc'), /Invalid theme identifier/);
});

test('corrupted theme file is skipped in the list', () => {
  const { themes } = setup();
  themes.create('Good', createDefaultAppearance());
  fs.writeFileSync(path.join(themes.dir, 'broken-1234.json'), '{oops');
  assert.deepEqual(themes.list().map((t) => t.name), ['Good']);
});
