import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { VpnSwitch, isListening, createHappWindowGuard } from '../src/main/services/vpnSwitch.js';
import { AiService } from '../src/main/services/aiService.js';

const logger = { info() {}, warn() {}, error() {} };
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Stands in for Happ: opens and closes a local port on its links, with a delay like the real program. */
async function fakeHapp({ on = false, delay = 60, broken = false } = {}) {
  const links = [];
  const spare = net.createServer();
  await new Promise((r) => { spare.listen(0, '127.0.0.1', r); });
  const { port } = spare.address();
  await new Promise((r) => { spare.close(r); });
  let server = null;
  const set = async (want) => {
    if (want && !server) { server = net.createServer((c) => { c.on('error', () => {}); }); const s = server; await new Promise((r) => { s.listen(port, '127.0.0.1', r); }); }
    if (!want && server) { const s = server; server = null; await new Promise((r) => { s.close(r); }); }
  };
  if (on) await set(true);
  const shell = { openExternal: async (url) => { links.push(url.replace('happ://', '')); if (!broken) setTimeout(() => set(url === 'happ://connect'), delay); } };
  return { shell, links, proxy: `socks5://127.0.0.1:${port}`, end: async () => { await pause(delay + 20); await set(false); } };
}
const make = (h, extra = {}) => new VpnSwitch({ shell: h.shell, logger, waitMs: 1500, stepMs: 20, guardTailMs: 20, ...extra });

test('VPN: switched on for a request, off afterwards, once', async () => {
  const h = await fakeHapp();
  const v = make(h);
  const probe = () => isListening(h.proxy);
  let told = 0;
  assert.deepEqual(await v.ensure(probe, undefined, () => { told += 1; }), { found: true, started: true });
  assert.deepEqual(await v.ensure(probe, undefined, () => { told += 1; }), { found: true, started: false }); // a follow-up question
  assert.equal(told, 1);
  v.release();
  v.release();
  assert.deepEqual(await v.ensure(probe), { found: true, started: true }); // right after closing: waits for the old port to go
  v.release();
  assert.deepEqual(h.links, ['connect', 'disconnect', 'connect', 'disconnect']);
  await h.end();
});

test('VPN: one that the user switched on is never touched', async () => {
  const h = await fakeHapp({ on: true });
  const v = make(h);
  assert.equal((await v.ensure(() => isListening(h.proxy))).started, false);
  v.release();
  assert.deepEqual(h.links, []);
  await h.end();
});

test('VPN: no answer, no program and Stop', async () => {
  const h = await fakeHapp({ broken: true });
  await assert.rejects(make(h, { waitMs: 100 }).ensure(() => isListening(h.proxy)), (e) => e.code === 'vpn');
  assert.deepEqual(h.links, ['connect', 'disconnect']);
  const none = make({ shell: { openExternal: async () => { throw new Error('no program'); } } });
  await assert.rejects(none.ensure(async () => false), (e) => e.code === 'vpn' && e.detail === 'no program');
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 50);
  await assert.rejects(make(h).ensure(() => isListening(h.proxy), ctl.signal), (e) => e.message === 'aborted');
  assert.deepEqual(h.links.slice(2), ['connect', 'disconnect']);
  await h.end();
});

test('VPN: the service uses it for the cloud only and never sends past it', async () => {
  const h = await fakeHapp();
  const sent = [];
  const answer = (who) => async () => { sent.push(who); return new Response('{"data":[{"id":"m"}]}', { headers: { 'content-type': 'application/json' } }); };
  const cfg = { provider: 'custom', models: {}, customBaseUrl: 'https://ai.example/v1', proxy: h.proxy, vpnAuto: true, webSearch: true };
  const service = new AiService({ configService: { get: () => ({ circleSearch: cfg }) }, logger, dir: '/nonexistent', electron: { net: { fetch: answer('direct'), isOnline: () => true }, session: { fromPartition: () => ({ setProxy: async () => {}, closeAllConnections: async () => {}, fetch: answer('vpn') }) }, safeStorage: { isEncryptionAvailable: () => false }, shell: h.shell } });
  await service.check('custom');
  assert.deepEqual([sent.splice(0), h.links.splice(0)], [['vpn'], ['connect', 'disconnect']]);
  cfg.customBaseUrl = 'http://localhost:11434/v1';
  await service.check('custom');
  assert.deepEqual(h.links, []);
  cfg.proxy = '';
  assert.equal(service.proxy(), 'socks5://127.0.0.1:10808');
  cfg.vpnAuto = false;
  assert.equal(service.proxy(), '');
  await h.end();
});

