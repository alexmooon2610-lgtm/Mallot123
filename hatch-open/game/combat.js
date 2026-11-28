// 탄이 전차에 맞았을 때: 부위·구역을 찾고 logic/ 의 판정 함수로 결과를 낸다.
import * as THREE from 'three';
import { GAME } from '../data/tanks.js';
import { impactAngleDeg, resolveHit, zoneFromLocalNormal, partFromNames, rayHitsBox } from '../logic/armor.js';
import { applyLinerDamage } from '../logic/liner.js';

const nm = new THREE.Matrix3();

// 맞은 메시에서 전차 모델 꼭대기까지 노드 이름을 모은다.
function namesUp(obj, stop) {
  const names = [];
  for (let o = obj; o && o !== stop; o = o.parent) names.push(o.name || '');
  return names;
}

// hit: Three.js 교차 결과, dir: 탄의 진행 방향(월드)
export function resolveTankHit(tank, hit, dir, projectile) {
  const names = namesUp(hit.object, tank.root);
  const { part, side } = partFromNames(names);

  // 맞은 면의 월드 법선
  const n = hit.face.normal.clone().applyMatrix3(nm.getNormalMatrix(hit.object.matrixWorld)).normalize();
  // 구역은 포탑 부위면 포탑 기준, 아니면 차체 기준으로 잰다
  const frame = part === 'turret' || part === 'mantlet' ? tank.turret : tank.root;
  const q = new THREE.Quaternion();
  frame.getWorldQuaternion(q);
  const localN = n.clone().applyQuaternion(q.invert());
  const zone = zoneFromLocalNormal(localN);
  const angleDeg = impactAngleDeg(dir, n);

  const out = { tank, part, zone, angleDeg, type: projectile.type };

  // 궤도·관측창: 부위 고장 (탄은 여기서 멈추고 라이너 피해 없음, 0.0.1 단순화)
  if (part === 'track') {
    tank.tracks[side] = false;
    return { ...out, result: 'module', module: side === 'L' ? '왼쪽 궤도 끊어짐' : '오른쪽 궤도 끊어짐' };
  }
  if (part === 'vision') {
    tank.vision = false;
    return { ...out, result: 'module', module: '관측창 파손' };
  }

  // 바퀴·서스펜션: 그쪽 궤도가 끊어지고, 탄은 계속 차체 장갑 판정 (관통하면 피해 줄어듦)
  let gearNote = null;
  if (part === 'gear') {
    tank.tracks[side] = false;
    gearNote = side === 'L' ? '왼쪽 주행장치 파손, 궤도 끊어짐' : '오른쪽 주행장치 파손, 궤도 끊어짐';
  }

  const a = tank.data.armor;
  const thickness = part === 'mantlet' ? a.mantlet : part === 'turret' ? a.turret[zone] : a.hull[zone];
  const shooter = projectile.owner.data.gun;
  const r = resolveHit({
    thickness, angleDeg, penetration: projectile.shell.pen, caliber: shooter.caliber, rules: GAME,
  });
  const res = { ...out, thickness, effective: r.effective, pen: projectile.shell.pen, result: r.result, module: gearNote };

  if (r.result === 'pen') {
    // 0.1.1: 뚫고 들어간 탄이 지나간 판정 상자 (엔진·조준기·무전기). 피해 효과는 기획 결정 전이라 기록만 함
    const inside = tank.internalHits(hit.point, dir, 4, rayHitsBox);
    if (inside.length) res.internal = inside;
    const linerZone = part === 'mantlet' ? 'front' : zone;
    const base = projectile.shell.damage * (part === 'gear' ? GAME.gearDamageMult : 1);
    const d = applyLinerDamage(tank.liner, linerZone, base, GAME.vulnerabilityStep);
    Object.assign(res, { damage: d.damage, remaining: d.remaining, mult: d.mult, linerZone });
    if (d.whiteFlag) { tank.raiseWhiteFlag(); res.whiteFlag = true; }
  }
  return res;
}
