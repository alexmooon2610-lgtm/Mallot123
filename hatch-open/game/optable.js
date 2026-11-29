// 작전 테이블 (0.3.0): 전투 전에 지도 위 말을 움직여 아군 전차마다 경로와 끝점 행동을 정한다.
// 사용자 확정 방식: 경유점 + 지점별 행동. 행동은 이동 / 매복 / 경계 (매복·경계는 경로의 끝점에서)
//   - 말(또는 오른쪽 목록)을 눌러 고르기 → 지도를 눌러 경유점 추가 (길은 강·집을 피해 자동으로 찾음)
//   - 끝점을 찍을 때 끌면 바라볼 방향 (끌면 경계로 바뀜)
//   - 오른쪽 클릭: 마지막 점 지우기
// 1호차(지휘차)는 플레이어가 직접 몬다.
import { findPath, nearestFree, cellOf, centerOf } from '../logic/pathfind.js';

const ACTION_LABEL = { move: '이동', ambush: '매복', watch: '경계' };
const ALLY = '#2a5bd7', ME = '#2f9e4a';

export class OpTable {
  constructor(el, painter, world, allySpawns) {
    this.el = el;
    this.p = painter;
    this.world = world;
    this.spawns = allySpawns; // [{x,z,yaw}] 0 = 지휘차
    this.plans = allySpawns.map(() => ({ legs: [], action: 'move', facing: null }));
    this.sel = 1;
    this.build();
  }

