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

// ---------- 0.1.0 적 인공지능 판단 ----------
import { facingOf, spotStep, treeVisibility, chooseAimPart, leadPoint, spreadDeg, steerToward, mayFire, yawTo } from '../logic/ai.js';
import { AI_LEVELS } from '../data/ai.js';
import { TANKS } from '../data/tanks.js';
const AIL = AI_LEVELS.basic;

test('인공지능: 보이는 쪽 판별 (앞 = −Z)', () => {
  assert.equal(facingOf(0, -10), 'front');
  assert.equal(facingOf(10, 0), 'side');
  assert.equal(facingOf(0, 10), 'rear');
});

test('인공지능 파악: 안 보이면 알아보지 못하고, 움직이는 표적은 더 빨리 알아봄', () => {
  assert.equal(spotStep(0, { visible: 0, dist: 100, dt: 1 }, AIL), 0);
  assert.equal(spotStep(0, { visible: 1, dist: 1000, dt: 1 }, AIL), 0); // 시야 밖
  const still = spotStep(0, { visible: 1, dist: 150, moving: false, dt: 0.5 }, AIL);
  const moving = spotStep(0, { visible: 1, dist: 150, moving: true, dt: 0.5 }, AIL);
  assert.ok(still > 0 && moving > still);
});

test('인공지능 파악: 사이에 나무가 있으면 가려짐, 건너편 끝 나무는 무시', () => {
  const a = { x: 0, y: 2.5, z: 0 }, b = { x: 0, y: 2.5, z: -100 };
  const tree = { x: 0, z: -50, r: 2, h: 10 };
  near(treeVisibility(a, b, [tree], 0.35), 0.35);
  near(treeVisibility(a, b, [{ x: 10, z: -50, r: 2, h: 10 }], 0.35), 1);
  assert.equal(treeVisibility(a, b, [tree, { ...tree, z: -40 }, { ...tree, z: -60 }], 0.35), 0);
});

test('인공지능 조준: T-34 철갑탄으로 4호 정면 → 포탑(차체 80mm는 못 뚫음), 측면 → 포탑', () => {
  const pz = TANKS.pz4g.armor, pen = TANKS.t34_1942.gun.shells.AP.pen;
  assert.deepEqual(chooseAimPart({ hullFacing: 'front', turretFacing: 'front', armor: pz, pen, margin: AIL.armorMargin }), { part: 'turret', zone: 'front' });
  const thick = { hull: { front: 200, side: 200 }, turret: { front: 200, side: 200 } };
  assert.equal(chooseAimPart({ hullFacing: 'front', turretFacing: 'front', armor: thick, pen, margin: 1 }).part, 'track');
});

test('인공지능 사격: 낙차만큼 위를, 움직이는 만큼 앞을 겨눔', () => {
  const p = leadPoint({ x: 0, y: 1, z: -660 }, { x: 10, y: 0, z: 0 }, 660, 660, 1);
  near(p.y, 1 + 0.5 * 9.81, 0.001); // 1초 비행
  near(p.x, 10);
});

test('인공지능 사격: 오래 겨눌수록 오차가 줄고, 보지 못한 적은 쏘지 않음', () => {
  assert.ok(spreadDeg(0, AIL) > spreadDeg(5, AIL));
  near(spreadDeg(1e6, AIL), AIL.spreadMinDeg);
  const ok = { spotted: true, visibleNow: true, ready: true, speed: 0, alignDeg: 0.1, aimSec: 2, clear: true };
  assert.equal(mayFire(ok, AIL), true);
  assert.equal(mayFire({ ...ok, visibleNow: false }, AIL), false);
  assert.equal(mayFire({ ...ok, speed: 5 }, AIL), false);    // 달리면서는 쏘지 않음
  assert.equal(mayFire({ ...ok, clear: false }, AIL), false); // 사선에 건물·아군
});

test('인공지능 조향: 옆을 보면 제자리에서 먼저 돎', () => {
  const s = steerToward(0, yawTo(-10, 0)); // 왼쪽(−X)으로 가고 싶음
  assert.ok(s.steer > 0 && s.pedal === 0);
  assert.equal(steerToward(0, 0).pedal, 1);
});

