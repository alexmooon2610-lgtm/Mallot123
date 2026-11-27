// 포탑·포 회전. 순수 함수 (엔진과 분리).

// 남은 각(diff)을 향해 각속도(vel)를 부드럽게 바꾼다.
// 멈춰야 할 거리 안에 들어오면 미리 감속해서 목표를 지나치지 않게 한다.
export function smoothTurn(vel, diff, maxSpeed, accel, dt) {
  const stopSpeed = Math.sqrt(2 * accel * Math.abs(diff)); // 이 속도면 딱 목표에서 멈춤
  let want = Math.sign(diff) * Math.min(maxSpeed, stopSpeed);
  if (Math.abs(diff) < 0.0005) want = 0; // 아주 작은 떨림 무시
  const dv = want - vel;
  const step = accel * dt;
  return vel + Math.max(-step, Math.min(step, dv));
}
