import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createDefaultConfig, normalizeConfig } from '../src/core/storage/configSchema.js';
import { validateIpc } from '../src/core/ipc/validators.js';
import en from '../src/core/i18n/en.js';
import ru from '../src/core/i18n/ru.js';

// Only Electron's OS boundary is replaced: import the actual services, not source fragments.
const registrations = new Map();
let unavailable = '';
const displays = [
  { id: 1, bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
  { id: 2, bounds: { x: 0, y: -200, width: 2560, height: 1440 }, scaleFactor: 1.5 },
];
globalThis.__qrHotkeyElectron = {
  BrowserWindow: class {}, clipboard: {}, ipcMain: {}, shell: {}, nativeImage: {}, desktopCapturer: {},
  screen: { getAllDisplays: () => displays },
  globalShortcut: {
    register(acc, fn) {
      if (acc === 'invalid') throw new Error('bad accelerator');
      if (acc.toLowerCase() === unavailable.toLowerCase() || registrations.has(acc.toLowerCase())) return false;
      registrations.set(acc.toLowerCase(), fn);
      return true;
    },
    unregister(acc) { registrations.delete(acc.toLowerCase()); },
  },
};
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') return {
      url: 'data:text/javascript,export const { BrowserWindow, clipboard, ipcMain, shell, nativeImage, desktopCapturer, screen, globalShortcut } = globalThis.__qrHotkeyElectron;',
      shortCircuit: true,
    };
    return next(specifier, context);
  },
});
const { CircleSearch } = await import('../src/main/services/circleSearch.js');
const { HotkeyService, HOTKEY_LABELS } = await import('../src/main/services/hotkeyService.js');
const { OverlayController } = await import('../src/main/windows/overlayWindow.js');
hook.deregister();
delete globalThis.__qrHotkeyElectron;
const logger = { warn() {}, error() {} };

function fixture() {
  const cfg = createDefaultConfig();
  const overlay = new OverlayController({ configService: { get: () => cfg }, logger });
  const cs = new CircleSearch({ configService: { get: () => cfg }, overlay, ai: { releaseVpn() {} }, logger });
  cs.install = () => {}; // IPC/window creation is exercised by the Electron smoke test.
  cs.createSelector = (display) => cs.selectors.set({ isDestroyed: () => false, destroy() {} }, display);
  return { cfg, overlay, cs };
}

test('search hotkey: old config gains only the new default; custom and cleared values survive', () => {
  const old = createDefaultConfig();
  delete old.hotkeys.circleSearch;
  old.hotkeys.openSettings = 'Control+Shift+S';
  old.appearance.hub.size = 99;
  const migrated = normalizeConfig(old);
  assert.equal(migrated.hotkeys.circleSearch, 'Control+Alt+F');
  const { circleSearch, ...rest } = migrated.hotkeys;
  assert.deepEqual(rest, old.hotkeys);
  assert.deepEqual(migrated.appearance, old.appearance);
  for (const acc of ['', 'Control+Shift+F']) {
    assert.equal(normalizeConfig({ ...old, hotkeys: { ...old.hotkeys, circleSearch: acc } }).hotkeys.circleSearch, acc);
    assert.equal(validateIpc('config:update', { path: 'hotkeys.circleSearch', value: acc }).value, acc);
  }
  assert.equal(HOTKEY_LABELS.circleSearch, 'Circle to Search');
  assert.equal(en[HOTKEY_LABELS.circleSearch], 'Circle to Search');
  assert.equal(ru[HOTKEY_LABELS.circleSearch], '\u041e\u0431\u0432\u0435\u0441\u0442\u0438 \u0438 \u043d\u0430\u0439\u0442\u0438');
});

