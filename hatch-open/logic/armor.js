// 장갑 판정. 순수 함수만 둔다 (Three.js 없이 동작 → Unity C#으로 옮기기 쉽게).
// 벡터는 {x, y, z} 객체.

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.sqrt(dot(a, a));

// 탄이 날아가는 방향(dir)과 맞은 면의 바깥쪽 법선(normal) 사이의 입사각 (도).
// 0° = 면에 수직으로 맞음, 90° = 면을 스치듯 맞음.
export function impactAngleDeg(dir, normal) {
  const c = Math.abs(dot(dir, normal)) / (len(dir) * len(normal));
  return (Math.acos(Math.min(1, Math.max(0, c))) * 180) / Math.PI;
}

// 유효 장갑 = 두께 / cos(입사각). 90°에 가까우면 무한히 커지지 않게 85°에서 자름.
export function effectiveThickness(thickness, angleDeg) {
  const a = (Math.min(angleDeg, 85) * Math.PI) / 180;
  return thickness / Math.cos(a);
}

// 판정 결과: 'ricochet'(도탄) | 'nonpen'(비관통) | 'pen'(관통)
export function resolveHit({ thickness, angleDeg, penetration, caliber, rules }) {
  const effective = effectiveThickness(thickness, angleDeg);
  const overmatch = caliber >= thickness * rules.overmatchRatio;
  if (!overmatch && angleDeg >= rules.ricochetAngle) {
    return { result: 'ricochet', effective };
  }
  return { result: penetration >= effective ? 'pen' : 'nonpen', effective };
}

// 전차 기준 좌표의 법선으로 장갑 구역을 정한다.
// 모델 규칙: 위 = +Y, 앞 = −Z (3D 모델 사양서).
export function zoneFromLocalNormal(n) {
  const l = len(n) || 1;
  const x = n.x / l, y = n.y / l, z = n.z / l;
  if (y > 0.75) return 'top';
  if (Math.abs(z) >= Math.abs(x)) return z < 0 ? 'front' : 'rear';
  return 'side';
}

// 모델 노드 이름으로 부위를 정한다. 이름 규칙은 3D 모델 사양서를 따름.
// names: 맞은 메시에서 위로 올라가며 모은 노드 이름 목록.
export function partFromNames(names) {
  const has = (p) => names.some((n) => n.startsWith(p));
  // 주행장치(바퀴·서스펜션): 궤도 피해 + 관통하면 줄어든 피해 (0.0.10 기획 결정)
  const gear = names.find((n) => /^(road_wheel|roller|sprocket|idler|suspension)_/.test(n) || /^running_gear_[LR]/.test(n));
  if (gear) {
    const sideName = names.find((n) => /^running_gear_[LR]/.test(n)) || gear;
    return { part: 'gear', side: /_L(_|$)/.test(sideName) ? 'L' : 'R' };
  }
  if (has('track_L')) return { part: 'track', side: 'L' };
  if (has('track_R')) return { part: 'track', side: 'R' };
  if (has('vision_')) return { part: 'vision' };
  // 포신 (0.2.0): 맞으면 포신 체력이 깎이고 탄은 거기서 멈춤
  if (names.some((n) => n === 'gun_barrel' || n === 'gun_bore')) return { part: 'barrel' };
  if (has('mantlet')) return { part: 'mantlet' };
  if (has('turret')) return { part: 'turret' };
  return { part: 'hull' };
}

export const PART_LABEL = { gear: '주행장치', track: '궤도', vision: '관측창', barrel: '포신', mantlet: '포방패', turret: '포탑', hull: '차체' };
export const ZONE_LABEL = { front: '전면', side: '측면', rear: '후면', top: '상부' };
export const RESULT_LABEL = { ricochet: '도탄', nonpen: '비관통', pen: '관통' };

// 광선이 상자(중심 원점, 반쪽 크기 half)를 maxDist 안에서 지나는가 (슬랩 방식). 0.1.1: 내부 판정 상자용
export function rayHitsBox(o, d, half, maxDist) {
  let t0 = 0, t1 = maxDist;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-9) {
      if (Math.abs(o[k]) > half[k]) return false;
      continue;
    }
    let a = (-half[k] - o[k]) / d[k], b = (half[k] - o[k]) / d[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

export const INTERNAL_LABEL = { engine: '엔진', sight: '조준기', radio: '무전기' };
