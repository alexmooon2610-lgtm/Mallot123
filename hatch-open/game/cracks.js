// 유리 금 연출 (0.2.0)
//   - 관측창이 깨지면: 3인칭·해치 시점 화면에 금. 깨진 관측창 자리에 따라 화면 위치가 다름
//   - 조준기가 손상되면: 조준기 화면(원 안)에 금. 손상이 클수록 금이 많아지고, 파손이면 어두워짐
// 금 모양은 정해진 씨앗으로 만든 무늬라 프레임마다 바뀌지 않는다.
import { PART_RULES } from '../data/parts.js';
import { partLevel } from '../logic/parts.js';

const NS = 'http://www.w3.org/2000/svg';

// 관측창 이름·좌우 → 화면 위치(%) (전차장 눈으로 볼 때 그 관측창이 있는 쪽)
const ANCHOR = {
  vision_driver: { L: [42, 80], R: [58, 80] },
  vision_hull: { L: [30, 78], R: [70, 78] },
  vision_hull_side: { L: [10, 68], R: [90, 68] },
  vision_turret: { L: [32, 46], R: [68, 46] },
  vision_turret_side: { L: [9, 40], R: [91, 40] },
  vision_cupola: { L: [44, 16], R: [56, 16] },
};

function rng(seed) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
function hashStr(t) { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 100003; return h; }

// 금 하나: 가운데서 뻗는 갈래 + 이어 주는 고리 조각. size px 정사각형 SVG
export function crackSvg(size, seed) {
  const r = rng(seed);
  const c = size / 2;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  const paths = [];
  const n = 7 + Math.floor(r() * 4);
  const rings = [[], []];
  for (let i = 0; i < n; i++) {
    let a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const len = c * (0.55 + r() * 0.45);
    let x = c, y = c, d = `M${c} ${c}`;
    const steps = 4 + Math.floor(r() * 4);
    for (let k = 1; k <= steps; k++) {
      a += (r() - 0.5) * 0.45;
      const seg = len / steps;
      x += Math.cos(a) * seg; y += Math.sin(a) * seg;
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      if (k === Math.round(steps * 0.3)) rings[0].push([x, y]);
      if (k === Math.round(steps * 0.6)) rings[1].push([x, y]);
      // 가끔 곁가지
      if (r() < 0.22) {
        const b = a + (r() < 0.5 ? 0.7 : -0.7);
        const bl = seg * (1 + r() * 1.5);
        paths.push(`M${x.toFixed(1)} ${y.toFixed(1)} L${(x + Math.cos(b) * bl).toFixed(1)} ${(y + Math.sin(b) * bl).toFixed(1)}`);
      }
    }
    paths.push(d);
  }
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      if (r() < 0.35) continue;
      const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
      paths.push(`M${x1.toFixed(1)} ${y1.toFixed(1)} L${((x1 + x2) / 2 + (r() - 0.5) * 6).toFixed(1)} ${((y1 + y2) / 2 + (r() - 0.5) * 6).toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}`);
    }
  }
  const d = paths.join(' ');
  // 가운데 뿌연 자국
  const defs = document.createElementNS(NS, 'defs');
  const grad = document.createElementNS(NS, 'radialGradient');
  grad.id = `cg${seed}`;
  for (const [o, col, op] of [['0', '#fff', '0.55'], ['0.35', '#fff', '0.12'], ['1', '#fff', '0']]) {
    const st = document.createElementNS(NS, 'stop');
    st.setAttribute('offset', o); st.setAttribute('stop-color', col); st.setAttribute('stop-opacity', op);
    grad.append(st);
  }
  defs.append(grad);
  const haze = document.createElementNS(NS, 'circle');
  haze.setAttribute('cx', c); haze.setAttribute('cy', c); haze.setAttribute('r', c * 0.28);
  haze.setAttribute('fill', `url(#cg${seed})`);
  const under = document.createElementNS(NS, 'path');
  under.setAttribute('d', d);
  under.setAttribute('stroke', 'rgba(0,0,0,0.45)'); under.setAttribute('stroke-width', '3'); under.setAttribute('fill', 'none');
  const line = document.createElementNS(NS, 'path');
  line.setAttribute('d', d);
  line.setAttribute('stroke', 'rgba(255,255,255,0.88)'); line.setAttribute('stroke-width', '1.3'); line.setAttribute('fill', 'none');
  svg.append(defs, haze, under, line);
  return svg;
}

export class Cracks {
  constructor(thirdEl, sightEl) {
    this.third = thirdEl;
    this.sight = sightEl;
    this.thirdKey = '';
    this.sightKey = '';
  }

  place(parent, svg, xPct, yPct, size) {
    svg.style.position = 'absolute';
    svg.style.left = `calc(${xPct}% - ${size / 2}px)`;
    svg.style.top = `calc(${yPct}% - ${size / 2}px)`;
    parent.append(svg);
  }

  sync(tank) {
    // 3인칭: 깨진 관측창마다 금 하나
    const tk = tank.visionBroken.map((v) => v.name + v.side).join(',');
    if (tk !== this.thirdKey) {
      this.thirdKey = tk;
      this.third.replaceChildren();
      for (const v of tank.visionBroken) {
        const seed = hashStr(v.name + v.side);
        const r = rng(seed);
        const at = (ANCHOR[v.name] || { L: [25, 55], R: [75, 55] })[v.side];
        const size = 260 + Math.floor(r() * 140);
        this.place(this.third, crackSvg(size, seed), at[0] + (r() - 0.5) * 6, at[1] + (r() - 0.5) * 6, size);
      }
    }
    // 조준기: 손상 단계만큼 금
    const lv = partLevel(tank.parts.sight, PART_RULES.levels);
    if (lv !== this.sightKey) {
      this.sightKey = lv;
      this.sight.replaceChildren();
      const count = { ok: 0, light: 1, heavy: 2, critical: 3, broken: 4 }[lv];
      const r = rng(77);
      for (let i = 0; i < count; i++) {
        const size = 300 + Math.floor(r() * 200);
        this.place(this.sight, crackSvg(size, 100 + i), 50 + (r() - 0.5) * 30, 50 + (r() - 0.5) * 30, size);
      }
      this.sight.classList.toggle('dead', lv === 'broken');
    }
  }
}
