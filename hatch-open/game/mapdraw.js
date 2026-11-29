// 2D 지도 그리기 (0.3.0): 작전 테이블과 전투 중 지도(M)가 같이 쓴다.
// 종이 위 잉크 그림 느낌: 등고선, 강, 도로(두 줄), 철도(흑백 줄), 다리, 집, 나무 기호.
// 좌표 변환 view = { s: m당 픽셀, ox, oy }: px = ox + (x + W/2)·s, py = oy + (z + H/2)·s (북쪽 = 위)

const INK = '#3a3226';
const PAPER = '#e9e1c8';

// 등고선: 높이 격자에서 마칭 스퀘어로 선분을 뽑는다
function contourSegments(m, cell, levels) {
  const cols = Math.ceil(m.W / cell) + 1, rows = Math.ceil(m.H / cell) + 1;
  const hv = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) hv[j * cols + i] = m.height(-m.W / 2 + i * cell, -m.H / 2 + j * cell);
  const segs = [];
  for (const lv of levels) {
    for (let j = 0; j + 1 < rows; j++) {
      for (let i = 0; i + 1 < cols; i++) {
        const a = hv[j * cols + i], b = hv[j * cols + i + 1], c = hv[(j + 1) * cols + i + 1], d = hv[(j + 1) * cols + i];
        const pts = [];
        const edge = (v1, v2, x1, z1, x2, z2) => {
          if ((v1 < lv) === (v2 < lv)) return;
          const t = (lv - v1) / (v2 - v1);
          pts.push([x1 + (x2 - x1) * t, z1 + (z2 - z1) * t]);
        };
        const x0 = -m.W / 2 + i * cell, z0 = -m.H / 2 + j * cell, x1 = x0 + cell, z1 = z0 + cell;
        edge(a, b, x0, z0, x1, z0); edge(b, c, x1, z0, x1, z1); edge(c, d, x1, z1, x0, z1); edge(d, a, x0, z1, x0, z0);
        if (pts.length >= 2) segs.push([pts[0], pts[1], lv]);
        if (pts.length === 4) segs.push([pts[2], pts[3], lv]);
      }
    }
  }
  return segs;
}

export class MapPainter {
  constructor(model) {
    this.m = model;
    this.cache = new Map();
    this.contours = contourSegments(model, 10, [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36]);
  }

  // 화면 크기에 맞춘 변환
  fit(w, h, pad = 16) {
    const s = Math.min((w - pad * 2) / this.m.W, (h - pad * 2) / this.m.H);
    return { s, ox: (w - this.m.W * s) / 2, oy: (h - this.m.H * s) / 2 };
  }

  toPx(view, x, z) { return [view.ox + (x + this.m.W / 2) * view.s, view.oy + (z + this.m.H / 2) * view.s]; }
  toWorld(view, px, py) { return { x: (px - view.ox) / view.s - this.m.W / 2, z: (py - view.oy) / view.s - this.m.H / 2 }; }

