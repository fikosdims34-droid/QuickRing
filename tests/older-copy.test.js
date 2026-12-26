import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSameVersionRunning, parseTaskList, rememberInstance, replaceOlderCopy } from '../src/main/services/olderCopy.js';

test('the running copy is recognised by version and a living process', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-inst-'));
  assert.equal(isSameVersionRunning(dir, '1.1.1'), false); // 1.0.0 and 1.1.0 leave no file
  rememberInstance(dir, '1.1.1', 42);
  assert.equal(isSameVersionRunning(dir, '1.1.1', () => true), true);
  assert.equal(isSameVersionRunning(dir, '1.1.1', () => false), false);
  assert.equal(isSameVersionRunning(dir, '1.2.0', () => true), false);
  fs.rmSync(dir, { recursive: true });
});

test('tasklist output', () => {
  assert.deepEqual(parseTaskList('"QuickRing.exe","216","Console","1","785 632 K"\r\n"QuickRing.exe","376","Console","1","4 K"\r\n'), [216, 376]);
  assert.deepEqual(parseTaskList([...'"QuickRing.exe","216","Console"\n'].join('\0')), [216]);
  assert.deepEqual(parseTaskList('INFO: No tasks are running which match the specified criteria.'), []);
});

test('another version is closed, the own process is not touched', () => {
  let running = [216, 376];
  const killed = [];
  const exec = (name, args) => {
    if (name === 'tasklist.exe') return [...running, 900].map((p) => `"QuickRing.exe","${p}","Console","1","1 K"`).join('\r\n');
    killed.push(...args.filter((a) => /^\d+$/.test(a)).map(Number));
    running = [];
    return '';
  };
  assert.equal(replaceOlderCopy({ exeName: 'QuickRing.exe', pid: 900, lock: () => running.length === 0, exec, wait: () => {} }), true);
  assert.deepEqual(killed, [216, 376]);
  assert.equal(replaceOlderCopy({ exeName: 'QuickRing.exe', lock: () => false, exec: () => '', wait: () => {} }), false);
});
