// "Circle to Search": gesture rule, selection geometry, privacy mask, AI services (against a local HTTP server that
// speaks the documented formats), key storage, Markdown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { holdTolerance, hubHoldSearch } from '../src/core/controls/moveGesture.js';
import * as sel from '../src/core/search/selection.js';
import { AiError, buildRequest, createSseParser, describeFailure, normalizeBaseUrl, PROVIDER_IDS, PROVIDERS, readModels } from '../src/core/search/providers.js';
import { parseInline, parseMarkdown, safeUrl } from '../src/core/search/markdown.js';
import { plainMath } from '../src/core/search/plainMath.js';
import { AiService } from '../src/main/services/aiService.js';
import { KeyStore } from '../src/main/services/keyStore.js';
import { bitmapInfo, createWindowsScreenCapture } from '../src/platform/windows/screenCapture.js';
import { createDefaultConfig, normalizeConfig } from '../src/core/storage/configSchema.js';
import { validateIpc } from '../src/core/ipc/validators.js';
import ru from '../src/core/i18n/ru.js';

const area = { width: 1920, height: 1080 };
const logger = { info() {}, warn() {}, error() {} };

test('hold gesture: left button only, off when disabled, never steals the Move method', () => {
  const on = { enabled: true };
  assert.equal(hubHoldSearch({ button: 0 }, { moveMethod: 'middle' }, on), 'hold');
  assert.equal(hubHoldSearch({ button: 0 }, { moveMethod: 'middle' }, { enabled: false }), null);
  assert.equal(hubHoldSearch({ button: 1 }, { moveMethod: 'middle' }, on), null);
  assert.equal(hubHoldSearch({ button: 2 }, { moveMethod: 'right' }, on), null);
  assert.equal(hubHoldSearch({ button: 0, altKey: true }, { moveMethod: 'modifier', moveModifier: 'alt' }, on), null);
  assert.equal(hubHoldSearch({ button: 0 }, { moveMethod: 'modifier', moveModifier: 'alt' }, on), 'hold');
  assert.equal(hubHoldSearch({ button: 0 }, { moveMethod: 'longpress' }, on), 'release');
});

test('config: defaults, migration of old files, no key field, services only from the list', () => {
  const old = createDefaultConfig();
  delete old.circleSearch;
  const c = normalizeConfig(old);
  assert.equal(c.circleSearch.enabled, true);
  assert.equal(c.circleSearch.holdMs, 500);
  assert.ok(!/key/i.test(Object.keys(c.circleSearch).join()));
  assert.equal(normalizeConfig({ ...old, circleSearch: { provider: 'evil', holdMs: 1 } }).circleSearch.provider, 'gemini');
  assert.equal(validateIpc('config:update', { path: 'circleSearch.models.gemini', value: 'x' }).value, 'x');
  assert.throws(() => validateIpc('ai:set-key', { provider: 'nope', key: 'x' }));
  assert.throws(() => validateIpc('ai:set-key', { provider: 'openai', key: 'line\nbreak' }));
});

test('selection: handles, move and resize stay on the monitor and do not collapse', () => {
  const r = { x: 100, y: 100, width: 200, height: 100 };
  assert.equal(sel.hitTest(r, { x: 101, y: 99 }), 'nw');
  assert.equal(sel.hitTest(r, { x: 200, y: 150 }), 'move');
  assert.equal(sel.hitTest(r, { x: 500, y: 500 }), null);
  assert.deepEqual(sel.transformRect(r, 'move', -500, 5000, area), { x: 0, y: 980, width: 200, height: 100 });
  assert.deepEqual(sel.transformRect(r, 'se', 50, 20, area), { x: 100, y: 100, width: 250, height: 120 });
  assert.equal(sel.transformRect(r, 'w', 900, 0, area).width, sel.MIN_SELECTION);
  const pts = sel.mapPoints([{ x: 100, y: 100 }, { x: 300, y: 200 }], r, { x: 0, y: 0, width: 100, height: 50 });
  assert.deepEqual(pts, [{ x: 0, y: 0 }, { x: 100, y: 50 }]);
});

test('selection: a very long line stays limited', () => {
  let pts = [];
  for (let i = 0; i < 20000; i += 1) pts = sel.appendPoint(pts, { x: (i * 3) % 1900, y: i % 1000 });
  assert.ok(pts.length <= sel.MAX_POINTS);
});