// Exercise the native guard's decisions without loading Windows DLLs on Linux.
function fakeWindows() {
  let active = 1;
  const windows = new Map([[1, { path: 'C:\\QuickRing.exe', visible: true }]]);
  const calls = [];
  const api = {
    EnumWindows: (fn) => { for (const hwnd of windows.keys()) fn(hwnd); },
    IsWindowVisible: (hwnd) => windows.get(hwnd)?.visible,
    IsIconic: (hwnd) => windows.get(hwnd)?.minimized,
    IsWindow: (hwnd) => windows.has(hwnd),
    GetForegroundWindow: () => active,
    GetWindowThreadProcessId: (hwnd, pid) => { pid[0] = hwnd; },
    OpenProcess: (_, __, pid) => pid,
    CloseHandle: () => {},
    QueryFullProcessImageNameW: (pid, _, buffer, size) => {
      const path = windows.get(pid).path;
      buffer.write(path, 'utf16le'); size[0] = path.length; return 1;
    },
    ShowWindow: (hwnd, mode) => { calls.push([hwnd, mode]); windows.get(hwnd).minimized = true; },
    SetForegroundWindow: (hwnd) => { active = hwnd; },
  };
  return { api, windows, calls, focus: (hwnd) => { active = hwnd; }, active: () => active };
}

test('VPN window guard: only newly visible Happ.exe, restores focus, leaves reopening alone after stop', async () => {
  const w = fakeWindows();
  w.windows.set(2, { path: 'C:\\Apps\\Happ.exe', visible: true });
  w.windows.set(3, { path: 'C:\\Apps\\Happ.exe', visible: false });
  const stop = createHappWindowGuard({ api: w.api, logger, intervalMs: 5 });
  w.windows.get(3).visible = true;
  w.windows.set(4, { path: 'C:\\Other.exe', visible: true, title: 'Happ' });
  w.windows.set(5, { path: 'C:\\Apps\\HAPP.EXE', visible: true });
  w.focus(5);
  await pause(25);
  stop(); stop();
  assert.deepEqual(w.calls, [[3, 7], [5, 7]]);
  assert.equal(w.active(), 1);
  assert.equal(w.windows.get(2).minimized, undefined);
  w.windows.get(5).minimized = false; // later tray/shortcut restore
  w.focus(5);
  await pause(20);
  assert.equal(w.windows.get(5).minimized, false);
  assert.equal(w.active(), 5);
});

test('VPN window guard: stops on native error and has a hard deadline', async () => {
  const w = fakeWindows();
  const stop = createHappWindowGuard({ api: w.api, logger, intervalMs: 5, maxMs: 15 });
  await pause(30);
  w.windows.set(2, { path: 'C:\\Happ.exe', visible: true });
  await pause(15);
  assert.deepEqual(w.calls, []);
  stop();
  const broken = fakeWindows();
  let enumerations = 0;
  broken.api.EnumWindows = () => { if (enumerations++ > 0) throw new Error('native failed'); };
  const finish = createHappWindowGuard({ api: broken.api, logger, intervalMs: 5 });
  await pause(20);
  const count = enumerations;
  await pause(15);
  finish();
  assert.equal(enumerations, count);
});

test('VPN window guard: lifecycle ends on success, failure and cancellation; helper failures do not break links', async () => {
  for (const mode of ['success', 'failure', 'abort', 'guard-start-error', 'guard-stop-error']) {
    const h = await fakeHapp({ broken: mode === 'failure' || mode === 'abort' });
    let running = 0;
    const v = make(h, { waitMs: mode === 'failure' ? 100 : 1500, windowGuard: () => {
      if (mode === 'guard-start-error') throw new Error('DLL unavailable');
      running += 1;
      return () => { running -= 1; if (mode === 'guard-stop-error') throw new Error('native cleanup failed'); };
    } });
    const ctl = new AbortController();
    if (mode === 'abort') setTimeout(() => ctl.abort(), 25);
    if (mode === 'failure' || mode === 'abort') await assert.rejects(v.ensure(() => isListening(h.proxy), ctl.signal));
    else { await v.ensure(() => isListening(h.proxy)); v.release(); }
    await v.closing;
    await pause(35);
    assert.equal(running, 0, mode);
    assert.deepEqual(h.links, ['connect', 'disconnect'], mode);
    await h.end();
  }
});

