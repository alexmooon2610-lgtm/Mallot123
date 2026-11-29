// 탄이 전차에 맞았을 때: 부위·구역을 찾고 logic/ 의 판정 함수로 결과를 낸다.
// 0.2.0: 부품 체력 (엔진·궤도·포신·조준기·관측창·무전기). 수치는 data/parts.js (임시)
import * as THREE from 'three';
import { GAME } from '../data/tanks.js';
import { PART_RULES as R } from '../data/parts.js';
import { impactAngleDeg, resolveHit, zoneFromLocalNormal, partFromNames, rayHitsBox } from '../logic/armor.js';
import { applyLinerDamage } from '../logic/liner.js';
import { damagePart } from '../logic/parts.js';

const nm = new THREE.Matrix3();

// 맞은 메시에서 전차 모델 꼭대기까지 노드 이름을 모은다.
function namesUp(obj, stop) {
  const names = [];
  for (let o = obj; o && o !== stop; o = o.parent) names.push(o.name || '');
  return names;
}

// 부품 체력이 깎였을 때 화면에 띄울 문장
function partNote(p, d) {
  if (d.broke) return `${p.label} 파손`;
  return `${p.label} 손상 (체력 ${Math.round(d.after)})`;
}

// 관통한 탄이 지나간 내부 부품 (엔진·조준기·무전기)에 피해. 엔진은 불이 붙을 수 있음
function hitInternals(tank, from, dir, type, notes) {
  const inside = tank.internalHits(from, dir, R.reach, rayHitsBox);
  for (const id of inside) {
    const p = tank.parts[id];
    if (!p || p.hp <= 0) continue;
    const d = damagePart(p, R.damage[type] ?? R.damage.AP, R.levels);
    notes.push(partNote(p, d));
    if (id === 'engine' && p.fire <= 0 && Math.random() < (R.fireChance[type] ?? 0)) {
      p.fire = R.fireSec;
      notes.push('엔진 화재!');
    }
  }
  return inside;
}

// hit: Three.js 교차 결과, dir: 탄의 진행 방향(월드)
export function resolveTankHit(tank, hit, dir, projectile) {
  const names = namesUp(hit.object, tank.root);
  const { part, side } = partFromNames(names);
  const type = projectile.type;

  // 맞은 면의 월드 법선
  const n = hit.face.normal.clone().applyMatrix3(nm.getNormalMatrix(hit.object.matrixWorld)).normalize();
  // 구역은 포탑 부위면 포탑 기준, 아니면 차체 기준으로 잰다
  const frame = part === 'turret' || part === 'mantlet' ? tank.turret : tank.root;
  const q = new THREE.Quaternion();
  frame.getWorldQuaternion(q);
  const localN = n.clone().applyQuaternion(q.invert());
  const zone = zoneFromLocalNormal(localN);
  const angleDeg = impactAngleDeg(dir, n);
  const notes = [];

  const out = { tank, part, zone, angleDeg, type, notes };

  // 궤도: 끊어짐 (탄은 여기서 멈추고 라이너 피해 없음)
  if (part === 'track') {
    tank.breakTrack(side);
    notes.push(side === 'L' ? '왼쪽 궤도 끊어짐' : '오른쪽 궤도 끊어짐');
    return { ...out, result: 'module' };
  }
  // 관측창: 그 관측창이 깨짐 (내 전차면 화면에 금이 감)
  if (part === 'vision') {
    const name = names.find((x) => x.startsWith('vision_'));
    const local = tank.root.worldToLocal(hit.point.clone());
    const first = tank.breakVision(name, local.x < 0 ? 'L' : 'R');
    notes.push(first ? `관측창 깨짐 (${tank.parts.vision.label} 체력 ${Math.round(tank.parts.vision.hp)})` : '이미 깨진 관측창');
    return { ...out, result: 'module' };
  }
  // 포신: 체력이 깎이고 탄은 멈춤. 0이면 발사 불가
  if (part === 'barrel') {
    const p = tank.parts.barrel;
    const d = damagePart(p, R.damage[type] ?? R.damage.AP, R.levels);
    notes.push(d.broke ? '포신 파손, 발사 불가' : partNote(p, d));
    return { ...out, result: 'module' };
  }

  // 바퀴·서스펜션: 그쪽 궤도가 끊어지고, 탄은 계속 차체 장갑 판정 (관통하면 피해 줄어듦)
  if (part === 'gear') {
    tank.breakTrack(side);
    notes.push(side === 'L' ? '왼쪽 주행장치 파손, 궤도 끊어짐' : '오른쪽 주행장치 파손, 궤도 끊어짐');
  }

  const a = tank.data.armor;
  const thickness = part === 'mantlet' ? a.mantlet : part === 'turret' ? a.turret[zone] : a.hull[zone];
  const shooter = projectile.owner.data.gun;
  const r = resolveHit({
    thickness, angleDeg, penetration: projectile.shell.pen, caliber: shooter.caliber, rules: GAME,
  });
  const res = { ...out, thickness, effective: r.effective, pen: projectile.shell.pen, result: r.result };

  if (r.result === 'pen') {
    // 뚫고 들어간 탄이 안으로 R.reach m 지나가며 맞힌 부품 (엔진·조준기·무전기)
    const inside = hitInternals(tank, hit.point, dir, type, notes);
    if (inside.length) res.internal = inside;
    const linerZone = part === 'mantlet' ? 'front' : zone;
    const base = projectile.shell.damage * (part === 'gear' ? GAME.gearDamageMult : 1);
    const d = applyLinerDamage(tank.liner, linerZone, base, GAME.vulnerabilityStep);
    Object.assign(res, { damage: d.damage, remaining: d.remaining, mult: d.mult, linerZone });
    if (d.whiteFlag) { tank.raiseWhiteFlag(); res.whiteFlag = true; }
  }
  return res;
}