test('search hotkey: dispatch, remap, clear, suspend and conflicts use existing registration path', () => {
  let calls = 0;
  const service = new HotkeyService({ logger, handlers: { circleSearch: () => { calls += 1; }, openSettings() {} } });
  assert.equal(service.apply({ circleSearch: 'Control+Alt+F' }).circleSearch.registered, true);
  registrations.get('control+alt+f')();
  assert.equal(calls, 1);
  service.apply({ circleSearch: 'Control+Shift+F' });
  assert.equal(registrations.has('control+alt+f'), false);
  registrations.get('control+shift+f')();
  assert.equal(calls, 2);
  service.setSuspended(true);
  assert.equal(registrations.size, 0);
  service.setSuspended(false);
  assert.equal(service.status.circleSearch.registered, true);
  let status = service.apply({ openSettings: 'Control+Alt+F', circleSearch: 'control+alt+f' });
  assert.equal(status.openSettings.registered, true);
  assert.match(status.circleSearch.error, /Same as/);
  status = service.apply({ circleSearch: 'Control+Alt+F', openSettings: 'control+alt+f' });
  assert.match(status.openSettings.error, /Circle to Search/);
  unavailable = 'Control+Alt+F';
  assert.match(service.apply({ circleSearch: 'Control+Alt+F' }).circleSearch.error, /taken/);
  unavailable = '';
  assert.match(service.apply({ circleSearch: 'invalid' }).circleSearch.error, /Invalid/);
  assert.deepEqual(service.apply({ circleSearch: '' }).circleSearch, { accelerator: '', registered: false, error: '' });
  service.dispose();
  assert.equal(registrations.size, 0);
});

test('search hotkey: opens immediately on all monitors, repeated callbacks preserve selection/capture', () => {
  const { cs } = fixture();
  assert.equal(cs.startFromHotkey(), true);
  assert.deepEqual([...cs.selectors.values()], displays);
  const windows = [...cs.selectors.keys()];
  const session = cs.session;
  for (const phase of ['selecting', 'capturing']) {
    cs.phase = phase;
    for (let i = 0; i < 50; i += 1) assert.equal(cs.startFromHotkey(), false);
    assert.equal(cs.session, session);
    assert.deepEqual([...cs.selectors.keys()], windows);
  }
  cs.close();
});

test('search hotkey: closing restores each overlay hide reason without changing settings', () => {
  for (const mode of ['visible', 'hiddenByUser', 'hiddenByLock', 'temporaryHideUntil']) {
    const { cs, overlay, cfg } = fixture();
    if (mode !== 'visible') overlay[mode] = mode === 'temporaryHideUntil' ? Date.now() + 60000 : true;
    const before = structuredClone(cfg);
    const visibility = overlay.shouldBeVisible();
    const until = overlay.temporaryHideUntil;
    cs.startFromHotkey();
    assert.equal(overlay.shouldBeVisible(), false);
    cs.close();
    assert.equal(overlay.shouldBeVisible(), visibility, mode);
    assert.equal(overlay.temporaryHideUntil, until);
    assert.deepEqual(cfg, before);
  }
});

test('search hotkey: disabled search does nothing; result is restored/focused without wiping or sending', () => {
  const { cs, cfg } = fixture();
  cfg.circleSearch.enabled = false;
  assert.equal(cs.startFromHotkey(), false);
  assert.equal(cs.session, 0);
  let shown = 0; let focused = 0; let restored = 0;
  const result = { isDestroyed: () => false, isMinimized: () => true, restore() { restored += 1; }, show() { shown += 1; }, focus() { focused += 1; }, destroy() {} };
  cs.phase = 'result';
  cs.result = result;
  cs.image = { data: Buffer.from('private picture') };
  cs.conversation = [{ role: 'user', text: 'keep me' }];
  const image = cs.image;
  const conversation = cs.conversation;
  assert.equal(cs.startFromHotkey(), false);
  assert.equal(shown, 0);
  cfg.circleSearch.enabled = true;
  for (let i = 0; i < 20; i += 1) assert.equal(cs.startFromHotkey(), true);
  assert.equal(cs.result, result);
  assert.equal(cs.image, image);
  assert.equal(cs.conversation, conversation);
  assert.equal(cs.session, 0);
  assert.equal(cs.request, null);
  assert.equal(shown, 20);
  assert.equal(focused, 20);
  assert.equal(restored, 20);
  // Explicit Reselect still creates a fresh selection and wipes the previous picture.
  assert.equal(cs.start(), true);
  assert.equal(cs.phase, 'selecting');
  assert.equal(image.data.every((byte) => byte === 0), true);
  cs.close();
});

test('search hotkey: failed selector creation leaves no windows and preserves hidden state', () => {
  const { cs, overlay } = fixture();
  overlay.hiddenByUser = true;
  cs.createSelector = () => { throw new Error('window failed'); };
  assert.equal(cs.startFromHotkey(), false);
  assert.equal(cs.phase, 'idle');
  assert.equal(cs.selectors.size, 0);
  assert.equal(overlay.hiddenBySearch, false);
  assert.equal(overlay.hiddenByUser, true);
});
