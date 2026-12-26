import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigStore } from '../src/core/storage/configStore.js';
import { AssetStore } from '../src/core/storage/assetStore.js';
import { createDefaultConfig, normalizeConfig, SLOT_COUNT } from '../src/core/storage/configSchema.js';
import { readJsonSync, writeJsonAtomicSync } from '../src/core/storage/atomicFile.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082', 'hex');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qr-store-'));
}

test('first launch creates the folder structure and default config', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  const r = store.load();
  assert.equal(r.created, true);
  assert.equal(r.recovery, null);
  for (const sub of ['config', 'themes', 'assets', 'backups']) assert.ok(fs.statSync(path.join(dir, sub)).isDirectory(), sub);
  assert.deepEqual(readJsonSync(store.paths.configFile), createDefaultConfig());
  assert.equal(r.config.slots.length, SLOT_COUNT);
});

test('saving and reloading restores all settings', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  const cfg = store.load().config;
  cfg.position = { ...cfg.position, placed: true, x: 1234, y: 567, displayId: '42', relX: 0.3, relY: 0.7, rotation: 45 };
  cfg.appearance.hub.size = 99;
  cfg.appearance.slots[3].background = '#123456';
  cfg.slots[2] = { ...cfg.slots[2], actionType: 'url', url: 'https://example.com', label: 'Example' };
  cfg.hotkeys.slot1 = 'Control+Alt+1';
  cfg.animations.speed = 2;
  store.save(cfg);
  const again = new ConfigStore(dir).load();
  assert.equal(again.recovery, null);
  assert.deepEqual(again.config, normalizeConfig(cfg));
  assert.equal(again.config.position.x, 1234);
  assert.equal(again.config.appearance.slots[3].background, '#123456');
  assert.equal(again.config.slots[2].url, 'https://example.com');
});

test('corrupted JSON is restored from the latest backup', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  const cfg = store.load().config;
  cfg.appearance.hub.size = 111;
  store.save(cfg);
  const backup = store.createBackup('manual');
  assert.ok(backup);
  fs.writeFileSync(store.paths.configFile, '{"general": {"mode": "compact"', 'utf8');
  const r = new ConfigStore(dir).load();
  assert.equal(r.recovery.source, 'backup');
  assert.equal(r.recovery.backupFile, backup);
  assert.equal(r.config.appearance.hub.size, 111);
  assert.ok(fs.existsSync(r.recovery.corruptCopy), 'copy of the corrupted file saved');
  assert.equal(fs.readFileSync(r.recovery.corruptCopy, 'utf8'), '{"general": {"mode": "compact"');
  assert.equal(readJsonSync(store.paths.configFile).appearance.hub.size, 111, 'restored config written');
});

test('corrupted JSON without backups — default values', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  store.init();
  fs.writeFileSync(store.paths.configFile, '\u0000\u0001garbage', 'utf8');
  const r = store.load();
  assert.equal(r.recovery.source, 'defaults');
  assert.deepEqual(r.config, createDefaultConfig());
});

test('config root that is not an object (array) is treated as corruption', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  store.init();
  fs.writeFileSync(store.paths.configFile, '[1,2,3]');
  assert.equal(store.load().recovery.source, 'defaults');
});

test('partially invalid config is fixed field by field', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  store.init();
  const bad = createDefaultConfig();
  bad.appearance.hub.size = 'huge';
  bad.appearance.hub.background = 'red';
  bad.appearance.ring.radius = 99999;
  bad.slots = bad.slots.slice(0, 3);
  bad.general.mode = 'turbo';
  bad.unknownField = { evil: true };
  writeJsonAtomicSync(store.paths.configFile, bad);
  const r = store.load();
  assert.equal(r.recovery, null);
  const def = createDefaultConfig();
  assert.equal(r.config.appearance.hub.size, def.appearance.hub.size);
  assert.equal(r.config.appearance.hub.background, def.appearance.hub.background);
  assert.equal(r.config.appearance.ring.radius, 420);
  assert.equal(r.config.slots.length, 8);
  assert.equal(r.config.general.mode, 'normal');
  assert.equal(r.config.unknownField, undefined);
});

