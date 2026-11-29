// 부품(모듈) 상태 계산. 엔진과 무관한 순수 함수 (Unity로 옮길 대상).
// 상태 단계: ok(무색) → light(노랑) → heavy(주황) → critical(빨강) → broken(빨강 + 빨간불)

export function createParts(defs) {
  const parts = {};
  for (const d of defs) parts[d.id] = { id: d.id, label: d.label, max: d.hp, hp: d.hp, fire: 0 };
  return parts;
}

// 체력 비율 → 단계. 라이너 구역 색에도 같은 단계를 쓴다 (O키 투시 화면).
export function levelOf(frac, levels) {
  if (frac <= 0) return 'broken';
  if (frac >= levels.ok) return 'ok';
  if (frac >= levels.light) return 'light';
  if (frac >= levels.heavy) return 'heavy';
  return 'critical';
}

export function partLevel(p, levels) { return levelOf(p.hp / p.max, levels); }

// 부품 체력을 깎는다. 반환: { before, after, broke(이번에 0이 됨), level }
export function damagePart(p, amount, levels) {
  const before = p.hp;
  p.hp = Math.max(0, p.hp - amount);
  return { before, after: p.hp, broke: before > 0 && p.hp === 0, level: partLevel(p, levels) };
}

// 엔진 상태에 따른 최고 속도 배율
export function engineSpeedMult(engine, rules) {
  return rules.engineSpeed[partLevel(engine, rules.levels)];
}

// 화재 한 걸음: 타는 동안 엔진 체력이 깎이고, 시간이 다 되면 꺼진다. 반환: 이번에 꺼졌는지
export function fireStep(engine, dt, rules) {
  if (engine.fire <= 0) return false;
  engine.fire = Math.max(0, engine.fire - dt);
  engine.hp = Math.max(0, engine.hp - rules.fireDps * dt);
  return engine.fire === 0;
}