test('freehand: a stroke through or under a text selects the place around it, a loop stays a loop', () => {
  const line = Array.from({ length: 30 }, (_, i) => ({ x: 100 + i * 10, y: 200 + (i % 2) }));
  const s = sel.finishLasso(line, area);
  assert.equal(s.kind, 'rect');
  assert.ok(s.rect.height >= 28 && s.rect.x === 100 && s.rect.width === 290);
  assert.equal(sel.finishLasso([{ x: 0, y: 0 }, { x: 600, y: 210 }, { x: 300, y: 107 }], area).kind, 'rect');
  assert.equal(sel.finishLasso([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }], area).kind, 'lasso');
  assert.equal(sel.isLargeEnough(sel.finishLasso([{ x: 5, y: 5 }, { x: 7, y: 5 }, { x: 6, y: 6 }], area).rect), false);
});

test('selection from the window is checked and limited to the monitor', () => {
  assert.deepEqual(sel.validateSelection({ kind: 'rect', rect: { x: -50, y: 10.4, width: 150.2, height: 20 } }, area).rect, { x: 0, y: 10, width: 101, height: 21 });
  // the box of a lasso is computed from its points, whatever the window says
  const l = sel.validateSelection({ kind: 'lasso', rect: { x: 0, y: 0, width: 1920, height: 1080 }, points: [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }] }, area);
  assert.deepEqual(l.rect, { x: 10, y: 10, width: 50, height: 50 });
  for (const bad of [null, {}, { kind: 'rect', rect: { x: NaN, y: 0, width: 50, height: 50 } }, { kind: 'rect', rect: { x: 0, y: 0, width: 3, height: 3 } }, { kind: 'lasso', rect: { x: 0, y: 0, width: 9, height: 9 }, points: [{ x: 1, y: 1 }] }]) assert.throws(() => sel.validateSelection(bad, area));
});

test('privacy: pixels outside a freehand outline are erased, a self-crossing line has no holes', () => {
  const W = 60; const H = 60;
  const secret = Buffer.alloc(W * H * 4, 200);
  const circle = [];
  for (let i = 0; i <= 80; i += 1) { const a = (i / 64) * Math.PI * 2; circle.push({ x: 30 + 20 * Math.cos(a), y: 30 + 20 * Math.sin(a) }); } // overlaps itself
  sel.maskOutsidePolygon(secret, W, H, circle, [1, 2, 3, 255]);
  let inside = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const d = Math.hypot(x + 0.5 - 30, y + 0.5 - 30);
    const v = secret[(y * W + x) * 4];
    if (d > 21.5) assert.equal(v, 1, `leak at ${x},${y}`);
    if (d < 18.5) assert.equal(v, 200, `hole at ${x},${y}`);
    if (v === 200) inside += 1;
  }
  assert.ok(Math.abs(inside - Math.PI * 400) < 60);
});

test('picture size and result window position', () => {
  assert.deepEqual(sel.targetSize(3840, 2160, 1568), { width: 1568, height: 882 });
  assert.deepEqual(sel.targetSize(100, 50, 1568), { width: 300, height: 150 });
  assert.deepEqual(sel.targetSize(800, 600, 1568), { width: 800, height: 600 });
  const wa = { x: -1920, y: 0, width: 1920, height: 1040 };
  for (const s of [{ x: -1900, y: 20, width: 100, height: 100 }, { x: -200, y: 900, width: 190, height: 100 }, { x: -1920, y: 0, width: 1920, height: 1040 }]) {
    const p = sel.placeResult(s, { width: 440, height: 640 }, wa);
    assert.ok(p.x >= wa.x && p.y >= wa.y && p.x + p.width <= 0 && p.y + p.height <= 1040, JSON.stringify(p));
  }
  assert.ok(sel.placeResult({ x: -1900, y: 20, width: 100, height: 100 }, { width: 440, height: 640 }, wa).x >= -1800);
});

