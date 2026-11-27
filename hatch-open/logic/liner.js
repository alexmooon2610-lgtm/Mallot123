// 라이너 체력. 순수 함수 (엔진과 분리).
// 규칙 (기획 메모): 구역별 체력, 0이 되면 백기. 같은 구역을 다시 맞으면 취약화.

export const ZONES = ['front', 'side', 'rear', 'top'];

export function createLiner(perZone) {
  const liner = { max: perZone, zones: {}, hits: {}, whiteFlag: false };
  for (const z of ZONES) {
    liner.zones[z] = perZone;
    liner.hits[z] = 0;
  }
  return liner;
}

// 관통한 탄의 피해를 넣는다. 반환: 실제 피해, 남은 체력, 백기 여부.
export function applyLinerDamage(liner, zone, baseDamage, vulnerabilityStep) {
  const mult = 1 + vulnerabilityStep * liner.hits[zone];
  const damage = Math.round(baseDamage * mult);
  liner.zones[zone] = Math.max(0, liner.zones[zone] - damage);
  liner.hits[zone] += 1;
  if (liner.zones[zone] === 0) liner.whiteFlag = true;
  return { damage, remaining: liner.zones[zone], whiteFlag: liner.whiteFlag, mult };
}
