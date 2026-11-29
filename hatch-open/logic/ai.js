// 적 인공지능의 판단 계산. 엔진과 무관한 순수 함수 (Unity로 옮길 대상).
// 기준: 프로젝트 문서 "인공지능 행동 규범" 1장 (파악 → 조준 → 사격).

const DEG = Math.PI / 180;

// 각도를 −π~π로
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// 앞 = −Z 규칙에서, (dx, dz) 방향을 바라보는 Y 회전값
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// 표적이 나에게 보여주는 쪽. localX/localZ = 표적 기준 좌표에서 "나"의 위치 (앞 = −Z)
export function facingOf(localX, localZ) {
  const a = Math.abs(Math.atan2(localX, -localZ)); // 0 = 정면, π = 후면
  if (a < 45 * DEG) return 'front';
  if (a > 135 * DEG) return 'rear';
  return 'side';
}

// 1절 파악: 알아보는 정도(0~1)를 한 걸음 진행. 1에 닿으면 "발견".
// visible: 0~1 (시선이 얼마나 트였나), 안 보이면 천천히 줄어듦
export function spotStep(spot, { visible, dist, moving, fired, alert, dt }, L) {
  if (visible <= 0 || dist > L.sightRange) return Math.max(0, spot - dt * 0.25);
  const sec = L.spotSecAt100 * (0.5 + dist / 200); // 멀수록 오래 걸림
  let rate = visible / sec;
  if (moving) rate *= L.movingFactor;
  if (fired) rate *= L.firedFactor;
  if (alert) rate *= L.alertFactor;
  return Math.min(1, spot + rate * dt);
}

// 나무가 시선을 가리는 정도. trees: [{x, z, r, h}], 선분 a→b (월드)
export function treeVisibility(a, b, trees, coverPerTree) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  let v = 1;
  for (const t of trees) {
    const u = ((t.x - a.x) * dx + (t.z - a.z) * dz) / len2;
    if (u <= 0.02 || u >= 0.98) continue; // 바로 옆 나무(내가 숨은 나무 포함)는 가끔 틈이 있음 → 끝 2%는 무시
    const px = a.x + dx * u - t.x, pz = a.z + dz * u - t.z;
    if (px * px + pz * pz > t.r * t.r) continue;
    const y = a.y + (b.y - a.y) * u;
    if (y > t.h) continue; // 나무 위로 지나감
    v *= coverPerTree;
    if (v < 0.05) return 0;
  }
  return v;
}

// 2절 조준: 지금 보이는 쪽에서 어디를 쏠지 고른다.
// 우선: 포탑(승무원이 있음, 반격을 막음) → 차체 → 못 뚫으면 궤도 (규범 2절 라: 발을 묶는다)
export function chooseAimPart({ hullFacing, turretFacing, armor, pen, margin }) {
  const tTh = armor.turret[turretFacing] * margin;
  const hTh = armor.hull[hullFacing] * margin;
  if (pen > tTh) return { part: 'turret', zone: turretFacing };
  if (pen > hTh) return { part: 'hull', zone: hullFacing };
  return { part: 'track', zone: hullFacing };
}

// 3절 사격: 날아가는 시간만큼 앞(움직임)과 위(낙차)를 겨눈다.
export function leadPoint(target, vel, dist, muzzleVel, skill, g = 9.81) {
  const t = dist / muzzleVel;
  return {
    x: target.x + vel.x * t * skill,
    y: target.y + vel.y * t * skill + 0.5 * g * t * t,
    z: target.z + vel.z * t * skill,
  };
}

// 조준 오차(도): 오래 겨눌수록 줄어든다
export function spreadDeg(aimSec, L) {
  return L.spreadMinDeg + (L.spreadStartDeg - L.spreadMinDeg) * Math.exp(-Math.max(0, aimSec) / L.settleSec);
}

// 차체를 원하는 방향으로: 조향(−1~1, + = 왼쪽)과 가속 페달 배율
export function steerToward(yaw, wantYaw) {
  const d = wrapAngle(wantYaw - yaw);
  const steer = Math.max(-1, Math.min(1, d * 2));
  const a = Math.abs(d);
  const pedal = a < 0.4 ? 1 : a < 1.1 ? 0.45 : 0; // 많이 틀어졌으면 제자리에서 먼저 돈다
  return { steer, pedal, diff: d };
}

// 사격해도 되는가 (규범: 보지 못한 적은 쏘지 않는다)
export function mayFire({ spotted, visibleNow, ready, speed, alignDeg, aimSec, clear }, L) {
  return spotted && visibleNow && ready && Math.abs(speed) < 1.0 && alignDeg < L.fireAlignDeg && aimSec >= L.reactionSec && clear;
}
