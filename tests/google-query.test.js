import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueryFilter, fallbackQuery, googleSearchUrl, looksSensitive, safeQuery } from '../src/core/search/googleQuery.js';
import { systemPrompt, buildRequest, PROVIDER_IDS } from '../src/core/search/providers.js';

test('Google metadata stays out of streaming and history at every chunk boundary', () => {
  const raw = 'Это **Колизей** в Риме.\n[[QR_SEARCH:Колизей Рим]]';
  for (let step = 1; step <= raw.length; step += 1) {
    const f = createQueryFilter();
    let shown = '';
    for (let i = 0; i < raw.length; i += step) {
      shown += f.push(raw.slice(i, i + step));
      assert.ok(!shown.includes('[['), `step ${step}`);
    }
    const r = f.finish();
    assert.equal(r.text, 'Это **Колизей** в Риме.');
    assert.equal(shown.trim(), r.text);
    assert.equal(r.searchQuery, 'Колизей Рим');
    assert.ok(!JSON.stringify(r).includes('QR_SEARCH'));
  }
});

test('Google metadata: omitted, empty, incomplete, long and ordinary brackets', () => {
  for (const suffix of ['[[', '[[QR_', '[[QR_SEARCH:Colosseum', '[[QR_SEARCH:Colosseum]']) {
    const f = createQueryFilter();
    const shown = f.push('This is a cat.\n' + suffix);
    const r = f.finish();
    assert.ok(!shown.includes('[['));
    assert.equal(r.text, 'This is a cat.');
    assert.equal(r.searchQuery, 'cat');
  }
  const f = createQueryFilter();
  f.push('This is a cat.\n[[QR_SEARCH:]]');
  assert.equal(f.finish().searchQuery, ''); // explicit privacy opt-out must not fall back
  const brackets = createQueryFilter();
  assert.equal(brackets.push('An array [1, 2] and [[ordinary]]'), 'An array [1, 2] and [[ordinary]]');
  assert.equal(brackets.finish().text, 'An array [1, 2] and [[ordinary]]');
  assert.equal(fallbackQuery('Это **Колизей в Риме**. Длинное объяснение.'), 'Колизей в Риме');
  assert.equal(fallbackQuery('This is a cat. A long description follows.'), 'cat');
  assert.ok([...safeQuery('я'.repeat(300))].length <= 120);
});

test('Google privacy: labelled passwords, keys, cards and secret-looking tokens are not offered', () => {
  for (const s of ['Password: hunter2', 'Token: abcdef', 'PIN: 1234', 'Пароль: котик', 'API key: abc', 'sk-12345678901234567890',
    '4111 1111 1111 1111', '4532-1234-5678-9012', 'AKIA1234567890ABCD',
    'aBcDeFgHiJ1234567890XYZ', '-----BEGIN PRIVATE KEY-----']) {
    assert.equal(looksSensitive(s), true, s);
    assert.equal(safeQuery(s), '', s);
    const f = createQueryFilter();
    f.push(s + '\n[[QR_SEARCH:ordinary text]]');
    assert.equal(f.finish().searchQuery, '', s);
  }
  for (const s of ['Колизей Рим', 'QuickRing 4725', 'RTX 4090', 'iPhone 16 Pro']) assert.equal(safeQuery(s), s);
});

test('Google URL is fixed, encoded, bounded and rejects renderer-style URLs', () => {
  assert.equal(googleSearchUrl('Колизей Рим'), 'https://www.google.com/search?q=%D0%9A%D0%BE%D0%BB%D0%B8%D0%B7%D0%B5%D0%B9%20%D0%A0%D0%B8%D0%BC');
  const url = new URL(googleSearchUrl('cat & dog #1?'));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/search');
  assert.equal(url.searchParams.get('q'), 'cat & dog #1');
  assert.equal(url.searchParams.size, 1);
  for (const s of ['', null, {}, 'https://evil.test/', 'www.evil.test', 'person@example.com']) assert.equal(googleSearchUrl(s), '');
  assert.equal(new URL(googleSearchUrl('a'.repeat(200))).searchParams.get('q').length, 120);
});

test('Every provider gets same-turn metadata instructions without changing conversation', () => {
  const conversation = [{ role: 'user', text: 'What?' }, { role: 'assistant', text: 'A cat.' }, { role: 'user', text: 'And now?' }];
  for (const provider of PROVIDER_IDS) {
    const { body } = buildRequest({ provider, base: 'https://test/v1', model: 'model', system: systemPrompt(), conversation, image: { mime: 'image/png', base64: 'UElD' } });
    assert.ok(JSON.stringify(body).includes('[[QR_SEARCH:'));
    assert.ok(JSON.stringify(body).includes('And now?'));
    assert.ok(!conversation.some((m) => m.text.includes('QR_SEARCH')));
  }
});
