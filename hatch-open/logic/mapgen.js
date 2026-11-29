// 지도 데이터(data/maps/*.js) → 월드 좌표의 지도 모델. 엔진과 무관한 순수 계산 (Unity로 옮길 대상).
// 3D 전장, 작전 테이블 그림, 길찾기 격자가 모두 이 모델 하나를 쓴다.

const RIVER_BED = 1.6; // 강바닥 깊이 m (물은 0.5 m 아래)

function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// 점 P와 선분 AB 사이 거리, 선분 위 비율 t
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return { d: Math.sqrt(qx * qx + qz * qz), t };
}

export function polyDist(px, pz, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const r = segDist(px, pz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
    if (r.d < best) best = r.d;
  }
  return best;
}

// 두 선분의 교점 (없으면 null)
function segCross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, s = { x: d.x - c.x, z: d.z - c.z };
  const den = r.x * s.z - r.z * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
  const u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + r.x * t, z: a.z + r.z * t };
}

export function buildMapModel(def) {
  const W = def.width, H = def.height;
  const toWorld = ([u, v]) => ({ x: (u - 0.5) * W, z: (v - 0.5) * H });
  const m = { def, W, H, toWorld };

  m.river = { pts: def.river.path.map(toWorld), halfW: def.river.width / 2 };
  m.roads = def.roads.map((r) => ({ name: r.name, pts: r.path.map(toWorld), halfW: r.width / 2 }));
  m.rail = { pts: def.railway.path.map(toWorld), halfW: def.railway.width / 2 };

  // 다리: 도로·철도가 강을 건너는 곳마다
  m.bridges = [];
  const lines = [...m.roads.map((r) => ({ ...r, kind: 'road' })), { ...m.rail, kind: 'rail' }];
  for (const ln of lines) {
    for (let i = 0; i + 1 < ln.pts.length; i++) {
      const a = ln.pts[i], b = ln.pts[i + 1];
      for (let j = 0; j + 1 < m.river.pts.length; j++) {
        const c = m.river.pts[j], d = m.river.pts[j + 1];
        const p = segCross(a, b, c, d);
        if (!p) continue;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
        const rl = Math.hypot(d.x - c.x, d.z - c.z);
        const sin = Math.abs(dx * (d.z - c.z) / rl - dz * (d.x - c.x) / rl);
        m.bridges.push({
          x: p.x, z: p.z, dx, dz, kind: ln.kind,
          halfLen: Math.min(120, m.river.halfW / Math.max(0.3, sin) + 10),
          halfW: Math.max(4.5, ln.halfW + 1),
        });
      }
    }
  }

  // 언덕 높이 (가우스 봉우리 합) + 아주 약한 굴곡
  const hills = def.hills.map(([u, v, r, h]) => ({ ...toWorld([u, v]), r, h }));
  m.hills = hills;
  m.height = (x, z) => {
    let y = 0;
    for (const k of hills) {
      const dx = x - k.x, dz = z - k.z;
      y += k.h * Math.exp(-(dx * dx + dz * dz) / (2 * k.r * k.r));
    }
    y += 0.6 * Math.sin(x * 0.011 + 1.3) * Math.sin(z * 0.008 + 0.4);
    // 강가는 평평하게 내려가고, 강바닥은 움푹 (다리 위는 평평)
    const rd = polyDist(x, z, m.river.pts);
    if (rd < m.river.halfW + 30) y *= Math.max(0, (rd - m.river.halfW) / 30);
    if (rd < m.river.halfW + 4 && !m.onBridge(x, z)) y = -RIVER_BED * Math.min(1, (m.river.halfW + 4 - rd) / 8);
    return y;
  };
  m.waterLevel = -0.5;

  m.riverDist = (x, z) => polyDist(x, z, m.river.pts);
  m.onBridge = (x, z, pad = 0) => m.bridges.some((b) => {
    const rx = x - b.x, rz = z - b.z;
    const along = rx * b.dx + rz * b.dz, across = -rx * b.dz + rz * b.dx;
    return Math.abs(along) <= b.halfLen && Math.abs(across) <= b.halfW + pad;
  });
  m.waterAt = (x, z) => m.riverDist(x, z) < m.river.halfW && !m.onBridge(x, z);
  m.roadDist = (x, z) => Math.min(...m.roads.map((r) => polyDist(x, z, r.pts) - r.halfW));
  m.railDist = (x, z) => polyDist(x, z, m.rail.pts) - m.rail.halfW;

  // 마을 집
  const T = def.town;
  const tc = toWorld(T.center), trx = T.radius[0] * W, trz = T.radius[1] * H;
  const sx = T.streetsU.map((u) => (u - 0.5) * W), sz = T.streetsV.map((v) => (v - 0.5) * H);
  const r = rng(4242);
  m.houses = [];
  const step = 21;
  for (let x = tc.x - trx; x <= tc.x + trx; x += step) {
    for (let z = tc.z - trz; z <= tc.z + trz; z += step) {
      const jx = x + (r() - 0.5) * 4, jz = z + (r() - 0.5) * 4;
      const e = ((jx - tc.x) / trx) ** 2 + ((jz - tc.z) / trz) ** 2;
      if (e > 1 - r() * 0.25) continue;           // 가장자리는 듬성듬성
      if (r() < 0.22) continue;                    // 마당·빈터
      const w = T.houses.size[0] + r() * (T.houses.size[1] - T.houses.size[0]);
      const d = T.houses.size[0] + r() * (T.houses.size[1] - T.houses.size[0]);
      const half = Math.max(w, d) / 2 + 1;
      if (sx.some((s) => Math.abs(jx - s) < T.streetWidth / 2 + half)) continue;
      if (sz.some((s) => Math.abs(jz - s) < T.streetWidth / 2 + half)) continue;
      if (m.roadDist(jx, jz) < half || m.railDist(jx, jz) < half + 6 || m.riverDist(jx, jz) < m.river.halfW + half + 8) continue;
      const hh = T.houses.height[0] + r() * (T.houses.height[1] - T.houses.height[0]);
      m.houses.push({ x: jx, z: jz, w, d, h: hh });
    }
  }

  const houseHit = (x, z, pad) => m.houses.some((h) => Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(z - h.z) < h.d / 2 + pad);

  // 숲 나무
  m.trees = [];
  const rt = rng(777);
  for (const [u, v, rad, n] of def.forests) {
    const c = toWorld([u, v]);
    let placed = 0;
    for (let i = 0; i < n * 3 && placed < n; i++) {
      const a = rt() * Math.PI * 2, d = Math.sqrt(rt()) * rad;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d * 1.2;
      if (m.riverDist(x, z) < m.river.halfW + 4 || m.roadDist(x, z) < 2 || m.railDist(x, z) < 3 || houseHit(x, z, 2)) continue;
      const s = 0.8 + rt() * 0.5;
      m.trees.push({ x, z, s, r: 2.4 * s, h: 9 * s });
      placed++;
    }
  }

  // 바위
  m.rocks = [];
  const rr = rng(1313);
  for (let i = 0; i < def.rocks * 4 && m.rocks.length < def.rocks; i++) {
    const x = (rr() - 0.5) * (W - 80), z = (rr() - 0.5) * (H - 80);
    const rad = 1.5 + rr() * 2.2;
    if (m.riverDist(x, z) < m.river.halfW + 10 || m.roadDist(x, z) < 4 || m.railDist(x, z) < 5 || houseHit(x, z, 6)) continue;
    m.rocks.push({ x, z, r: rad });
  }

  // 출발 위치·적 작전
  const sp = (s, team) => {
    const c = toWorld(s.center), f = toWorld(s.facing);
    const yaw = Math.atan2(-(f.x - c.x), -(f.z - c.z));
    const out = [];
    // 두 줄 세 대씩: 앞줄 가운데가 1호차(지휘차)
    const rows = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]];
    for (const [i, j] of rows) {
      const lx = i * s.spread, lz = j * s.spread;
      out.push({ x: c.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z: c.z - lx * Math.sin(yaw) + lz * Math.cos(yaw), yaw, team });
    }
    return out;
  };
  m.spawns = { ally: sp(def.spawns.ally, 'ally'), enemy: sp(def.spawns.enemy, 'enemy') };
  m.enemyPlan = def.enemyPlan.map((p) => ({
    command: !!p.command,
    points: p.points.map(toWorld),
    action: p.action,
    facing: p.facing ? toWorld(p.facing) : null,
  }));

  // 막힌 곳인가 (물, 집, 바위, 지도 밖). r = 전차 반지름
  m.blockedAt = (x, z, r = 0) => {
    if (Math.abs(x) > W / 2 - 6 - r || Math.abs(z) > H / 2 - 6 - r) return true;
    if (m.riverDist(x, z) < m.river.halfW + r && !m.onBridge(x, z)) return true;
    if (houseHit(x, z, r)) return true;
    return m.rocks.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r + r) ** 2);
  };
  return m;
}
