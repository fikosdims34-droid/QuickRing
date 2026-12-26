// Furry, Boykisser and Neon Furry: presets, own pictures, compatibility with 1.1.1 configs, window size, pictures on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDefaultConfig, normalizeConfig, normalizeAppearance, MASCOT_SCENES, SCENE_KINDS, SLOT_FINISHES, UI_THEMES } from '../src/core/storage/configSchema.js';
import { listPresets, buildPresetAppearance, applyPresetToConfig } from '../src/core/themes/presets.js';
import { computeHalfExtent, MASCOT_ART } from '../src/core/ring/geometry.js';
import { resolveUiTheme, UI_THEME_LIST } from '../src/core/ui/uiThemes.js';
import { collectAssetRefs } from '../src/core/storage/assetStore.js';
import en from '../src/core/i18n/en.js';
import ru from '../src/core/i18n/ru.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEW_SCENE_KEYS = ['characterImage', 'earImage', 'pawImage', 'characterScale', 'earScale', 'pawScale', 'showEars', 'showPaws', 'ringArt'];

/** A config as 1.1.1 saved it: the scene has none of the new keys. */
function config111(theme) {
  const cfg = theme ? applyPresetToConfig(createDefaultConfig(), theme) : createDefaultConfig();
  const out = JSON.parse(JSON.stringify(cfg));
  for (const k of NEW_SCENE_KEYS) delete out.appearance.scene[k];
  return out;
}

test('mascot themes: three presets with their own scene, slot finish and window look', () => {
  const want = { furry: 'plush', boykisser: 'kitty', neonfurry: 'neonpaw' };
  for (const [key, finish] of Object.entries(want)) {
    const ap = buildPresetAppearance(key);
    assert.equal(ap.scene.kind, key);
    assert.ok(ap.slots.every((s) => s.finish === finish), key);
    assert.equal(ap.scene.characterImage, '', 'built-in pictures by default');
    assert.equal(resolveUiTheme({ general: { uiTheme: 'auto' }, appearance: ap }), key);
    assert.ok(UI_THEME_LIST.some((t) => t.id === key));
  }
  assert.deepEqual(MASCOT_SCENES, ['furry', 'boykisser', 'neonfurry']);
  for (const k of MASCOT_SCENES) { assert.ok(SCENE_KINDS.includes(k)); assert.ok(UI_THEMES.includes(k)); }
  for (const f of ['plush', 'kitty', 'neonpaw']) assert.ok(SLOT_FINISHES.includes(f));
  assert.ok(listPresets().filter((p) => p.preview).every((p) => MASCOT_SCENES.includes(p.key)));
});

test('mascot themes: configs saved by 1.1.1 load unchanged (new keys only get defaults)', () => {
  for (const theme of [null, 'preset:cyberpunk', 'preset:jupiter']) {
    const old = config111(theme);
    const loaded = normalizeConfig(old);
    const back = JSON.parse(JSON.stringify(loaded));
    for (const k of NEW_SCENE_KEYS) delete back.appearance.scene[k];
    assert.deepEqual(back, old, `${theme || 'default'}: every 1.1.1 value is kept`);
    assert.equal(loaded.appearance.scene.characterScale, 1);
    assert.equal(loaded.appearance.scene.showEars, true);
  }
});

test('mascot themes: own pictures are asset references; anything else falls back to the built-in picture', () => {
  const ap = buildPresetAppearance('furry');
  const own = normalizeAppearance({ ...ap, scene: { ...ap.scene, characterImage: 'asset:img-abc.png', earImage: 'C:\\evil.png', pawImage: 'https://x/y.png', characterScale: 9 } });
  assert.equal(own.scene.characterImage, 'asset:img-abc.png');
  assert.equal(own.scene.earImage, '');
  assert.equal(own.scene.pawImage, '');
  assert.equal(own.scene.characterScale, 2, 'sizes are clamped');
  assert.ok([...collectAssetRefs(own)].includes('asset:img-abc.png'), 'theme export embeds the own picture');
});

test('mascot themes: the overlay window grows with the character so ears and paws are never cut', () => {
  for (const key of MASCOT_SCENES) {
    const ap = buildPresetAppearance(key);
    const small = { ...ap, ring: { ...ap.ring, radius: 40 }, slots: ap.slots.map((s) => ({ ...s, size: 24 })) };
    const half = computeHalfExtent(small);
    const m = MASCOT_ART[key];
    assert.ok(half >= ap.hub.size * (m.earTop + m.ear), `${key}: ears fit`);
    const big = computeHalfExtent({ ...small, scene: { ...small.scene, characterScale: 2, earScale: 2 } });
    assert.ok(big >= ap.hub.size * (m.earTop + m.ear * 2) * 2, `${key}: big ears fit`);
    assert.ok(big > half);
    const noEars = computeHalfExtent({ ...small, scene: { ...small.scene, characterScale: 2, earScale: 2, showEars: false, showPaws: false } });
    assert.ok(noEars < big);
  }
});