test('Windows capture: reads exactly the requested rectangle and frees every GDI object', () => {
  const calls = [];
  const fake = {
    GetDC: () => 1, CreateCompatibleDC: () => 2, CreateCompatibleBitmap: () => 3, SelectObject: () => 4,
    BitBlt: (...a) => { calls.push(['BitBlt', ...a]); return 1; },
    GetDIBits: (_dc, _bmp, _s, lines, buf) => { buf.fill(7); return lines; },
    DeleteObject: (o) => calls.push(['DeleteObject', o]), DeleteDC: (o) => calls.push(['DeleteDC', o]), ReleaseDC: (_w, o) => calls.push(['ReleaseDC', o]),
  };
  const r = createWindowsScreenCapture(() => fake).captureRegion({ x: -300, y: 40, width: 5, height: 4 });
  assert.equal(r.pixels.length, 80);
  assert.deepEqual([...r.pixels.subarray(0, 4)], [7, 7, 7, 255]);
  assert.deepEqual(calls[0].slice(1, 9), [2, 0, 0, 5, 4, 1, -300, 40]);
  assert.deepEqual(calls.slice(1).map((c) => c[0]), ['DeleteObject', 'DeleteDC', 'ReleaseDC']);
  calls.length = 0;
  assert.throws(() => createWindowsScreenCapture(() => ({ ...fake, BitBlt: () => 0 })).captureRegion({ x: 0, y: 0, width: 5, height: 4 }));
  assert.equal(calls.length, 3);
  assert.equal(bitmapInfo(5, 4).readInt32LE(8), -4);
});

test('Markdown: structure is kept, HTML stays text, unsafe links are refused', () => {
  const b = parseMarkdown('# T\n**b** <img src=x onerror=alert(1)>\n- a\n  - b\n1. c\n\n|x|y|\n|---|---|\n|1|2|\n\n```js\nlet a;\n```');
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'li', 'li', 'li', 'table', 'pre']);
  assert.equal(b[3].depth, 1);
  assert.ok(b[1].c.some((n) => n.t === 'text' && n.v.includes('<img')));
  assert.equal(parseInline('[x](javascript:alert(1))').some((n) => n.t === 'a'), false);
  assert.equal(safeUrl('file:///c:/x'), '');
  assert.equal(parseInline('see https://a.com/b.').find((n) => n.t === 'a').url, 'https://a.com/b');
  const t0 = Date.now();
  parseMarkdown('*'.repeat(20000) + '['.repeat(20000));
  assert.ok(Date.now() - t0 < 3000);
});

test('formulas in LaTeX become readable, prices and code do not change', () => {
  assert.equal(plainMath('$$x = \\frac{-b \\pm \\sqrt{D}}{2a}$$').trim(), 'x = (-b ± √D)/2a');
  assert.equal(plainMath('$x_1 = \\frac{5+1}{2} = 3$, \\(x^{2} - 5x \\le 0\\)'), 'x₁ = (5+1)/2 = 3, x² - 5x ≤ 0');
  assert.equal(plainMath('$3$ and $2$'), '3 and 2');
  assert.equal(plainMath('from $5 to $10, `$a$`'), 'from $5 to $10, `$a$`');
  assert.equal(plainMath('$\\frac{\\sqrt{x+1}}{x^{n+1}}$'), '(√(x+1))/(xⁿ⁺¹)');
  assert.equal(plainMath('$90^\\circ$'), '90°');
});

