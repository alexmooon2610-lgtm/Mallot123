// 판정 로직 테스트: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { impactAngleDeg, effectiveThickness, resolveHit, zoneFromLocalNormal, partFromNames } from '../logic/armor.js';
import { createLiner, applyLinerDamage } from '../logic/liner.js';
import { smoothTurn } from '../logic/turret.js';
import { GAME } from '../data/tanks.js';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('입사각: 수직으로 맞으면 0°, 45° 면이면 45°', () => {
  near(impactAngleDeg({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }), 0);
  const n = { x: 0, y: Math.SQRT1_2, z: -Math.SQRT1_2 };
  near(impactAngleDeg({ x: 0, y: 0, z: 1 }, n), 45);
});

test('유효 장갑: 80mm를 60°로 맞으면 160mm', () => {
  near(effectiveThickness(80, 60), 160);
  near(effectiveThickness(80, 0), 80);
});

test('판정: 관통 / 비관통 / 도탄', () => {
  const base = { caliber: 75, rules: GAME };
  assert.equal(resolveHit({ ...base, thickness: 45, angleDeg: 0, penetration: 90 }).result, 'pen');
  assert.equal(resolveHit({ ...base, thickness: 45, angleDeg: 60, penetration: 70 }).result, 'nonpen'); // 유효 90mm
  assert.equal(resolveHit({ ...base, thickness: 45, angleDeg: 75, penetration: 200 }).result, 'ricochet');
});

test('판정: 구경이 두께의 3배 이상이면 도탄 없음 (오버매치)', () => {
  const r = resolveHit({ thickness: 20, angleDeg: 80, penetration: 200, caliber: 75, rules: GAME });
  assert.notEqual(r.result, 'ricochet');
});

test('구역: 앞은 −Z, 위는 +Y', () => {
  assert.equal(zoneFromLocalNormal({ x: 0, y: 0.3, z: -0.9 }), 'front');
  assert.equal(zoneFromLocalNormal({ x: 0, y: 0, z: 1 }), 'rear');
  assert.equal(zoneFromLocalNormal({ x: 1, y: 0.2, z: 0.1 }), 'side');
  assert.equal(zoneFromLocalNormal({ x: 0, y: 1, z: 0 }), 'top');
});

test('부위: 노드 이름으로 구분', () => {
  assert.deepEqual(partFromNames(['track_L_1', 'track_L', 'Pz4G']), { part: 'track', side: 'L' });
  assert.equal(partFromNames(['vision_cupola', 'vision_turret', 'turret']).part, 'vision');
  assert.equal(partFromNames(['mantlet', 'gun', 'turret']).part, 'mantlet');
  assert.equal(partFromNames(['turret_body', 'turret']).part, 'turret');
  assert.equal(partFromNames(['hull_upper', 'hull']).part, 'hull');
});

test('라이너: 같은 구역을 다시 맞으면 피해가 커지고, 0이면 백기', () => {
  const l = createLiner(100);
  assert.equal(applyLinerDamage(l, 'side', 40, 0.5).damage, 40);
  assert.equal(applyLinerDamage(l, 'side', 40, 0.5).damage, 60);
  const r = applyLinerDamage(l, 'side', 40, 0.5);
  assert.equal(r.remaining, 0);
  assert.equal(r.whiteFlag, true);
  assert.equal(l.zones.front, 100);
});

test('포탑 선회: 최고 속도를 넘지 않고, 가속은 부드럽고, 목표에서 지나치지 않고 멈춤', () => {
  const D = Math.PI / 180, max = 14 * D, acc = 18 * D, dt = 1 / 60;
  let yaw = 0, vel = 0, maxSeen = 0, maxJump = 0;
  const target = 90 * D;
  for (let i = 0; i < 60 * 12; i++) {
    const nv = smoothTurn(vel, target - yaw, max, acc, dt);
    maxJump = Math.max(maxJump, Math.abs(nv - vel));
    vel = nv; yaw += vel * dt;
    maxSeen = Math.max(maxSeen, Math.abs(vel));
  }
  assert.ok(maxSeen <= max + 1e-9);
  assert.ok(maxJump <= acc * dt + 1e-9);
  assert.ok(Math.abs(yaw - target) < 0.2 * D, `멈춘 위치 ${yaw / D}°`);
  assert.ok(Math.abs(vel) < 0.5 * D);
});