test('mascot themes: built-in pictures are small flat SVG drawings, the gallery previews small WebP pictures', () => {
  const dir = path.join(root, 'src/renderer/assets/themes');
  let total = 0;
  for (const key of MASCOT_SCENES) {
    for (const part of ['head', 'ear', 'paw']) {
      const file = path.join(dir, `${key}-${part}.svg`);
      assert.ok(fs.existsSync(file), file);
      const svg = fs.readFileSync(file, 'utf8');
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+">/);
      assert.doesNotMatch(svg, /Gradient|<image|<script|filter|href=|opacity|blur/i, `${file}: flat colours only, nothing external`);
      const colours = new Set(svg.match(/#[0-9a-f]{6}/gi).map((c) => c.toLowerCase()));
      assert.ok(colours.size >= 1 && colours.size <= 4, `${file}: ${[...colours]}`);
      assert.ok(!fs.existsSync(path.join(dir, `${key}-${part}.webp`)), 'the old raster art is gone');
      total += svg.length;
    }
    const preview = fs.readFileSync(path.join(dir, `preview-${key}.webp`));
    assert.equal(preview.subarray(8, 12).toString(), 'WEBP');
    total += preview.length;
  }
  assert.ok(total < 400 * 1024, `${total} bytes`);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('src/**/*'), 'electron-builder packs src/, the pictures included');
});

test('mascot themes: flat presets, paws off by default, ear layout in step with themes.css', () => {
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles/themes.css'), 'utf8');
  for (const key of MASCOT_SCENES) {
    const ap = buildPresetAppearance(key);
    assert.equal(ap.scene.showPaws, false, `${key}: paws off`);
    assert.equal(ap.scene.showEars, true);
    assert.ok(ap.slots.every((s) => !s.gradient.enabled && !s.shadow.enabled && !s.glow.enabled), `${key}: flat slots`);
    assert.equal(ap.hub.gradient.enabled, false);
    assert.equal(ap.motion.inactiveOpacity, 1, `${key}: idle slots cover the ring`);
    const m = MASCOT_ART[key];
    const rule = css.match(new RegExp(`\\.mf-rig-${key} \\{([^}]*)\\}`))[1];
    assert.match(rule, new RegExp(`--mf-ear: ${m.ear};`), `${key}: ear size`);
    assert.match(rule, new RegExp(`--mf-ear-y: ${m.earTop};`), `${key}: ear height`);
  }
});

test('mascot themes: an unchanged 1.2.0-1.4.0 mascot preset gets the new look on load, a customised one keeps its values', async () => {
  const { refreshOutdatedPreset } = await import('../src/core/themes/presets.js');
  const old = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/mascot-looks-1.4.0.json'), 'utf8'));
  for (const key of MASCOT_SCENES) {
    const cfg = { ...createDefaultConfig(), activeThemeId: `preset:${key}`, appearance: JSON.parse(JSON.stringify(old[key])) };
    cfg.appearance.slots[2].icon = 'svg:music';
    const fresh = normalizeConfig(refreshOutdatedPreset(cfg));
    assert.deepEqual({ ...fresh.appearance, slots: undefined }, { ...buildPresetAppearance(key), slots: undefined }, `${key}: new look`);
    assert.equal(fresh.appearance.slots[2].icon, 'svg:music', 'slot icons are kept');
    assert.equal(fresh.activeThemeId, `preset:${key}`);
    const custom = JSON.parse(JSON.stringify(cfg));
    custom.appearance.hub.size = 120;
    assert.equal(normalizeConfig(refreshOutdatedPreset(custom)).appearance.hub.size, 120, `${key}: customised look kept`);
    const other = { ...JSON.parse(JSON.stringify(cfg)), activeThemeId: '' };
    assert.equal(refreshOutdatedPreset(other), other, 'no active preset: untouched');
  }
  const current = applyPresetToConfig(createDefaultConfig(), 'preset:furry');
  assert.equal(refreshOutdatedPreset(current), current, 'the new look is left alone');
});

test('mascot themes: every new visible string exists in English and Russian', () => {
  const strings = ['Furry', 'Boykisser', 'Neon Furry', 'Built-in themes', 'Flat button', 'Kitty with ears', 'Thin neon line', 'Character picture', 'Ear picture', 'Paw picture', 'Character size', 'Ear size', 'Paw size', 'Show ears', 'Show paws', 'Decorated ring', 'paw', 'cat', 'fish', 'bone'];
  for (const p of listPresets()) strings.push(p.name, p.description);
  for (const s of strings) {
    assert.ok(Object.hasOwn(en, s), `en: ${s}`);
    assert.ok(Object.hasOwn(ru, s) && ru[s] && ru[s] !== s, `ru: ${s}`);
  }
});
