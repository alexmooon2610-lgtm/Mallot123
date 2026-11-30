// 땅크 (가제) 시제 — 시작점. 각 기능은 game/, 판정은 logic/, 수치는 data/ 에 있다.
// 0.3.0: 하천 평야 지도, 6 대 6, 작전 테이블 → 전투 (아군·적 모두 인공지능이 작전을 따름)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TANKS } from './data/tanks.js';
import { RIVER_PLAIN } from './data/maps/riverplain.js';
import { Input } from './game/input.js';
import { buildWorld } from './game/world.js';
import { Tank } from './game/tank.js';
import { Projectiles } from './game/projectiles.js';
import { resolveTankHit } from './game/combat.js';
import { CameraRig } from './game/camera.js';
import { Effects } from './game/effects.js';
import { Hud } from './game/hud.js';
import { Particles } from './game/particles.js';
import { TrackMarks } from './game/trackmarks.js';
import { TankAI } from './game/ai.js';
import { XRay } from './game/xray.js';
import { Cracks } from './game/cracks.js';
import { MapPainter } from './game/mapdraw.js';
import { OpTable } from './game/optable.js';

export const VERSION = '1.1.0';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2600);
const world = buildWorld(scene, RIVER_PLAIN);
const input = new Input(canvas);
const rig = new CameraRig(camera);
const fx = new Effects(scene);
const hud = new Hud();
const shells = new Projectiles(scene);
const particles = new Particles(scene);
const marks = new TrackMarks(scene);
marks.heightAt = world.height;
const painter = new MapPainter(world.model);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- 모델 불러오기 ----------
const loader = new GLTFLoader();
// 모델은 base64로 감싼 .glb.js 모듈 (아티팩트가 .glb를 직접 서빙하지 못해서. tools/pack_models.py)
async function loadModel(url) {
  const { default: b64 } = await import('./' + url + '.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Promise((ok, fail) => loader.parse(bin.buffer, '', (g) => ok(g.scene), fail));
}

const tanks = [];
const ais = [];        // 아군·적 인공지능 (0.3.0부터 둘 다)
let playerEyes = null; // 플레이어 전차가 본 적 (지도 표시용, 움직이지는 않음)
let player = null;
let opTable = null;
let now = 0; // 게임 시각 (초)
let xray = null;   // O키 투시 화면 (0.2.0)
const cracks = new Cracks(document.getElementById('cracks-third'), document.getElementById('cracks-sight'));
const xrayEl = document.getElementById('xray'), xrayView = document.getElementById('xray-view');
let viewMode = 'third'; // 'third' | 'hatch' (V 키, 0.1.1). 조준기는 누르는 동안만
const stats = { shots: { ally: 0, enemy: 0 }, hits: { ally: 0, enemy: 0 }, pens: { ally: 0, enemy: 0 } }; // 시험용 집계
let started = false;
let finished = false;

function place(t, s) {
  t.root.position.set(s.x, world.height(s.x, s.z), s.z);
  t.root.rotation.y = s.yaw;
  t.settle(world, 1);
}

async function setup() {
  const [pz4, t34] = await Promise.all([loadModel(TANKS.pz4g.model), loadModel(TANKS.t34_1942.model)]);
  xray = new XRay({ pz4g: pz4, t34_1942: t34 }); // 원본 모델 (Tank에 쓰기 전의 깨끗한 것)

  // 우리 소대: 4호 G형 6대. 1호차 = 지휘차(플레이어)
  world.model.spawns.ally.forEach((s, i) => {
    const t = new Tank({ data: TANKS.pz4g, model: pz4.clone(true), team: 'ally', isCommand: i === 0, label: `${i + 1}호차` });
    place(t, s);
    tanks.push(t);
    if (i === 0) player = t;
    else ais.push(new TankAI(t)); // 작전은 작전 테이블에서 받음
  });
  playerEyes = new TankAI(player);

  // 적 소대: T-34 1942 6대, 기본 작전 (data/maps/riverplain.js enemyPlan)
  world.model.spawns.enemy.forEach((s, i) => {
    const plan = world.model.enemyPlan[i] || null;
    const t = new Tank({ data: TANKS.t34_1942, model: t34.clone(true), team: 'enemy', isCommand: !!(plan && plan.command), label: `적 ${i + 1}` });
    place(t, s);
    tanks.push(t);
    ais.push(new TankAI(t, { plan }));
  });
  for (const t of tanks) scene.add(t.root);
  hud.roster(tanks);
  buildLabels();
  opTable = new OpTable(document.getElementById('optable'), painter, world, world.model.spawns.ally);
  document.getElementById('loading').textContent = '클릭해서 작전 테이블로';
  document.getElementById('title').classList.add('ready');
}

// ---------- 표적 목록 ----------
// 탄이 맞을 수 있는 메시. 공구·고리·손잡이·레일(`detail_*`)은 장갑이 아니므로 뺀다 (전차공장 권장, 0.0.9)
const isDetail = (o) => { for (let p = o; p; p = p.parent) if (p.name && p.name.startsWith('detail_')) return true; return false; };
const meshesOf = (t) => {
  const out = [];
  t.root.traverse((o) => { if (o.isMesh && !isDetail(o)) out.push(o); });
  return out;
};
let tankMeshCache = null;
function shotTargets(owner) {
  if (!tankMeshCache) tankMeshCache = new Map(tanks.map((t) => [t, meshesOf(t)]));
  const out = [...world.solids];
  for (const [t, ms] of tankMeshCache) if (t !== owner) out.push(...ms);
  return out;
}

// ---------- 시작 화면 → 작전 테이블 → 전투 ----------
const splash = document.getElementById('splash');
const title = document.getElementById('title');
setTimeout(() => { splash.classList.add('gone'); if (!started) title.style.display = 'grid'; }, 2600);
title.addEventListener('click', () => {
  if (!player || !opTable) return;
  title.style.display = 'none';
  opTable.open(startBattle);
});
function startBattle(plans) {
  // 아군 인공지능에 작전 넘기기 (경유점이 없으면 제자리에서 앞쪽 경계)
  ais.filter((a) => a.tank.team === 'ally').forEach((a) => {
    const i = Number(a.tank.label.replace('호차', '')) - 1;
    a.setPlan(plans[i]);
  });
  started = true;
  fx.startAudio();
  input.requestLock();
  hud.toast(`시제 ${VERSION} · 작전 개시! 6 대 6. 적 지휘차(깃발)를 잡으면 승리. M: 지도`, 'info');
}
document.getElementById('help-toggle').addEventListener('click', () => document.getElementById('help').classList.toggle('open'));
window.__ttangkStartBattle = (plans) => { title.style.display = 'none'; opTable.close(); startBattle(plans || opTable.getPlans()); };

// ---------- 사격 ----------
function aisOf(tank) { return ais.filter((a) => a.tank === tank); }

function onShellHit(p, hit, seg) {
  const tank = hit.object && hit.object.userData ? hit.object.userData.tank : null;
  const dir = seg.normalize();
  if (!tank) {
    fx.impact(hit.point, hit.water ? 'water' : 'ground');
    return;
  }
  if (!tank.alive) { fx.impact(hit.point, 'nonpen'); return; }
  const r = resolveTankHit(tank, hit, dir, p);
  stats.hits[p.owner.team]++;
  if (r.result === 'pen') stats.pens[p.owner.team]++;
  fx.impact(hit.point, r.result === 'pen' ? 'pen' : r.result === 'ricochet' ? 'ricochet' : 'nonpen');
  fx.boom(Math.max(0.1, 0.35 - hit.point.distanceTo(player.root.position) / 2000), 160);
  if (p.owner === player) hud.hitReport(r);
  if (tank === player) hud.hitTaken(r);
  // 맞은 전차는 탄이 날아온 쪽을 짐작한다 (매복 중이면 들킨 것으로 보고 반격)
  for (const a of aisOf(tank)) a.hitFrom(p.owner.root.position, p.owner.team);
  if (r.whiteFlag) {
    hud.roster(tanks);
    if (tank !== player && p.owner !== player) hud.toast(tank.team === 'ally' ? `아군 ${tank.label} 백기!` : `적 T-34 백기! (${p.owner.label})`, tank.team === 'ally' ? 'hurt' : 'flag');
    const enemiesLeft = tanks.some((t) => t.team === 'enemy' && t.alive);
    if (!finished && ((tank.isCommand && tank.team === 'enemy') || !enemiesLeft)) {
      finished = true;
      hud.showBanner(tank.isCommand ? '승리! 적 지휘차 백기' : '승리! 적 전멸', 'R 키: 다시 하기');
    } else if (tank === player && !finished) {
      finished = true;
      hud.showBanner('패배… 지휘차(내 전차) 백기', 'R 키: 다시 하기');
    }
  }
}

// 탄 하나가 나갈 때: 포성은 상대 팀 인공지능이 방향으로 듣는다
function launch(shot) {
  shells.spawn(shot);
  fx.muzzle(shot.pos, shot.dir);
  shot.owner.lastShotAt = now;
  stats.shots[shot.owner.team]++;
  for (const a of ais) a.hearShot(shot.pos, shot.owner.team);
  if (shot.owner !== player) {
    const d = shot.pos.distanceTo(player.root.position);
    fx.boom(Math.max(0.06, 0.9 - d / 700), 80);
  }
}

// ---------- 전투 중 지도 (M) ----------
const bmap = document.getElementById('bmap');
let bmapLeft = 0;
function drawBattleMap() {
  const c = bmap.querySelector('canvas');
  const w = c.clientWidth | 0, h = c.clientHeight | 0;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  const base = painter.base(w, h);
  g.drawImage(base.canvas, 0, 0);
  const v = base.view;
  // 아군: 작전 테이블에서 그린 경로 + 말
  for (const a of ais) {
    if (a.tank.team !== 'ally' || !a.tank.alive || !a.plan || !a.plan.legs) continue;
    painter.route(g, v, a.plan.start, a.plan.legs, 'rgba(42,91,215,0.55)', a.plan.action, a.plan.facing);
  }
  for (const t of tanks) {
    if (t.team !== 'ally') continue;
    const n = t.label.replace('호차', '');
    painter.piece(g, v, { x: t.root.position.x, z: t.root.position.z, yaw: t === player ? t.root.rotation.y + t.turretYaw : t.root.rotation.y, label: n, color: t === player ? '#2f9e4a' : '#2a5bd7', dead: !t.alive, small: true, selected: t === player });
  }
  // 적: 우리 편 누군가 본 적만 (지금 보이면 진하게, 놓친 곳은 흐리게)
  const known = new Map();
  for (const a of [...ais.filter((x) => x.tank.team === 'ally' && x.tank.alive), playerEyes]) {
    for (const k of a.knownEnemies()) if (!known.has(k.tank) || k.visible) known.set(k.tank, k);
  }
  for (const k of known.values()) painter.enemy(g, v, k.pos.x, k.pos.z, k.visible);
}

// ---------- 아군 번호표 ----------
const labelsEl = document.getElementById('labels');
const labelEls = new Map();
function buildLabels() {
  for (const t of tanks) {
    if (t.team !== 'ally' || t === player) continue;
    const d = document.createElement('div');
    d.className = 'tag';
    d.textContent = t.label.replace('호차', '');
    labelsEl.append(d);
    labelEls.set(t, d);
  }
}
const lp = new THREE.Vector3();
function updateLabels() {
  for (const [t, d] of labelEls) {
    lp.copy(t.root.position); lp.y += 4.2;
    const dist = lp.distanceTo(camera.position);
    lp.project(camera);
    const show = started && lp.z < 1 && dist < 900 && Math.abs(lp.x) < 1.1 && Math.abs(lp.y) < 1.1 && rig.mode !== 'sight';
    d.style.display = show ? 'block' : 'none';
    if (!show) continue;
    d.style.left = `${(lp.x + 1) / 2 * innerWidth}px`;
    d.style.top = `${(1 - lp.y) / 2 * innerHeight}px`;
    d.classList.toggle('out', !t.alive);
  }
}

// ---------- 게임 루프 ----------
const clock = new THREE.Clock();
const ndc = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  now += dt;

  if (player && started) {
    // 시점: 마우스는 "목표 방향"을 움직인다
    rig.look(input.mouse.dx, input.mouse.dy);
    // 마우스 잠금이 안 될 때를 위한 방향키 시점 조작
    const kx = (input.down('ArrowRight') ? 1 : 0) - (input.down('ArrowLeft') ? 1 : 0);
    const ky = (input.down('ArrowDown') ? 1 : 0) - (input.down('ArrowUp') ? 1 : 0);
    if (kx || ky) rig.look(kx * 600 * dt, ky * 300 * dt);
    const sight = input.mouse.right || input.down('ShiftLeft') || input.down('ShiftRight');
    if (input.hit('KeyV')) {
      viewMode = viewMode === 'third' ? 'hatch' : 'third';
      hud.toast(viewMode === 'hatch' ? '시점: 해치 노출 (V로 3인칭)' : '시점: 3인칭', 'info');
    }
    rig.mode = sight ? 'sight' : viewMode;
    // 조준기에서는 내 전차를 숨김 (조준경 구멍 바로 앞이라 포신이 화면을 가림. 전차공장 권장)
    player.model.visible = !sight;
    if (sight && (input.mouse.dx || input.mouse.dy || kx || ky)) rig.clampLead(player.gunRay().dir);
    hud.setSight(sight);

    // 조종
    const throttle = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    const steer = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
    player.drive(dt, throttle, steer, world, tanks);

    // 탄 교체 (다음 탄부터)
    if (input.hit('Digit1')) { player.selectNext('AP'); hud.toast('다음 탄: 철갑탄 (AP)', 'info'); }
    if (input.hit('Digit2')) { player.selectNext('HE'); hud.toast('다음 탄: 고폭탄 (HE)', 'info'); }
    if (input.hit('KeyH')) document.getElementById('help').classList.toggle('open');
    if (finished && input.hit('KeyR')) location.reload();
    if (input.hit('KeyO')) { xray.open = !xray.open; xrayEl.classList.toggle('open', xray.open); }
    if (input.hit('KeyM')) bmap.classList.toggle('open');

    // 카메라 → 조준점 → 포탑
    rig.update(player, world);
    const aim = rig.aimPoint(world, shotTargets(player));
    player.aimAt(aim, dt);
    if (sight) rig.update(player, world); // 포가 돈 뒤의 방향으로 조준기 화면을 맞춤 (한 프레임 늦음 방지)
    player.updateReload(dt);

    // 발사
    if (input.mouse.leftPressed || input.hit('Space')) {
      const shot = player.fire();
      if (shot) launch(shot);
    }

    // 3인칭: 노란 점 = 포가 실제로 가리키는 곳. 조준기에서는 십자선만
    if (sight) {
      hud.gunMarker(null);
    } else {
      const gr = player.gunRay();
      const gh = world.raycast(gr.pos, gr.dir, 1500, shotTargets(player));
      const mark = gh ? gh.point : gr.pos.clone().addScaledVector(gr.dir, 1000);
      ndc.copy(mark).project(camera);
      hud.gunMarker(ndc.z < 1 ? { x: (ndc.x + 1) / 2 * innerWidth, y: (1 - ndc.y) / 2 * innerHeight } : null);
    }

    // 그림자 범위를 플레이어 따라가게
    world.sun.position.copy(player.root.position).add(new THREE.Vector3(80, 120, 40));
    world.sun.target.position.copy(player.root.position);

    hud.status(player);
    hud.parts(player);
    cracks.sync(player);
    if (xray.open) hud.xrayInfo(player);

    // 인공지능 (승부가 나면 멈춤)
    if (!finished) {
      const ctx = { world, tanks, shotTargets, now, fireShot: launch };
      for (const a of ais) a.update(dt, ctx);
      playerEyes.sense(dt, ctx);
    }
    bmapLeft -= dt;
    if (bmap.classList.contains('open') && bmapLeft <= 0) { bmapLeft = 0.15; drawBattleMap(); }
  } else if (player) {
    // 시작 전: 천천히 도는 카메라
    rig.yaw += dt * 0.15;
    rig.update(player, world);
  }

  // 모든 전차: 부품(엔진 화재), 땅 위 자세, 차체 출렁임, 매연, 궤도 먼지·자국
  for (const t of tanks) {
    const note = started ? t.updateParts(dt) : null;
    if (note && (t === player || t.team === 'enemy')) hud.toast(t === player ? `내 전차 · ${note}` : `${t.data.name} · ${note}`, t === player ? 'hurt' : 'module');
    t.settle(world, dt);
    t.updateBody(dt);
    t.emitEffects(dt, particles, marks);
  }
  updateLabels();
  particles.update(dt);
  shells.update(dt, shotTargets, onShellHit, world);
  fx.update(dt);
  input.endFrame();
  renderer.render(scene, camera);
  if (player && started && xray.open) xray.render(dt, player, xrayView);
  requestAnimationFrame(frame);
}

setup().catch((e) => {
  document.getElementById('loading').textContent = '모델을 불러오지 못했어요: ' + e.message;
  console.error(e);
});
requestAnimationFrame(frame);

// 자동 시험용 (헤드리스 브라우저에서 상태 확인)
window.__ttangk = {
  VERSION, tanks: () => tanks, player: () => player, ais: () => ais, rig, input, world,
  start: () => title.click(), finished: () => finished, stats, xray: () => xray, hud, opTable: () => opTable,
};
