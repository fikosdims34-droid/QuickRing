import test from 'node:test';
import assert from 'node:assert/strict';
import { rankApps, normalize, switchLayout, translit, queryVariants } from '../src/core/apps/appMatch.js';

const apps = [
  { id: '1', name: 'Google Chrome' }, { id: '2', name: 'Notepad', keywords: ['notepad.exe'] }, { id: '3', name: 'Mozilla Firefox' },
  { id: '4', name: 'Visual Studio Code' }, { id: '5', name: 'Telegram' }, { id: '6', name: 'Uninstall Telegram' }, { id: '7', name: 'Calculator' },
  { id: '8', name: 'Task Manager' }, { id: '9', name: 'Spotify' }, { id: '10', name: 'Discord' },
];
const top = (q) => (rankApps(apps, q, 1)[0] || {}).name;

test('app search: names, prefixes, words and initials', () => {
  assert.equal(top('chrome'), 'Google Chrome');
  assert.equal(top('goo'), 'Google Chrome');
  assert.equal(top('code'), 'Visual Studio Code');
  assert.equal(top('vsc'), 'Visual Studio Code');
  assert.equal(top('task man'), 'Task Manager');
  assert.equal(top('NOTEPAD'), 'Notepad');
});

test('app search: Russian names, transliteration and wrong keyboard layout', () => {
  assert.equal(top('блокнот'), 'Notepad');
  assert.equal(top('калькулятор'), 'Calculator');
  assert.equal(top('хром'), 'Google Chrome');
  assert.equal(top('телеграм'), 'Telegram');
  assert.equal(top('дискорд'), 'Discord');
  assert.equal(top('ьщяшддф'), 'Mozilla Firefox');
  assert.equal(switchLayout('ьщяшддф'), 'mozilla');
  assert.equal(translit('Хром'), 'hrom');
});

test('app search: typos, junk entries go last, empty query gives nothing', () => {
  assert.equal(top('spotfy'), 'Spotify');
  assert.equal(top('telegarm'), 'Telegram');
  const r = rankApps(apps, 'telegram', 5).map((x) => x.name);
  assert.equal(r[0], 'Telegram');
  assert.ok(r.indexOf('Uninstall Telegram') > r.indexOf('Telegram'));
  assert.deepEqual(rankApps(apps, '   '), []);
  assert.deepEqual(rankApps(apps, 'zzzzqqq'), []);
  assert.ok(queryVariants('Блокнот').includes('notepad'));
  assert.equal(normalize('  Ёлка—Test  '), 'елка test');
});