// ---------- 0.1.1 내부 판정 상자 ----------
import { rayHitsBox } from '../logic/armor.js';
test('내부 판정 상자: 지나가면 맞음, 비껴가거나 짧으면 안 맞음', () => {
  const half = { x: 0.5, y: 0.4, z: 0.6 };
  assert.equal(rayHitsBox({ x: -3, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, half, 4), true);
  assert.equal(rayHitsBox({ x: -3, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, half, 4), false); // 위로 비껴감
  assert.equal(rayHitsBox({ x: -3, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, half, 2), false); // 닿기 전에 멈춤
  assert.equal(rayHitsBox({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, half, 0.1), true);  // 안에서 출발
});

// ---------- 0.2.0 부품 체력 ----------
import { createParts, levelOf, damagePart, engineSpeedMult, fireStep } from '../logic/parts.js';
import { PARTS, PART_RULES } from '../data/parts.js';

test('부품: 체력 비율에 따라 무색 → 노랑 → 주황 → 빨강 → 파손', () => {
  const L = PART_RULES.levels;
  assert.equal(levelOf(1, L), 'ok');
  assert.equal(levelOf(0.6, L), 'light');
  assert.equal(levelOf(0.3, L), 'heavy');
  assert.equal(levelOf(0.1, L), 'critical');
  assert.equal(levelOf(0, L), 'broken');
});

test('부품: 철갑탄 두 발이면 엔진 파손, 파손되면 못 달림', () => {
  const parts = createParts(PARTS);
  const e = parts.engine;
  const d1 = damagePart(e, PART_RULES.damage.AP, PART_RULES.levels);
  assert.equal(d1.broke, false);
  assert.ok(engineSpeedMult(e, PART_RULES) < 1 && engineSpeedMult(e, PART_RULES) > 0);
  const d2 = damagePart(e, PART_RULES.damage.AP, PART_RULES.levels);
  assert.equal(d2.broke, true);
  assert.equal(engineSpeedMult(e, PART_RULES), 0);
});

test('부품: 엔진 화재는 시간이 지나면 꺼지고, 타는 동안 엔진 체력이 깎임', () => {
  const e = createParts(PARTS).engine;
  e.fire = 2;
  assert.equal(fireStep(e, 1, PART_RULES), false);
  near(e.hp, 100 - PART_RULES.fireDps);
  assert.equal(fireStep(e, 1.5, PART_RULES), true);
  assert.equal(e.fire, 0);
});

test('부위 판정: 포신을 맞으면 포신', () => {
  assert.equal(partFromNames(['gun_barrel', 'gun', 'turret']).part, 'barrel');
  assert.equal(partFromNames(['mantlet', 'gun', 'turret']).part, 'mantlet');
});

// ---------- 0.3.0 지도·길찾기 ----------
import { RIVER_PLAIN } from '../data/maps/riverplain.js';
import { buildMapModel } from '../logic/mapgen.js';
import { buildNavGrid, findPath, lineFree } from '../logic/pathfind.js';
const MAP = buildMapModel(RIVER_PLAIN);
const NAV = buildNavGrid(MAP);

test('지도: 도로·철도가 강을 건너는 곳마다 다리, 철도는 마을을 지나지 않음', () => {
  assert.ok(MAP.bridges.length >= 4);
  assert.ok(MAP.bridges.some((b) => b.kind === 'rail'));
  for (const h of MAP.houses) assert.ok(MAP.railDist(h.x, h.z) > 6, '집이 철도 위에 있음');
  for (const h of MAP.houses) assert.ok(!MAP.waterAt(h.x, h.z), '집이 물 위에 있음');
});

test('지도: 다리 위는 물이 아님, 강 한가운데는 물', () => {
  for (const b of MAP.bridges) assert.equal(MAP.waterAt(b.x, b.z), false);
  const p = MAP.river.pts[10];
  assert.equal(MAP.waterAt(p.x, p.z), MAP.onBridge(p.x, p.z) ? false : true);
});

test('길찾기: 출발 지역끼리 길이 있고, 강을 건널 때는 다리를 지남', () => {
  const a = MAP.spawns.ally[0], e = MAP.spawns.enemy[0];
  const path = findPath(NAV, a, e);
  assert.ok(path && path.length >= 1);
  // 경로의 모든 구간이 막힌 칸을 지나지 않음
  let prev = path[0];
  for (const q of path.slice(1)) { assert.ok(lineFree(NAV, prev, q)); prev = q; }
  // 직선으로는 강을 건너지만 경로 점 중 하나는 다리 근처
  assert.ok(path.some((q) => MAP.bridges.some((b) => Math.hypot(q.x - b.x, q.z - b.z) < b.halfLen + 15)));
});

test('길찾기: 강 한가운데를 찍으면 가까운 땅으로 바꿔서 찾음', () => {
  const p = MAP.river.pts[6];
  const path = findPath(NAV, MAP.spawns.enemy[0], p);
  assert.ok(path);
  const last = path[path.length - 1];
  assert.equal(MAP.waterAt(last.x, last.z), false);
});