  build() {
    const el = this.el;
    el.replaceChildren();
    const head = document.createElement('div');
    head.className = 'op-head';
    const h1 = document.createElement('h2');
    h1.textContent = '작전 테이블';
    const sub = document.createElement('span');
    sub.textContent = '말을 고르고 지도를 눌러 경로를 그립니다';
    head.append(h1, sub);
    const body = document.createElement('div');
    body.className = 'op-body';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'op-map';
    const side = document.createElement('div');
    side.className = 'op-side';
    this.list = document.createElement('div');
    this.list.className = 'op-list';
    const acts = document.createElement('div');
    acts.className = 'op-acts';
    const actTitle = document.createElement('div');
    actTitle.className = 'op-label';
    actTitle.textContent = '끝점 행동';
    acts.append(actTitle);
    this.actBtns = {};
    for (const a of ['move', 'ambush', 'watch']) {
      const b = document.createElement('button');
      b.textContent = ACTION_LABEL[a];
      b.addEventListener('click', () => this.setAction(a));
      this.actBtns[a] = b;
      acts.append(b);
    }
    const actHelp = document.createElement('p');
    actHelp.className = 'op-help';
    actHelp.textContent = '이동: 도착해서 그 자리 지킴 · 매복: 적이 가까이 오거나 맞기 전엔 안 쏨 · 경계: 바라볼 쪽을 지키며 보이면 쏨';
    const tools = document.createElement('div');
    tools.className = 'op-tools';
    const undo = document.createElement('button');
    undo.textContent = '마지막 점 지우기';
    undo.addEventListener('click', () => this.undo());
    const clear = document.createElement('button');
    clear.textContent = '경로 지우기';
    clear.addEventListener('click', () => this.clear());
    tools.append(undo, clear);
    this.msg = document.createElement('div');
    this.msg.className = 'op-msg';
    this.go = document.createElement('button');
    this.go.className = 'op-go';
    this.go.textContent = '작전 개시';
    const help = document.createElement('p');
    help.className = 'op-help';
    help.textContent = '지도 클릭: 경유점 · 끝점에서 끌기: 바라볼 방향 · 오른쪽 클릭: 마지막 점 지우기 · 1~6: 전차 고르기 · Enter: 작전 개시';
    side.append(this.list, acts, actHelp, tools, this.msg, this.go, help);
    body.append(this.canvas, side);
    el.append(head, body);

    this.canvas.addEventListener('mousedown', (e) => this.down(e));
    addEventListener('mousemove', (e) => this.moveDrag(e));
    addEventListener('mouseup', () => { this.drag = null; });
    this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.undo(); });
    this.onKey = (e) => {
      if (!this.isOpen) return;
      if (/^Digit[1-6]$/.test(e.code)) this.select(Number(e.code.slice(5)) - 1);
      else if (e.code === 'Backspace') { e.preventDefault(); this.undo(); }
      else if (e.code === 'Delete') this.clear();
      else if (e.code === 'Enter') this.go.click();
    };
    addEventListener('keydown', this.onKey);
    addEventListener('resize', () => { if (this.isOpen) this.draw(); });
  }

  open(onStart) {
    this.isOpen = true;
    this.el.style.display = 'flex';
    this.go.onclick = () => { this.close(); onStart(this.getPlans()); };
    this.select(this.sel);
  }

  close() { this.isOpen = false; this.el.style.display = 'none'; }

  // AI에 넘길 작전: 전차마다 { points, action, facing } (경유점이 없으면 null = 제자리 경계)
  getPlans() {
    return this.plans.map((pl, i) => (i === 0 || !pl.legs.length ? null : {
      points: pl.legs.map((l) => l.point), action: pl.action, facing: pl.facing,
      legs: pl.legs, start: { x: this.spawns[i].x, z: this.spawns[i].z }, // 지도(M)에 그릴 계획 경로
    }));
  }

  say(text, bad = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
  }

  select(i) {
    if (i < 0 || i >= this.spawns.length) return;
    this.sel = i;
    if (i === 0) this.say('1호차는 지휘차(나)입니다. 직접 몰아요.');
    else this.say(`${i + 1}호차를 골랐어요. 지도를 눌러 경로를 그리세요.`);
    this.refresh();
  }

  setAction(a) {
    const pl = this.plans[this.sel];
    if (this.sel === 0) return;
    if (!pl.legs.length) { this.say('먼저 경유점을 찍어 주세요.', true); return; }
    pl.action = a;
    if (a !== 'move' && !pl.facing) pl.facing = this.defaultFacing(this.sel);
    this.refresh();
  }

  // 끝점에서 바라볼 쪽 기본값: 마지막 구간 방향으로 100 m 앞
  defaultFacing(i) {
    const pl = this.plans[i];
    const last = pl.legs[pl.legs.length - 1].point;
    const prev = pl.legs.length > 1 ? pl.legs[pl.legs.length - 2].point : this.spawns[i];
    const dx = last.x - prev.x, dz = last.z - prev.z, l = Math.hypot(dx, dz) || 1;
    return { x: last.x + (dx / l) * 100, z: last.z + (dz / l) * 100 };
  }

  undo() {
    const pl = this.plans[this.sel];
    if (!pl.legs.length) return;
    pl.legs.pop();
    if (!pl.legs.length) { pl.action = 'move'; pl.facing = null; }
    else if (pl.facing) pl.facing = this.defaultFacing(this.sel);
    this.refresh();
  }

  clear() {
    const pl = this.plans[this.sel];
    pl.legs = []; pl.action = 'move'; pl.facing = null;
    this.refresh();
  }

  view() { return this.p.fit(this.canvas.width, this.canvas.height); }

  mouseWorld(e) {
    const r = this.canvas.getBoundingClientRect();
    return this.p.toWorld(this.view(), e.clientX - r.left, e.clientY - r.top);
  }

  down(e) {
    if (e.button !== 0) return;
    const w = this.mouseWorld(e), v = this.view();
    // 말 고르기
    for (let i = 0; i < this.spawns.length; i++) {
      const s = this.spawns[i];
      if (Math.hypot(w.x - s.x, w.z - s.z) * v.s < 13) { this.select(i); return; }
    }
    if (this.sel === 0) { this.say('1호차(지휘차)는 직접 몰아요. 다른 전차를 고르세요.', true); return; }
    const pl = this.plans[this.sel];
    const from = pl.legs.length ? pl.legs[pl.legs.length - 1].point : this.spawns[this.sel];
    const nav = this.world.nav;
    // 막힌 곳(강·집)을 찍으면 가까운 땅으로
    let pt = w;
    if (this.world.model.blockedAt(w.x, w.z, 3.4)) {
      const c = nearestFree(nav, ...cellOf(nav, w.x, w.z));
      if (!c) { this.say('갈 수 없는 곳이에요.', true); return; }
      pt = centerOf(nav, c[0], c[1]);
    }
    const path = findPath(nav, from, pt);
    if (!path) { this.say('거기로 가는 길이 없어요.', true); return; }
    const end = path[path.length - 1];
    pl.legs.push({ point: { x: end.x, z: end.z }, path });
    if (pl.facing) pl.facing = this.defaultFacing(this.sel);
    this.drag = { x: e.clientX, y: e.clientY, moved: false };
    this.say(`${this.sel + 1}호차 경유점 ${pl.legs.length}개.`);
    this.refresh();
  }

  moveDrag(e) {
    if (!this.drag || !this.isOpen) return;
    if (!this.drag.moved && Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) < 12) return;
    this.drag.moved = true;
    const pl = this.plans[this.sel];
    pl.facing = this.mouseWorld(e);
    if (pl.action === 'move') pl.action = 'watch';
    this.refresh();
  }

  refresh() {
    // 목록
    this.list.replaceChildren();
    this.spawns.forEach((s, i) => {
      const pl = this.plans[i];
      const row = document.createElement('button');
      row.className = 'op-row' + (i === this.sel ? ' sel' : '');
      const name = document.createElement('b');
      name.textContent = `${i + 1}호차`;
      const info = document.createElement('span');
      info.textContent = i === 0 ? '지휘차 · 직접 조종' : pl.legs.length ? `경유점 ${pl.legs.length} · ${ACTION_LABEL[pl.action]}` : '제자리 경계';
      row.append(name, info);
      row.addEventListener('click', () => this.select(i));
      this.list.append(row);
    });
    const pl = this.plans[this.sel];
    for (const [a, b] of Object.entries(this.actBtns)) {
      b.classList.toggle('on', this.sel !== 0 && pl.legs.length > 0 && pl.action === a);
      b.disabled = this.sel === 0;
    }
    this.draw();
  }

  draw() {
    const c = this.canvas;
    const w = c.clientWidth | 0, h = c.clientHeight | 0;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (w < 10) return;
    const g = c.getContext('2d');
    const base = this.p.base(w, h);
    g.drawImage(base.canvas, 0, 0);
    const v = base.view;
    // 출발 지역과 적 진영 (추정)
    const zone = (pt, r, color, text) => {
      const [x, y] = this.p.toPx(v, pt.x, pt.z);
      g.fillStyle = color; g.beginPath(); g.arc(x, y, r * v.s, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a3226'; g.font = "700 12px 'Noto Sans KR', sans-serif"; g.textAlign = 'center';
      g.fillText(text, x, y - r * v.s - 6); g.textAlign = 'left';
    };
    zone(this.world.model.toWorld(this.world.model.def.spawns.enemy.center), 90, 'rgba(214,47,47,0.18)', '적 진영 (추정)');
    zone(this.spawns[0], 70, 'rgba(42,91,215,0.12)', '우리 진영');
    // 경로
    this.plans.forEach((pl, i) => {
      if (!pl.legs.length) return;
      this.p.route(g, v, this.spawns[i], pl.legs, i === this.sel ? '#1d3f9c' : 'rgba(42,91,215,0.75)', pl.action, pl.facing);
    });
    // 말
    this.spawns.forEach((s, i) => this.p.piece(g, v, { x: s.x, z: s.z, yaw: s.yaw, label: String(i + 1), color: i === 0 ? ME : ALLY, selected: i === this.sel }));
  }
}
