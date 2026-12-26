import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { normalizeProxy } from '../src/core/search/proxy.js';
import { describeFailure } from '../src/core/search/providers.js';
import { findLocalProxy } from '../src/main/services/localProxy.js';
import { AiService } from '../src/main/services/aiService.js';
import { validateIpc } from '../src/core/ipc/validators.js';

test('proxy address: accepted forms and refusals', () => {
  assert.equal(normalizeProxy('  '), '');
  assert.equal(normalizeProxy('127.0.0.1:10808'), 'socks5://127.0.0.1:10808');
  assert.equal(normalizeProxy('HTTP://LocalHost:7890/'), 'http://localhost:7890');
  assert.equal(normalizeProxy('socks4://[::1]:1080'), 'socks4://[::1]:1080');
  for (const bad of ['127.0.0.1', '127.0.0.1:0', '127.0.0.1:70000', 'ftp://a:1', 'socks5://user:pass@a:1', 'a:1,direct://', 'a:1;b:2', 'http://a:1/path']) assert.throws(() => normalizeProxy(bad), undefined, bad);
});

const listen = (server) => new Promise((r) => { server.listen(0, '127.0.0.1', () => r(server.address().port)); });

test('search for the local port: only a SOCKS5 server without a password counts', async () => {
  const mk = (reply) => net.createServer((c) => { c.on('error', () => {}); c.once('data', () => { if (reply) c.write(Buffer.from(reply)); }); });
  const servers = [mk([72, 84]), mk([5, 255]), mk(null), mk([5, 0])];
  const ports = await Promise.all(servers.map(listen));
  assert.equal(await findLocalProxy(ports, 200), `socks5://127.0.0.1:${ports[3]}`);
  assert.equal(await findLocalProxy(ports.slice(0, 3), 200), '');
  servers.forEach((s) => s.close());
});

test('requests use the separate session only when a proxy is set, and it is configured once', async () => {
  const log = [];
  const reply = (who) => async () => { log.push(who); return new Response('{"data":[{"id":"m"}]}', { headers: { 'content-type': 'application/json' } }); };
  const ses = { setProxy: async (c) => log.push(c.proxyRules), closeAllConnections: async () => log.push('closed'), fetch: reply('proxy') };
  const cfg = { provider: 'custom', models: {}, customBaseUrl: 'https://ai.example/v1', proxy: '', webSearch: true };
  const service = new AiService({ configService: { get: () => ({ circleSearch: cfg }) }, logger: { info() {}, warn() {}, error() {} }, dir: '/nonexistent', electron: { net: { fetch: reply('net'), isOnline: () => true }, session: { fromPartition: (name) => { assert.ok(!name.startsWith('persist:')); return ses; } }, safeStorage: { isEncryptionAvailable: () => false }, shell: {} } });
  await service.check('custom');
  assert.deepEqual(log.splice(0), ['net']);
  cfg.proxy = '127.0.0.1:10808';
  await Promise.all([service.check('custom'), service.check('custom')]);
  assert.deepEqual(log.splice(0), ['socks5://127.0.0.1:10808', 'closed', 'proxy', 'proxy']);
  cfg.proxy = 'http://127.0.0.1:7890';
  await service.check('custom');
  assert.deepEqual(log.splice(0), ['http://127.0.0.1:7890', 'closed', 'proxy']);
  ses.fetch = async () => { throw new Error('net::ERR_SOCKS_CONNECTION_FAILED'); };
  await assert.rejects(service.check('custom'), (e) => e.code === 'proxy');
  cfg.proxy = 'broken';
  await assert.rejects(service.check('custom'), (e) => e.code === 'proxy-address');
  assert.deepEqual(log, []); // a failure never falls back to the usual connection
});

test('a refusal by country is not reported as a wrong key', () => {
  assert.equal(describeFailure(403, 'Access denied by security policy.').code, 'region');
  assert.equal(describeFailure(400, 'User location is not supported for the API use.', 'FAILED_PRECONDITION').code, 'region');
  assert.equal(describeFailure(403, 'Forbidden').code, 'key');
  assert.deepEqual(validateIpc('ai:find-proxy'), validateIpc('ai:status'));
});
