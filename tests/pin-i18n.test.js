import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyHubPress, moveHintText, MOVE_METHODS } from '../src/core/controls/moveGesture.js';
import { createDefaultConfig, normalizeConfig } from '../src/core/storage/configSchema.js';
import { createTranslator, placeholdersOf, retranslateDefaultSlots } from '../src/core/i18n/translator.js';
import en from '../src/core/i18n/en.js';
import ru from '../src/core/i18n/ru.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pinned = { pinned: true, moveMethod: 'middle', moveModifier: 'alt' };

test('defaults: pinned, move with the mouse wheel, English', () => {
  const c = createDefaultConfig();
  assert.equal(c.controls.pinned, true);
  assert.equal(c.controls.moveMethod, 'middle');
  assert.equal(c.general.language, 'en');
});

test('old configs without the new fields are migrated with defaults; invalid values are corrected', () => {
  const old = createDefaultConfig();
  delete old.controls.pinned; delete old.controls.moveMethod; delete old.controls.moveModifier; delete old.general.language;
  const n = normalizeConfig(old);
  const cfg = n.config || n;
  assert.equal(cfg.controls.pinned, true);
  assert.equal(cfg.controls.moveMethod, 'middle');
  assert.equal(cfg.general.language, 'en');
  const bad = createDefaultConfig();
  bad.controls.moveMethod = 'telepathy'; bad.general.language = 'xx';
  const b = normalizeConfig(bad); const bc = b.config || b;
  assert.ok(MOVE_METHODS.includes(bc.controls.moveMethod));
  assert.ok(['en', 'ru'].includes(bc.general.language));
});

test('middle drag moves the hub; left drag while pinned does not', () => {
  assert.equal(classifyHubPress({ button: 1 }, pinned).canMove, true);
  assert.equal(classifyHubPress({ button: 0 }, pinned).canMove, false);
  assert.equal(classifyHubPress({ button: 0 }, pinned).clickOnRelease, true);
  assert.equal(classifyHubPress({ button: 0 }, { ...pinned, pinned: false }).canMove, true);
});

test('other methods: middle ignored, right/left/modifier/longpress behave as chosen', () => {
  assert.equal(classifyHubPress({ button: 1 }, { ...pinned, moveMethod: 'left' }), null);
  assert.equal(classifyHubPress({ button: 0 }, { ...pinned, moveMethod: 'left' }).canMove, true);
  assert.equal(classifyHubPress({ button: 0 }, { ...pinned, moveMethod: 'left' }).clickOnRelease, true); // a short click still opens the ring
  assert.equal(classifyHubPress({ button: 2 }, { ...pinned, moveMethod: 'right' }).canMove, true);
  assert.equal(classifyHubPress({ button: 2 }, pinned), null);
  const mod = { ...pinned, moveMethod: 'modifier' };
  assert.equal(classifyHubPress({ button: 0, altKey: true }, mod).canMove, true);
  assert.equal(classifyHubPress({ button: 0 }, mod).canMove, false);
  assert.equal(classifyHubPress({ button: 0 }, { ...pinned, moveMethod: 'longpress' }).longPress, true);
});

test('move hints match the method', () => {
  assert.equal(moveHintText(pinned), 'Hold the mouse wheel to move');
  assert.match(moveHintText({ moveMethod: 'modifier', moveModifier: 'ctrl' }), /Ctrl/);
});

test('i18n: en and ru have identical keys and placeholders, no empty values', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ru).sort());
  for (const k of Object.keys(en)) {
    assert.ok(ru[k] && ru[k].trim(), `empty translation: ${k}`);
    assert.deepEqual(placeholdersOf(ru[k]), placeholdersOf(k), `placeholders differ: ${k}`);
  }
});

test('i18n: translation, templates, fallback to English', () => {
  const tr = createTranslator({ ru }, 'ru');
  assert.equal(tr.t('Save'), ru.Save);
  assert.equal(tr.t('Clear slot 3?'), ru['Clear slot {n}?'].replace('{n}', '3'));
  assert.equal(tr.t('Some brand-new untranslated text'), 'Some brand-new untranslated text');
  tr.setLanguage('en');
  assert.equal(tr.t('Save'), 'Save');
  tr.setLanguage('zz');
  assert.equal(tr.language, 'en');
});

test('i18n: default slots follow the language, user slots are untouched', () => {
  const slots = [{ name: 'Notepad', label: 'Notepad', defaultText: true }, { name: 'Notepad', label: 'Notepad' }];
  const r = retranslateDefaultSlots(slots, 'en', 'ru');
  assert.notEqual(r[0].name, 'Notepad');
  assert.equal(r[1].name, 'Notepad');
  assert.equal(retranslateDefaultSlots(r, 'ru', 'en')[0].name, 'Notepad');
});

test('no Cyrillic outside the dictionaries in user-facing source', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const bad = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|html|css)$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`) && /[А-Яа-яЁё]/.test(fs.readFileSync(p, 'utf8').replace(/Русский/g, ''))) bad.push(p);
  } };
  walk(root);
  assert.deepEqual(bad.filter((p) => !/translator|diagnostics|settings\/sections/.test(p)), []);
});
