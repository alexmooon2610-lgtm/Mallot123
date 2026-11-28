// 땅크 (가제) 시제 — 시작점. 각 기능은 game/, 판정은 logic/, 수치는 data/ 에 있다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TANKS } from './data/tanks.js';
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

export const VERSION = '0.2.0';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
const world = buildWorld(scene);
const input = new Input(canvas);
const rig = new CameraRig(camera);
const fx = new Effects(scene);
const hud = new Hud();
const shells = new Projectiles(scene);
const particles = new Particles(scene);
const marks = new TrackMarks(scene);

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
const ais = []; // 적 인공지능 (0.1.0)
let player = null;
let now = 0; // 게임 시각 (초)
let xray = null;   // O키 투시 화면 (0.2.0)
const cracks = new Cracks(document.getElementById('cracks-third'), document.getElementById('cracks-sight'));
const xrayEl = document.getElementById('xray'), xrayView = document.getElementById('xray-view');
let viewMode = 'third'; // 'third' | 'hatch' (V 키, 0.1.1). 조준기는 누르는 동안만
let started = false;
let finished = false;

async function setup() {
  const [pz4, t34] = await Promise.all([loadModel(TANKS.pz4g.model), loadModel(TANKS.t34_1942.model)]);

  xray = new XRay({ pz4g: pz4, t34_1942: t34 }); // 원본 모델 (Tank에 쓰기 전의 깨끗한 것)
  player = new Tank({ data: TANKS.pz4g, model: pz4.clone(true), team: 'ally', label: '플레이어' });
  tanks.push(player);

  // 적 T-34 세 대. 0.1.0부터 인공지능이 몬다 (파악 → 조준 → 사격)
  const targets = [
    { x: 25, z: -150, ry: Math.PI, cmd: false },         // 정면을 보여줌
    { x: -70, z: -115, ry: -Math.PI / 2, cmd: false },   // 측면을 보여줌
    { x: 55, z: -230, ry: 0.25, cmd: true },              // 지휘차, 후면 쪽을 보여줌
  ];
  for (const t of targets) {
    const e = new Tank({ data: TANKS.t34_1942, model: t34.clone(true), team: 'enemy', isCommand: t.cmd });
    e.root.position.set(t.x, 0, t.z);
    e.root.rotation.y = t.ry;
    tanks.push(e);
    ais.push(new TankAI(e));
  }
  for (const t of tanks) scene.add(t.root);
  hud.roster(tanks);
  document.getElementById('loading').textContent = '클릭해서 시작';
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

// ---------- 시작 화면 ----------
const splash = document.getElementById('splash');
const title = document.getElementById('title');
setTimeout(() => { splash.classList.add('gone'); if (!started) title.style.display = 'grid'; }, 2600);
title.addEventListener('click', () => {
  if (!player) return;
  title.style.display = 'none';
  started = true;
  fx.startAudio();
  input.requestLock();
  hud.toast(`시제 ${VERSION} · 4호 전차 G형 출격. 적 T-34 세 대가 움직이고 반격한다. 깃발 달린 지휘차를 노려라.`, 'info');
});
document.getElementById('help-toggle').addEventListener('click', () => document.getElementById('help').classList.toggle('open'));

// ---------- 사격 ----------
function onShellHit(p, hit, seg) {
  const tank = hit.object.userData.tank;
  const dir = seg.normalize();
  if (!tank) {
    fx.impact(hit.point, 'ground');
    return;
  }
  if (!tank.alive) { fx.impact(hit.point, 'nonpen'); return; }
  const r = resolveTankHit(tank, hit, dir, p);
  fx.impact(hit.point, r.result === 'pen' ? 'pen' : r.result === 'ricochet' ? 'ricochet' : 'nonpen');
  fx.boom(0.35, 160);
  if (p.owner === player) hud.hitReport(r);
  if (tank === player) hud.hitTaken(r);
  // 맞은 적은 탄이 날아온 쪽을 짐작한다
  const ai = ais.find((a) => a.tank === tank);
  if (ai) ai.hitFrom(p.owner.root.position);
  if (r.whiteFlag) {
    hud.roster(tanks);
    if (tank.isCommand && tank.team === 'enemy' && !finished) {
      finished = true;
      hud.showBanner('승리! 적 지휘차 백기', 'R 키: 다시 하기');
    } else if (tank === player && !finished) {
      finished = true;
      hud.showBanner('패배… 내 전차 백기', 'R 키: 다시 하기');
    }
  }
}

// 적 인공지능이 쏜 탄
function aiFire(shot) {
  shells.spawn(shot);
  fx.muzzle(shot.pos, shot.dir);
  const d = shot.pos.distanceTo(player.root.position);
  fx.boom(Math.max(0.12, 0.9 - d / 500), 80);
}

// ---------- 게임 루프 ----------
const clock = new THREE.Clock();
const ndc = new THREE.Vector3();
const gunRaycaster = new THREE.Raycaster();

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
    // 조준기에서는 목표 방향이 포보다 너무 앞서지 않게 (조준기는 포와 같은 속도로 돈다)
    if (sight && (input.mouse.dx || input.mouse.dy || kx || ky)) rig.clampLead(player.gunRay().dir);
    hud.setSight(sight);

    // 조종
    const throttle = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    const steer = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
    player.drive(dt, throttle, steer, world.colliders, tanks);

    // 탄 교체 (다음 탄부터)
    if (input.hit('Digit1')) { player.selectNext('AP'); hud.toast('다음 탄: 철갑탄 (AP)', 'info'); }
    if (input.hit('Digit2')) { player.selectNext('HE'); hud.toast('다음 탄: 고폭탄 (HE)', 'info'); }
    if (input.hit('KeyH')) document.getElementById('help').classList.toggle('open');
    if (finished && input.hit('KeyR')) location.reload();
    if (input.hit('KeyO')) { xray.open = !xray.open; xrayEl.classList.toggle('open', xray.open); }

    // 카메라 → 조준점 → 포탑
    rig.update(player, world.solids);
    const aim = rig.aimPoint(shotTargets(player));
    player.aimAt(aim, dt);
    if (sight) rig.update(player, world.solids); // 포가 돈 뒤의 방향으로 조준기 화면을 맞춤 (한 프레임 늦음 방지)
    player.updateReload(dt);

    // 발사
    if (input.mouse.leftPressed || input.hit('Space')) {
      const shot = player.fire();
      if (shot) {
        shells.spawn(shot);
        fx.muzzle(shot.pos, shot.dir);
        player.lastShotAt = now;
        for (const a of ais) a.hearShot(shot.pos); // 적은 포성으로 방향만 안다
      }
    }

    // 화면 표시: 3인칭에서는 노란 점 = 포가 실제로 가리키는 곳.
    // 조준기에서는 십자선만 (화면 가운데가 곧 포). 0.0.4: 목표 방향 노란 테 없앰
    if (sight) {
      hud.gunMarker(null);
    } else {
      const gr = player.gunRay();
      gunRaycaster.set(gr.pos, gr.dir);
      gunRaycaster.far = 1200;
      const gh = gunRaycaster.intersectObjects(shotTargets(player), false)[0];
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

    // 적 인공지능 (승부가 나면 멈춤)
    if (!finished) {
      const ctx = { target: player, world, tanks, shotTargets, now, fireShot: aiFire };
      for (const a of ais) a.update(dt, ctx);
    }
  } else if (player) {
    // 시작 전: 천천히 도는 카메라
    rig.yaw += dt * 0.15;
    rig.update(player, world.solids);
  }

  // 모든 전차: 부품(엔진 화재), 차체 출렁임, 매연, 궤도 먼지·자국
  for (const t of tanks) {
    const note = started ? t.updateParts(dt) : null;
    if (note) hud.toast(t === player ? `내 전차 · ${note}` : `${t.data.name} · ${note}`, t === player ? 'hurt' : 'module');
    t.updateBody(dt);
    t.emitEffects(dt, particles, marks);
  }
  particles.update(dt);
  shells.update(dt, shotTargets, onShellHit);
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
window.__ttangk = { VERSION, tanks: () => tanks, player: () => player, ais: () => ais, rig, input, start: () => title.click(), finished: () => finished, xray: () => xray, hud };
