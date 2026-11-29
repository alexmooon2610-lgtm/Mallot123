// 바퀴·궤도 굴리기 계산. 순수 함수 (엔진과 분리).
// 규칙은 프로젝트 문서 "전차 바퀴·궤도 굴리기 규약" (전차공장 → 코드제작부)을 따른다.

// 좌우 궤도의 땅에 대한 속도 (m/s).
// speed: 차체 앞으로 속도, turnVel: 선회 각속도 (rad/s, + = 왼쪽, 즉 위에서 보아 반시계), spacing: 좌우 궤도 간격 B
// 규약의 ω(+ = 오른쪽)는 −turnVel 이므로 v_L = v − turnVel·B/2, v_R = v + turnVel·B/2
export function trackSpeeds(speed, turnVel, spacing) {
  const h = (turnVel * spacing) / 2;
  return { L: speed - h, R: speed + h };
}

// 닫힌 경로(점 목록)의 누적 길이표
export function pathTable(points) {
  const cum = [0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return { points, cum, length: cum[cum.length - 1] };
}

// 경로 위 거리 t인 점과, 그 구간의 진행 방향 (dY, dZ). t는 길이로 감아서 씀.
export function pointAt(table, t) {
  const { points, cum, length } = table;
  let s = ((t % length) + length) % length;
  // 이분 탐색
  let lo = 0, hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid - 1;
  }
  const a = points[lo], b = points[(lo + 1) % points.length];
  const seg = cum[lo + 1] - cum[lo] || 1;
  const f = (s - cum[lo]) / seg;
  return {
    x: a[0] + (b[0] - a[0]) * f,
    y: a[1] + (b[1] - a[1]) * f,
    z: a[2] + (b[2] - a[2]) * f,
    dY: b[1] - a[1],
    dZ: b[2] - a[2],
  };
}

// 혼 k의 경로 위 거리
export function hornT(k, phase, loopLength, count, shift) {
  return ((k + phase) * loopLength) / count + shift;
}
