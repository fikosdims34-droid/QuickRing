import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slotAngles, slotPositions, angleStep, computeHalfExtent, clampCenter, resolveCenter, makeStoredPosition, overlayBounds, wrapAngle, findDisplayForPoint } from '../src/core/ring/geometry.js';
import { velocityFromSamples, stepInertia, decayPerMs, projectedTravel, snapRotation, angleDelta, pointerAngle } from '../src/core/ring/inertia.js';
import { createDefaultAppearance } from '../src/core/storage/configSchema.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('8 slots evenly around the circle, first at the top', () => {
  const a = slotAngles({ count: 8, openAngle: 360, startAngle: -90 });
  assert.deepEqual(a, [-90, -45, 0, 45, 90, 135, 180, 225]);
  const p = slotPositions({ count: 8, openAngle: 360, startAngle: -90, radius: 100 });
  near(p[0].x, 0); near(p[0].y, -100);
  near(p[2].x, 100); near(p[2].y, 0);
  for (const q of p) near(Math.hypot(q.x, q.y), 100);
});

test('direction, rotation, partial angle and fixed step', () => {
  assert.deepEqual(slotAngles({ count: 4, openAngle: 360, startAngle: 0, direction: 'ccw' }), [0, -90, -180, -270]);
  assert.deepEqual(slotAngles({ count: 4, openAngle: 360, startAngle: 0, rotation: 30 }), [30, 120, 210, 300]);
  // A 180° arc for 5 slots is centered on the start angle
  assert.deepEqual(slotAngles({ count: 5, openAngle: 180, startAngle: -90 }), [-180, -135, -90, -45, 0]);
  assert.equal(angleStep(5, 180, 0), 45);
  assert.equal(angleStep(8, 360, 20), 20);
  assert.deepEqual(slotAngles({ count: 3, openAngle: 360, startAngle: 0, spacing: 20 }), [-20, 0, 20]);
  assert.deepEqual(slotAngles({ count: 1, openAngle: 360, startAngle: -90 }), [-90]);
});

test('overlay window size fits the ring, slots, labels and effects', () => {
  const ap = createDefaultAppearance();
  const half = computeHalfExtent(ap, { scale: 1 });
  const maxSlot = Math.max(...ap.slots.map((s) => s.size));
  assert.ok(half >= ap.ring.radius + maxSlot / 2, `${half}`);
  const bigger = computeHalfExtent({ ...ap, ring: { ...ap.ring, radius: 200 } }, { scale: 1 });
  assert.ok(bigger > half);
  const compact = computeHalfExtent(ap, { scale: 0.7 });
  assert.ok(compact < half);
  const noFx = computeHalfExtent(ap, { scale: 1, effects: { glow: false, shadow: false } });
  assert.ok(noFx <= half);
  assert.ok(computeHalfExtent({ ...ap, ring: { ...ap.ring, radius: 420, scale: 2.5 } }, { scale: 2.5 }) <= 1200, 'upper limit');
  assert.deepEqual(overlayBounds({ x: 500, y: 400 }, 200), { x: 300, y: 200, width: 400, height: 400 });
});

const displays = [
  { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  { id: 2, workArea: { x: 1920, y: -200, width: 2560, height: 1400 } },
];

test('position clamped to the visible area and multiple monitors', () => {
  assert.deepEqual(clampCenter({ x: -500, y: 500 }, 36, displays), { x: 36, y: 500 });
  assert.deepEqual(clampCenter({ x: 1800, y: 1100 }, 36, displays), { x: 1800, y: 1004 });
  // A point between monitors snaps to the nearest one
  assert.deepEqual(clampCenter({ x: 1900, y: 1100 }, 36, displays), { x: 1956, y: 1100 });
  // A point on the second monitor stays on it
  assert.deepEqual(clampCenter({ x: 3000, y: -150 }, 36, displays), { x: 3000, y: -150 });
  assert.equal(findDisplayForPoint(displays, { x: 5000, y: 100 }).id, 2);
});

test('restoring position after a resolution change (relative coordinates)', () => {
  const stored = makeStoredPosition({ x: 1728, y: 520 }, displays);
  assert.equal(stored.displayId, '1');
  near(stored.relX, 0.9); near(stored.relY, 0.5);
  const changed = [{ id: 1, workArea: { x: 0, y: 0, width: 1280, height: 680 } }, displays[1]];
  const c = resolveCenter(stored, changed, changed[0], 36);
  assert.deepEqual(c, { x: 1152, y: 340 });
});

test('disabled monitor — QuickRing moves to the primary one', () => {
  const stored = makeStoredPosition({ x: 3200, y: 500 }, displays);
  assert.equal(stored.displayId, '2');
  const onlyPrimary = [displays[0]];
  const c = resolveCenter(stored, onlyPrimary, displays[0], 36);
  assert.ok(c.x >= 36 && c.x <= 1884 && c.y >= 36 && c.y <= 1004, JSON.stringify(c));
  const fresh = resolveCenter({ placed: false }, displays, displays[0], 36);
  assert.ok(fresh.x > 1600 && fresh.y === 520, JSON.stringify(fresh));
});

test('angles: normalization and difference across ±180°', () => {
  assert.equal(wrapAngle(190), -170);
  assert.equal(wrapAngle(-190), 170);
  assert.equal(angleDelta(170, -170), 20);
  assert.equal(angleDelta(-170, 170), -20);
  near(pointerAngle(0, 0, 0, 10), 90);
});

test('velocity from motion samples accounts for crossing 180°', () => {
  const samples = [{ t: 0, angle: 170 }, { t: 10, angle: 175 }, { t: 20, angle: -180 }, { t: 30, angle: -175 }];
  near(velocityFromSamples(samples), 15 / 30);
  assert.equal(velocityFromSamples([{ t: 0, angle: 0 }]), 0);
  // Old points outside the window are ignored
  const s2 = [{ t: 0, angle: 0 }, { t: 500, angle: 0 }, { t: 510, angle: 10 }];
  near(velocityFromSamples(s2, 90), 1);
});

test('inertia decays and stops; intensity 0 — instant stop', () => {
  let r = { rotation: 0, velocity: 1, done: false };
  let steps = 0;
  while (!r.done && steps < 10000) { r = stepInertia(r.rotation, r.velocity, 16.667, 0.6); steps += 1; }
  assert.ok(r.done && steps < 1000, `steps=${steps}`);
  const predicted = projectedTravel(1, 0.6);
  assert.ok(Math.abs(r.rotation - predicted) < 1.5, `${r.rotation} vs ${predicted}`);
  const stop = stepInertia(10, 2, 16, 0);
  assert.deepEqual(stop, { rotation: 10, velocity: 0, done: true });
  assert.ok(projectedTravel(1, 0.95) > projectedTravel(1, 0.3), 'higher intensity — longer coast');
  assert.ok(decayPerMs(0.98) < 1 && decayPerMs(0) > 0);
});

test('simulation step is independent of frame rate (60 vs 144 Hz)', () => {
  const run = (dt) => { let r = { rotation: 0, velocity: 0.8, done: false }; while (!r.done) r = stepInertia(r.rotation, r.velocity, dt, 0.7); return r.rotation; };
  assert.ok(Math.abs(run(16.667) - run(6.944)) < 0.6);
});

test('snapping to slots', () => {
  assert.equal(snapRotation(50, 45), 45);
  assert.equal(snapRotation(70, 45), 90);
  assert.equal(snapRotation(-20, 45), -0);
  assert.equal(snapRotation(33, 0), 33);
});