test('server address: https anywhere, http only at home', () => {
  assert.equal(normalizeBaseUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(normalizeBaseUrl('http://192.168.1.5:1234/v1'), 'http://192.168.1.5:1234/v1');
  assert.throws(() => normalizeBaseUrl('http://example.com/v1'));
  assert.throws(() => normalizeBaseUrl('http://10.evil.com/v1'));
  assert.throws(() => normalizeBaseUrl('file:///etc/passwd'));
  assert.throws(() => normalizeBaseUrl('https://user:pw@example.com'));
});

test('requests: the picture is sent once, the key never gets into the body or the address', () => {
  const image = { mime: 'image/png', base64: 'UElD' };
  const conversation = [{ role: 'user', text: 'Q1' }, { role: 'assistant', text: 'A1' }, { role: 'user', text: 'Q2' }];
  for (const provider of PROVIDER_IDS) {
    const { url, body } = buildRequest({ provider, base: 'https://h/v1', model: 'm', system: 'S', conversation, image, webSearch: true });
    const s = JSON.stringify(body);
    assert.equal(s.split('UElD').length, 2, provider);
    for (const part of ['Q1', 'A1', 'Q2', 'S']) assert.ok(s.includes(part), `${provider}: ${part}`);
    assert.equal('tools' in body, PROVIDERS[provider].webSearch, provider);
    assert.ok(url.startsWith('https://h/v1/'));
  }
  assert.equal(buildRequest({ provider: 'openai', base: '', model: 'm', system: '', conversation, image }).body.store, false);
});

test('stream parser survives any split and Windows line ends', () => {
  const raw = ': ping\r\n\r\ndata: {"a":"\u043f\u0440\u0438"}\r\n\r\ndata: {"a":2}\n\ndata: [DONE]\n\n';
  for (let n = 1; n < 12; n += 1) {
    const p = createSseParser();
    const out = [];
    for (let i = 0; i < raw.length; i += n) out.push(...p.push(raw.slice(i, i + n)));
    out.push(...p.end());
    assert.deepEqual(out, [{ a: '\u043f\u0440\u0438' }, { a: 2 }], `step ${n}`);
  }
});

test('failures are explained, every text is translated', () => {
  const code = (...a) => describeFailure(...a).code;
  assert.equal(code(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT API_KEY_INVALID'), 'key');
  assert.equal(code(400, 'User location is not supported for the API use.', 'FAILED_PRECONDITION'), 'region');
  assert.equal(code(403, 'Country, region, or territory not supported', 'unsupported_country_region_territory'), 'region');
  assert.equal(code(429, 'You exceeded your current quota, please check your plan and billing details', 'insufficient_quota'), 'credits');
  assert.equal(code(429, 'Rate limited'), 'limit');
  assert.equal(code(404, 'No endpoints found that support image input'), 'vision');
  assert.equal(code(404, 'model not found'), 'model');
  assert.equal(code(529, 'Overloaded'), 'busy');
  for (const c of ['no-key', 'no-model', 'offline', 'unreachable', 'timeout', 'key', 'region', 'credits', 'limit', 'model', 'vision', 'size', 'busy', 'blocked', 'empty', 'other']) assert.ok(ru[new AiError(c).message], c);
});

// ---------- The service against a real HTTP server ----------
const sse = (...events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const STREAMS = {
  gemini: sse({ candidates: [{ content: { parts: [{ text: 'hidden', thought: true }, { text: 'It is ' }] } }] }, { candidates: [{ content: { parts: [{ text: 'a cat' }] }, finishReason: 'STOP', groundingMetadata: { groundingChunks: [{ web: { uri: 'https://cats.org/', title: 'Cats' } }] } }] }),
  openai: sse({ type: 'response.web_search_call.searching' }, { type: 'response.output_text.delta', delta: 'It is ' }, { type: 'response.output_text.delta', delta: 'a cat' }, { type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://cats.org/', title: 'Cats' } }, { type: 'response.completed', response: {} }),
  anthropic: sse({ type: 'message_start' }, { type: 'content_block_start', content_block: { type: 'server_tool_use' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'It is ' } }, { type: 'content_block_delta', delta: { type: 'citations_delta', citation: { url: 'https://cats.org/', title: 'Cats' } } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'a cat' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
  openrouter: `: OPENROUTER PROCESSING\n\n${sse({ choices: [{ delta: { content: 'It is ' } }] }, { choices: [{ delta: { content: 'a cat', annotations: [{ type: 'url_citation', url_citation: { url: 'https://cats.org/', title: 'Cats' } }] }, finish_reason: 'stop' }] })}data: [DONE]\n\n`,
};
STREAMS.custom = STREAMS.openrouter;

async function withServer(handler, fn) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { const r = { url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null }; requests.push(r); handler(r, res, requests.length); });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-ai-'));
  try {
    const config = createDefaultConfig();
    const origin = `http://127.0.0.1:${server.address().port}`;
    config.circleSearch.customBaseUrl = origin;
    config.circleSearch.models.custom = 'llava';
    const service = new AiService({
      configService: { get: () => config }, logger, dir,
      electron: { net: { fetch: globalThis.fetch, isOnline: () => true }, safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'test', encryptString: (s) => Buffer.from([...s].reverse().join('')), decryptString: (b) => [...b.toString()].reverse().join('') }, shell: {} },
    });
    service.base = () => origin; // the formats are tested without leaving this computer
    await fn({ service, config, requests, dir });
  } finally {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const ask = (service, extra = {}) => {
  const events = [];
  return service.ask({ image: { mime: 'image/png', base64: 'UElD' }, conversation: [{ role: 'user', text: 'What?' }], language: 'en', onEvent: (e) => events.push(e), ...extra }).then((r) => ({ ...r, events }));
};

for (const id of PROVIDER_IDS) {
  test(`${id}: streamed answer, sources, key in the header only`, async () => {
    await withServer((r, res) => { res.setHeader('content-type', 'text/event-stream'); res.end(STREAMS[id]); }, async ({ service, config, requests }) => {
      config.circleSearch.provider = id;
      service.setKey(id, 'SECRET-123');
      const r = await ask(service);
      assert.equal(r.text, 'It is a cat');
      assert.equal(r.searchQuery, 'cat');
      assert.deepEqual(r.sources, [{ url: 'https://cats.org/', title: 'Cats' }]);
      assert.equal(r.events.filter((e) => e.text).map((e) => e.text).join(''), 'It is a cat');
      assert.ok(JSON.stringify(requests[0].headers).includes('SECRET-123'));
      assert.ok(!JSON.stringify(requests[0].body).includes('SECRET-123') && !requests[0].url.includes('SECRET-123'));
      assert.ok(!JSON.stringify(service.status()).includes('SECRET'));
    });
  });
}

test('no web search on a free key: the answer comes without it, with a note', async () => {
  await withServer((r, res) => {
    if (r.body.tools) { res.statusCode = 429; res.end(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } })); } else { res.setHeader('content-type', 'text/event-stream'); res.end(STREAMS.gemini); }
  }, async ({ service, requests }) => {
    service.setKey('gemini', 'k');
    const r = await ask(service);
    assert.equal(requests.length, 2);
    assert.match(r.notice, /Web search is not available/);
  });
});

test('wrong key: one request, clear message, the key is hidden in the details', async () => {
  await withServer((r, res) => { res.statusCode = 401; res.end(JSON.stringify({ error: { message: 'Incorrect API key provided: SECRET-123', code: 'invalid_api_key' } })); }, async ({ service, config, requests }) => {
    config.circleSearch.provider = 'openai';
    service.setKey('openai', 'SECRET-123');
    await assert.rejects(ask(service), (e) => e.code === 'key' && e.detail.includes('***') && !e.detail.includes('SECRET'));
    assert.equal(requests.length, 1);
  });
});

test('time-out, stop by the user, dead server, broken stream, no key', async () => {
  await withServer((r, res, n) => {
    if (n <= 2) { res.setHeader('content-type', 'text/event-stream'); res.write(sse({ choices: [{ delta: { content: 'part' } }] })); } else if (n === 3) res.destroy();
    else { res.setHeader('content-type', 'text/event-stream'); res.end(sse({ error: { message: 'Overloaded', code: 529 } })); }
  }, async ({ service, config }) => {
    config.circleSearch.provider = 'custom';
    config.circleSearch.timeoutSeconds = 0.2;
    await assert.rejects(ask(service), (e) => e.code === 'timeout');
    config.circleSearch.timeoutSeconds = 30;
    const ctl = new AbortController();
    const p = ask(service, { signal: ctl.signal, onEvent: (e) => { if (e.text) ctl.abort(); } });
    await assert.rejects(p, (e) => !(e instanceof AiError));
    await assert.rejects(ask(service), (e) => e.code === 'unreachable');
    await assert.rejects(ask(service), (e) => e.code === 'busy');
    config.circleSearch.provider = 'anthropic';
    await assert.rejects(ask(service), (e) => e.code === 'no-key');
  });
});

test('keys: encrypted on disk, bound to the server, memory only without encryption', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-keys-'));
  const crypto = { ok: true, isEncryptionAvailable() { return this.ok; }, getSelectedStorageBackend: () => 'test', encryptString: (s) => Buffer.from(s).map((b) => b ^ 90), decryptString: (b) => Buffer.from(b.map((x) => x ^ 90)).toString() };
  const a = new KeyStore({ dir, crypto, logger });
  assert.equal(a.set('custom', 'TOP-SECRET', 'https://one.example'), true);
  const file = fs.readFileSync(a.file, 'utf8');
  assert.ok(!file.includes('TOP-SECRET') && !file.includes(Buffer.from('TOP-SECRET').toString('base64')));
  const b = new KeyStore({ dir, crypto, logger });
  assert.equal(b.get('custom', 'https://one.example'), 'TOP-SECRET');
  assert.equal(b.get('custom', 'https://two.example'), '');
  b.clear('custom');
  assert.ok(!fs.readFileSync(a.file, 'utf8').includes('custom'));
  crypto.ok = false;
  const c = new KeyStore({ dir, crypto, logger });
  assert.equal(c.set('openai', 'MEM'), false);
  assert.equal(c.get('openai'), 'MEM');
  assert.ok(!fs.readFileSync(a.file, 'utf8').includes('openai'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('model lists: only models that can chat or see', () => {
  assert.deepEqual(readModels('gemini', { models: [{ name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embed', supportedGenerationMethods: ['embedContent'] }] }), ['gemini-helium']);
  assert.deepEqual(readModels('openrouter', { data: [{ id: 'a', architecture: { input_modalities: ['text'] } }, { id: 'b', architecture: { input_modalities: ['text', 'image'] } }] }), ['b']);
  assert.deepEqual(readModels('custom', {}), []);
});

test('architecture: new windows are isolated, keys and network stay in the main process', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  const svc = read('main/services/circleSearch.js');
  assert.match(svc, /contextIsolation: true, nodeIntegration: false, sandbox: true/);
  for (const f of ['renderer/search/search.js', 'renderer/select/select.js', 'preload/searchPreload.cjs', 'preload/selectPreload.cjs', 'preload/translatePreload.cjs', 'renderer/translate/translate.js']) {
    assert.ok(!/fetch\(|XMLHttpRequest|innerHTML|apiKey|setInterval/.test(read(f)), f);
  }
  assert.ok(!/setInterval|writeFile/.test(svc + read('main/services/regionCapture.js') + read('main/services/aiService.js')));
  // every channel of the preloads is served and nothing is served without a preload
  const used = [...(read('preload/searchPreload.cjs') + read('preload/selectPreload.cjs') + read('preload/translatePreload.cjs')).matchAll(/(?:invoke|send)\('([^']+)'/g)].map((m) => m[1]).sort();
  const served = [...svc.matchAll(/ipcMain\.(?:on|handle)\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(used, served);
});

test('holding forgives a shaky hand only when the press cannot move the hub', () => {
  assert.equal(holdTolerance({ canMove: false }, 6), 20);
  assert.equal(holdTolerance({ canMove: false }, 30), 30);
  assert.equal(holdTolerance({ canMove: true }, 6), 6);
});


for (const id of PROVIDER_IDS) {
  test(`${id}: query in the normal paid response is filtered, no extra request, follow-up updates`, async () => {
    const chunk = (text) => id === 'gemini'
      ? { candidates: [{ content: { parts: [{ text }] } }] }
      : id === 'openai' ? { type: 'response.output_text.delta', delta: text }
      : id === 'anthropic' ? { type: 'content_block_delta', delta: { type: 'text_delta', text } }
      : { choices: [{ delta: { content: text } }] };
    await withServer((_r, res, n) => {
      res.setHeader('content-type', 'text/event-stream');
      // Deliberately split opening and closing markers across provider events.
      res.end(sse(...['This is a cat.\n[', '[QR_', 'SEARCH:', n === 1 ? 'cat' : 'kitten', ']', ']'].map(chunk)));
    }, async ({ service, config, requests }) => {
      config.circleSearch.provider = id;
      service.setKey(id, 'SECRET-123');
      for (const query of ['cat', 'kitten']) {
        const r = await ask(service);
        assert.equal(r.text, 'This is a cat.');
        assert.equal(r.events.filter((e) => e.text).map((e) => e.text).join('').trim(), r.text);
        assert.equal(r.searchQuery, query);
        assert.ok(!r.text.includes('QR_SEARCH'));
      }
      assert.equal(requests.length, 2); // two answers, never a query-generation request
    });
  });
}

test('custom non-streaming JSON response also filters query metadata', async () => {
  await withServer((_r, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'A cat.\n[[QR_SEARCH:cat]]' }, finish_reason: 'stop' }] }));
  }, async ({ service, config }) => {
    config.circleSearch.provider = 'custom';
    const r = await ask(service);
    assert.equal(r.text, 'A cat.');
    assert.equal(r.searchQuery, 'cat');
  });
});