test('UTF-8 BOM in the config file does not break loading', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  store.init();
  const cfg = createDefaultConfig();
  cfg.appearance.hub.size = 80;
  fs.writeFileSync(store.paths.configFile, `\uFEFF${JSON.stringify(cfg)}`);
  assert.equal(store.load().config.appearance.hub.size, 80);
});

test('backup rotation keeps no more than backupCount', () => {
  const dir = tmp();
  const store = new ConfigStore(dir, { backupCount: 3 });
  store.load();
  const names = [];
  for (let i = 0; i < 6; i += 1) names.push(store.createBackup('manual'));
  const list = store.listBackups();
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((b) => b.file), names.slice(-3).reverse(), 'the newest ones remain');
});

test('restoring from a backup first backs up the current one', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  const cfg = store.load().config;
  cfg.appearance.hub.size = 70;
  store.save(cfg);
  const b = store.createBackup('manual');
  cfg.appearance.hub.size = 150;
  store.save(cfg);
  const restored = store.restoreBackup(b);
  assert.equal(restored.appearance.hub.size, 70);
  assert.ok(store.listBackups().some((x) => x.reason === 'pre-restore'));
  assert.throws(() => store.restoreBackup('../../etc/passwd'), /Invalid backup name/);
});

test('atomic write leaves no temporary files', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  store.load();
  for (let i = 0; i < 5; i += 1) store.save(createDefaultConfig());
  assert.deepEqual(fs.readdirSync(store.paths.configDir), ['config.json']);
});

test('export and import of settings together with images', () => {
  const dirA = tmp();
  const a = new ConfigStore(dirA);
  const assetsA = new AssetStore(a.paths.assetsDir);
  const cfg = a.load().config;
  const ref = assetsA.importBuffer(PNG, '.png');
  cfg.appearance.slots[1].image = ref;
  cfg.appearance.hub.image = ref;
  a.save(cfg);
  const bundle = JSON.parse(JSON.stringify(a.exportBundle(cfg, assetsA)));
  assert.equal(bundle.format, 'quickring-settings');
  assert.ok(bundle.assets[ref].data.length > 0);

  const dirB = tmp();
  const b = new ConfigStore(dirB);
  const assetsB = new AssetStore(b.paths.assetsDir);
  b.load();
  const imported = b.importBundle(bundle, assetsB);
  assert.equal(imported.appearance.slots[1].image, ref);
  assert.ok(assetsB.exists(ref), 'image unpacked into assets');
  assert.deepEqual(fs.readFileSync(assetsB.resolveRef(ref)), PNG);
  assert.throws(() => b.importBundle({ format: 'other' }, assetsB), /is not a QuickRing settings export/);
});

test('import with a reference to a missing image clears the reference', () => {
  const dir = tmp();
  const store = new ConfigStore(dir);
  const assets = new AssetStore(store.paths.assetsDir);
  const cfg = store.load().config;
  cfg.appearance.slots[0].image = 'asset:img-missing.png';
  const bundle = { format: 'quickring-settings', version: 1, config: cfg, assets: {} };
  assert.equal(store.importBundle(bundle, assets).appearance.slots[0].image, '');
});

test('AssetStore: protection against escaping the folder and format validation', () => {
  const dir = tmp();
  const assets = new AssetStore(path.join(dir, 'assets'));
  assert.equal(assets.resolveName('../config.json'), null);
  assert.equal(assets.resolveName('..'), null);
  assert.equal(assets.resolveRef('asset:../x'), null);
  assert.throws(() => assets.importBuffer(Buffer.from('MZ'), '.exe'), /Unsupported image format/);
  const r1 = assets.importBuffer(PNG, '.png');
  const r2 = assets.importBuffer(PNG, '.PNG');
  assert.equal(r1, r2, 'identical content — one file');
  assert.equal(assets.list().length, 1);
});
