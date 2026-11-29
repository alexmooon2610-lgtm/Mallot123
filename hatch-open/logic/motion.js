// 차체 움직임 계산. 순수 함수 (엔진과 분리).

// 다음 속도 (m/s). 가속 페달을 떼면 관성으로 천천히 서고(coast),
// 반대 방향으로 밟으면 제동(brake)이 걸린다.
// p = { vmax, vrev, accel, brake, coast }
export function stepSpeed(speed, throttle, p, dt) {
  const target = throttle > 0 ? throttle * p.vmax : throttle < 0 ? throttle * p.vrev : 0;
  let rate;
  if (throttle === 0) rate = p.coast;
  else if (Math.abs(speed) > 0.05 && Math.sign(target) !== Math.sign(speed)) rate = p.brake;
  else rate = Math.abs(target) < Math.abs(speed) ? p.coast : p.accel;
  const dv = target - speed;
  return speed + Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
}

// 값(현재 → 목표)을 초당 rate만큼만 바꾼다. 선회 각속도의 관성에 씀.
export function approach(value, target, rate, dt) {
  const d = target - value;
  return value + Math.sign(d) * Math.min(Math.abs(d), rate * dt);
}

// 스프링·감쇠 (차체 출렁임). x: 각도, v: 각속도. k: 단단함, c: 감쇠.
// 반환 [x, v]. 감쇠가 약하면 멈춘 뒤 몇 번 앞뒤로 흔들리다 선다.
export function stepSpring(x, v, target, k, c, dt) {
  const a = -k * (x - target) - c * v;
  const nv = v + a * dt;
  return [x + nv * dt, nv];
}
