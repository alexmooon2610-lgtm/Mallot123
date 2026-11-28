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
  // 바퀴·서스펜션 = 주행장치 (그쪽 궤도 피해)
  assert.deepEqual(partFromNames(['road_wheel_L_3_1', 'road_wheel_L_3', 'running_gear_L']), { part: 'gear', side: 'L' });
  assert.deepEqual(partFromNames(['suspension_R', 'running_gear_R']), { part: 'gear', side: 'R' });
  assert.deepEqual(partFromNames(['sprocket_R_dark', 'sprocket_R', 'running_gear_R']), { part: 'gear', side: 'R' });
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

import { stepSpeed, approach, stepSpring } from '../logic/motion.js';

test('관성: 페달을 떼면 천천히 서고, 반대로 밟으면 더 빨리 선다', () => {
  const p = { vmax: 16, vrev: 5, accel: 3, brake: 6, coast: 1.2 };
  let coast = 10, brake = 10;
  for (let i = 0; i < 60; i++) { coast = stepSpeed(coast, 0, p, 1 / 60); brake = stepSpeed(brake, -1, p, 1 / 60); }
  near(coast, 8.8);   // 1초 동안 1.2 m/s만 줄어듦
  near(brake, 4.0);   // 1초 동안 6 m/s 줄어듦
  let v = 0;
  for (let i = 0; i < 600; i++) v = stepSpeed(v, 1, p, 1 / 60);
  near(v, 16);        // 최고 속도를 넘지 않음
});

test('선회 관성: 각속도가 한 번에 바뀌지 않음', () => {
  near(approach(0, 1, 2, 0.1), 0.2);
  near(approach(0.9, 1, 2, 0.1), 1);
});

test('출렁임: 목표로 가다가 지나쳤다 돌아오고(흔들림), 결국 멈춤', () => {
  let x = 0.05, v = 0, minX = 1;
  for (let i = 0; i < 600; i++) { [x, v] = stepSpring(x, v, 0, 40, 4, 1 / 60); minX = Math.min(minX, x); }
  assert.ok(minX < -0.005, '한 번은 반대쪽으로 넘어가야 함');
  assert.ok(Math.abs(x) < 1e-3 && Math.abs(v) < 1e-2);
});

import { trackSpeeds, pathTable, pointAt, hornT } from '../logic/rolling.js';

test('굴리기: 직진이면 좌우 같고, 왼쪽 선회면 왼쪽 궤도가 느림', () => {
  assert.deepEqual(trackSpeeds(10, 0, 2.4), { L: 10, R: 10 });
  const s = trackSpeeds(0, 0.5, 2.4); // 제자리 왼쪽 선회
  near(s.L, -0.6); near(s.R, 0.6);
});

test('굴리기: 닫힌 경로 위 거리 → 점, 한 바퀴 돌면 제자리', () => {
  const sq = pathTable([[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]); // 둘레 4
  near(sq.length, 4);
  const p = pointAt(sq, 1.5);
  near(p.y, 0.5); near(p.z, 1);
  const q = pointAt(sq, 1.5 + 4 * 3);
  near(q.y, p.y); near(q.z, p.z);
  const r = pointAt(sq, -0.5); // 음수도 감아서
  near(r.y, 0.5); near(r.z, 0);
  near(hornT(0, 0.5, 4, 4, 0), 0.5);
});