  // 바탕 지도 (크기별로 한 번만 그려 둠)
  base(w, h) {
    const key = `${w}x${h}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const m = this.m, v = this.fit(w, h);
    const P = (x, z) => this.toPx(v, x, z);
    g.fillStyle = '#d9cfb2';
    g.fillRect(0, 0, w, h);
    g.fillStyle = PAPER;
    g.fillRect(v.ox, v.oy, m.W * v.s, m.H * v.s);
    // 종이 결
    let s = 5;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < (w * h) / 60; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(120,100,60,0.05)' : 'rgba(255,255,255,0.08)';
      g.fillRect(v.ox + r() * m.W * v.s, v.oy + r() * m.H * v.s, 1.5, 1.5);
    }
    // 등고선
    g.lineWidth = 1;
    for (const [a, b, lv] of this.contours) {
      g.strokeStyle = lv % 9 === 0 ? 'rgba(130,98,58,0.75)' : 'rgba(150,120,80,0.45)';
      g.beginPath(); g.moveTo(...P(a[0], a[1])); g.lineTo(...P(b[0], b[1])); g.stroke();
    }
    const poly = (pts, width, color, cap = 'round') => {
      g.strokeStyle = color; g.lineWidth = Math.max(1, width); g.lineCap = cap; g.lineJoin = 'round';
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(...P(p.x, p.z)) : g.moveTo(...P(p.x, p.z))));
      g.stroke();
    };
    // 강: 진한 테두리 → 물색
    poly(m.river.pts, m.river.halfW * 2 * v.s + 3, '#4b6470');
    poly(m.river.pts, m.river.halfW * 2 * v.s, '#a9bfc6');
    poly(m.river.pts, m.river.halfW * 0.6 * v.s, 'rgba(255,255,255,0.25)');
    // 도로: 두 줄
    for (const rd of m.roads) poly(rd.pts, rd.halfW * 2 * v.s + 2.5, INK);
    for (const rd of m.roads) poly(rd.pts, rd.halfW * 2 * v.s, '#f1ead6');
    // 철도: 검은 줄 위에 흰 점선
    poly(m.rail.pts, 4, INK, 'butt');
    g.setLineDash([6, 6]);
    poly(m.rail.pts, 2, '#f1ead6', 'butt');
    g.setLineDash([]);
    // 다리
    for (const b of m.bridges) {
      g.save();
      g.translate(...P(b.x, b.z));
      g.rotate(Math.atan2(b.dz, b.dx));
      g.fillStyle = '#f1ead6'; g.strokeStyle = INK; g.lineWidth = 1.5;
      g.fillRect(-b.halfLen * v.s, -b.halfW * v.s, b.halfLen * 2 * v.s, b.halfW * 2 * v.s);
      g.strokeRect(-b.halfLen * v.s, -b.halfW * v.s, b.halfLen * 2 * v.s, b.halfW * 2 * v.s);
      g.restore();
    }
    // 집
    for (const hs of m.houses) {
      const [x, y] = P(hs.x - hs.w / 2, hs.z - hs.d / 2);
      g.fillStyle = '#8b8574'; g.strokeStyle = INK; g.lineWidth = 1;
      g.fillRect(x, y, hs.w * v.s, hs.d * v.s);
      g.strokeRect(x, y, hs.w * v.s, hs.d * v.s);
    }
    // 나무 기호
    g.strokeStyle = '#3f4d30'; g.fillStyle = 'rgba(90,110,70,0.35)'; g.lineWidth = 1;
    const ts = Math.max(2.5, 3 * v.s * 2);
    for (const t of m.trees) {
      const [x, y] = P(t.x, t.z);
      g.beginPath(); g.moveTo(x, y - ts); g.lineTo(x - ts * 0.7, y + ts * 0.5); g.lineTo(x + ts * 0.7, y + ts * 0.5); g.closePath();
      g.fill(); g.stroke();
    }
    // 바위
    g.fillStyle = '#6d675c';
    for (const k of m.rocks) { const [x, y] = P(k.x, k.z); g.beginPath(); g.arc(x, y, Math.max(1.2, k.r * v.s), 0, Math.PI * 2); g.fill(); }
    // 테두리, 제목, 북쪽
    g.strokeStyle = INK; g.lineWidth = 2;
    g.strokeRect(v.ox, v.oy, m.W * v.s, m.H * v.s);
    g.fillStyle = INK;
    g.font = `700 ${Math.max(12, Math.round(w / 40))}px 'Noto Sans KR', sans-serif`;
    g.fillText(m.def.name, v.ox + 10, v.oy + 24);
    const nx = v.ox + m.W * v.s - 26, ny = v.oy + 36;
    g.beginPath(); g.moveTo(nx, ny - 18); g.lineTo(nx - 7, ny); g.lineTo(nx + 7, ny); g.closePath(); g.fill();
    g.font = "700 12px 'Noto Sans KR', sans-serif";
    g.fillText('북', nx - 6, ny + 16);
    const out = { canvas: c, view: v };
    this.cache.set(key, out);
    return out;
  }

  // 말 (전차): team 색 원 + 번호, 방향 표시
  piece(g, view, { x, z, yaw, label, color, selected, dead, small }) {
    const [px, py] = this.toPx(view, x, z);
    const r = small ? 7 : 10;
    g.save();
    g.translate(px, py);
    if (selected) { g.strokeStyle = '#f3d46b'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r + 5, 0, Math.PI * 2); g.stroke(); }
    // 방향 꼬리
    if (yaw !== undefined && !dead) {
      g.strokeStyle = color; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(-Math.sin(yaw) * (r + 8), -Math.cos(yaw) * (r + 8)); g.stroke();
    }
    g.fillStyle = dead ? '#9a958a' : color;
    g.strokeStyle = INK; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.stroke();
    if (label) {
      g.fillStyle = '#fff';
      g.font = `800 ${small ? 9 : 12}px 'Noto Sans KR', sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, 0, 1);
    }
    if (dead) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 0.6, -r * 0.6); g.lineTo(r * 0.6, r * 0.6); g.stroke(); }
    g.restore();
  }

  // 적 표시: 붉은 마름모 (보이는 중이면 진하게, 마지막 위치면 흐리게)
  enemy(g, view, x, z, visible) {
    const [px, py] = this.toPx(view, x, z);
    g.save();
    g.translate(px, py);
    g.globalAlpha = visible ? 1 : 0.45;
    g.fillStyle = '#d62f2f'; g.strokeStyle = INK; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(8, 0); g.lineTo(0, 9); g.lineTo(-8, 0); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }

  // 경로: 출발점 → 길찾기 점들 (점선) + 경유점 동그라미 + 끝점 행동 표시
  route(g, view, start, legs, color, action, facing, wpSelectedIdx = -1) {
    g.save();
    g.strokeStyle = color; g.lineWidth = 2.5; g.setLineDash([7, 5]);
    g.beginPath();
    g.moveTo(...this.toPx(view, start.x, start.z));
    for (const leg of legs) for (const p of leg.path) g.lineTo(...this.toPx(view, p.x, p.z));
    g.stroke();
    g.setLineDash([]);
    legs.forEach((leg, i) => {
      const [px, py] = this.toPx(view, leg.point.x, leg.point.z);
      g.fillStyle = i === wpSelectedIdx ? '#f3d46b' : '#fff';
      g.strokeStyle = color; g.lineWidth = 2;
      g.beginPath(); g.arc(px, py, 5, 0, Math.PI * 2); g.fill(); g.stroke();
    });
    const lastLeg = legs[legs.length - 1];
    if (lastLeg) {
      const [px, py] = this.toPx(view, lastLeg.point.x, lastLeg.point.z);
      // 바라볼 쪽: 부채꼴
      if (facing && action !== 'move') {
        const a = Math.atan2(facing.z - lastLeg.point.z, facing.x - lastLeg.point.x);
        g.fillStyle = action === 'ambush' ? 'rgba(60,90,40,0.28)' : 'rgba(42,91,215,0.2)';
        g.beginPath(); g.moveTo(px, py); g.arc(px, py, 46, a - 0.5, a + 0.5); g.closePath(); g.fill();
      }
      g.font = "800 11px 'Noto Sans KR', sans-serif";
      g.fillStyle = INK;
      g.fillText(action === 'ambush' ? '매복' : action === 'watch' ? '경계' : '도착', px + 8, py - 8);
    }
    g.restore();
  }
}