test('VPN window guard: delayed window is caught after the port answers, without delaying requests', async () => {
  const w = fakeWindows();
  const lifetime = new EventEmitter();
  let on = false;
  const v = new VpnSwitch({
    logger, lifetime, guardTailMs: 90,
    windowGuard: () => createHappWindowGuard({ api: w.api, logger, intervalMs: 5 }),
    shell: { openExternal: async (url) => {
      on = url.endsWith('connect') && !url.endsWith('disconnect');
      setTimeout(() => {
        w.windows.set(3, { path: 'C:\\Apps\\Happ.exe', visible: true });
        w.focus(3);
      }, 30);
    } },
  });
  await v.ensure(async () => on);
  assert.equal(w.windows.has(3), false, 'ensure resolves before the delayed window');
  await pause(55);
  assert.deepEqual(w.calls, [[3, 7]]);
  assert.equal(w.active(), 1);
  v.release(); await v.closing;
  assert.equal(w.calls.length, 1, 'release resolves before delayed raise too');
  await pause(55);
  assert.deepEqual(w.calls, [[3, 7], [3, 7]]);
  await pause(60);
  assert.equal(lifetime.listenerCount('exit'), 0);
  w.windows.get(3).minimized = false;
  await pause(15);
  assert.equal(w.windows.get(3).minimized, false, 'normal reopening after tail');
  v.dispose();
});

test('VPN window guard: one short tail, replaced by the next switch, cleaned up on process exit', async () => {
  const lifetime = new EventEmitter();
  let on = false;
  let running = 0;
  let peak = 0;
  const v = new VpnSwitch({
    logger, lifetime, guardTailMs: 80,
    shell: { openExternal: async (url) => { on = url === 'happ://connect'; } },
    windowGuard: () => { peak = Math.max(peak, ++running); return () => { running -= 1; }; },
  });
  await v.ensure(async () => on);
  assert.equal(running, 1, 'ensure does not wait for cleanup tail');
  v.release(); await v.closing;
  assert.equal(running, 1, 'release does not wait for cleanup tail');
  await v.ensure(async () => on);
  assert.equal(peak, 1, 'never two native guards at once');
  assert.equal(lifetime.listenerCount('exit'), 1);
  lifetime.emit('exit');
  assert.equal(running, 0, 'application process exit stops tail synchronously');
  assert.equal(lifetime.listenerCount('exit'), 0);
  await pause(100);
  assert.equal(running, 0, 'expired tail never restarts');
  v.dispose();
  assert.equal(new VpnSwitch({ shell: {}, logger }).guardTailMs, 3000);
});

test('VPN window guard: errors and cancellation retain a tail; disposal prevents a later finally from restarting it', async () => {
  for (const abort of [false, true]) {
    const lifetime = new EventEmitter();
    let running = 0;
    const ctl = new AbortController();
    const v = new VpnSwitch({
      logger, lifetime, guardTailMs: 80, waitMs: 30, stepMs: 5,
      shell: { openExternal: async () => {} },
      windowGuard: () => { running += 1; return () => { running -= 1; }; },
    });
    if (abort) setTimeout(() => ctl.abort(), 10);
    await assert.rejects(v.ensure(async () => false, ctl.signal));
    await v.closing;
    assert.equal(running, 1, 'Happ may still show after failure/abort');
    await pause(100);
    assert.equal(running, 0);
    assert.equal(lifetime.listenerCount('exit'), 0);
    v.dispose();
  }
  let finishLink;
  let on = false;
  let running = 0;
  const v = new VpnSwitch({
    logger, guardTailMs: 20,
    shell: { openExternal: () => new Promise((r) => { finishLink = () => { on = true; r(); }; }) },
    windowGuard: () => { running += 1; return () => { running -= 1; }; },
  });
  const request = v.ensure(async () => on);
  await pause(0);
  assert.equal(running, 1);
  v.dispose();
  assert.equal(running, 0);
  finishLink(); await request;
  await pause(35);
  assert.equal(running, 0);
});

test('VPN window guard: tail follows user focus, never pulls focus from an unrelated foreground window', async () => {
  const w = fakeWindows();
  w.windows.set(3, { path: 'C:\\Apps\\Happ.exe', visible: false });
  w.windows.set(4, { path: 'C:\\Editor.exe', visible: true });
  const stop = createHappWindowGuard({ api: w.api, logger, intervalMs: 5 });
  w.focus(4); // user switched away from the QuickRing result
  await pause(15);
  w.windows.get(3).visible = true; // background Happ shows without taking focus
  await pause(15);
  assert.equal(w.active(), 4);
  w.windows.get(3).minimized = false;
  w.focus(3); // Happ takes focus later
  await pause(15);
  assert.equal(w.active(), 4, 'return to the user-selected editor, not stale QuickRing');
  stop();
});
