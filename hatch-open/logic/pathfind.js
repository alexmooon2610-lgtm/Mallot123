// 길찾기: 지도를 격자로 나눠 막힌 칸(강·집·바위)을 피해 A*로 길을 찾는다. 엔진과 무관한 순수 계산.
// 작전 테이블의 경로 그리기와 인공지능의 이동이 같이 쓴다.

export function buildNavGrid(model, cell = 5, clearance = 3.4) {
  const cols = Math.ceil(model.W / cell), rows = Math.ceil(model.H / cell);
  const ox = -model.W / 2, oz = -model.H / 2;
  const blocked = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = ox + (i + 0.5) * cell, z = oz + (j + 0.5) * cell;
      if (model.blockedAt(x, z, clearance)) blocked[j * cols + i] = 1;
    }
  }
  return { cell, cols, rows, ox, oz, blocked };
}

export const cellOf = (g, x, z) => [Math.floor((x - g.ox) / g.cell), Math.floor((z - g.oz) / g.cell)];
export const centerOf = (g, i, j) => ({ x: g.ox + (i + 0.5) * g.cell, z: g.oz + (j + 0.5) * g.cell });
const free = (g, i, j) => i >= 0 && j >= 0 && i < g.cols && j < g.rows && !g.blocked[j * g.cols + i];

// 가장 가까운 빈 칸 (막힌 곳을 찍었을 때)
export function nearestFree(g, i, j, maxR = 8) {
  if (free(g, i, j)) return [i, j];
  for (let r = 1; r <= maxR; r++) {
    let best = null, bd = Infinity;
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(g, i + di, j + dj)) continue;
        const d = di * di + dj * dj;
        if (d < bd) { bd = d; best = [i + di, j + dj]; }
      }
    }
    if (best) return best;
  }
  return null;
}

// 두 칸 사이를 곧게 지나갈 수 있는가 (길 다듬기용)
export function lineFree(g, a, b) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (g.cell * 0.4));
  for (let k = 0; k <= steps; k++) {
    const t = k / Math.max(1, steps);
    const [i, j] = cellOf(g, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (!free(g, i, j)) return false;
  }
  return true;
}

// A* (8방향, 모서리 자르기 금지). 반환: 월드 좌표 점 목록 (출발점 제외, 도착점 포함) 또는 null
export function findPath(g, from, to, maxNodes = 200000) {
  const s = nearestFree(g, ...cellOf(g, from.x, from.z));
  const e = nearestFree(g, ...cellOf(g, to.x, to.z));
  if (!s || !e) return null;
  const N = g.cols * g.rows;
  const start = s[1] * g.cols + s[0], goal = e[1] * g.cols + e[0];
  const gScore = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  // 이진 힙
  const heap = [], hf = [];
  const push = (n, f) => {
    heap.push(n); hf.push(f);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]]; [hf[p], hf[i]] = [hf[i], hf[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const ln = heap.pop(), lf = hf.pop();
    if (heap.length) {
      heap[0] = ln; hf[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && hf[l] < hf[m]) m = l;
        if (r < heap.length && hf[r] < hf[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; [hf[m], hf[i]] = [hf[i], hf[m]];
        i = m;
      }
    }
    return top;
  };
  const h = (n) => {
    const dx = Math.abs((n % g.cols) - e[0]), dz = Math.abs(Math.floor(n / g.cols) - e[1]);
    return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };
  gScore[start] = 0;
  push(start, h(start));
  let seen = 0;
  while (heap.length) {
    const cur = pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++seen > maxNodes) return null;
    const ci = cur % g.cols, cj = Math.floor(cur / g.cols);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!free(g, ni, nj)) continue;
        if (di && dj && (!free(g, ci + di, cj) || !free(g, ci, cj + dj))) continue;
        const n = nj * g.cols + ni;
        const ng = gScore[cur] + (di && dj ? Math.SQRT2 : 1);
        if (ng < gScore[n]) {
          gScore[n] = ng;
          came[n] = cur;
          push(n, ng + h(n));
        }
      }
    }
  }
  if (start !== goal && came[goal] < 0) return null;
  const cells = [];
  for (let n = goal; n !== start && n >= 0; n = came[n]) cells.push(n);
  cells.reverse();
  const pts = cells.map((n) => centerOf(g, n % g.cols, Math.floor(n / g.cols)));
  // 길 다듬기: 곧게 갈 수 있으면 중간 점을 건너뜀
  const out = [];
  let anchor = centerOf(g, s[0], s[1]);
  let k = 0;
  while (k < pts.length) {
    let far = k;
    for (let q = pts.length - 1; q > k; q--) if (lineFree(g, anchor, pts[q])) { far = q; break; }
    out.push(pts[far]);
    anchor = pts[far];
    k = far + 1;
  }
  if (!out.length) out.push(centerOf(g, e[0], e[1]));
  return out;
}

export function pathLength(from, pts) {
  let len = 0, p = from;
  for (const q of pts) { len += Math.hypot(q.x - p.x, q.z - p.z); p = q; }
  return len;
}
