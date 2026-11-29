// 전차 한 대: 모델, 이동, 포탑·포 조준, 장전, 부위 상태.
// 판정 계산은 logic/ 의 순수 함수를 쓴다.
import * as THREE from 'three';
import { GAME } from '../data/tanks.js';
import { createLiner } from '../logic/liner.js';
import { smoothTurn } from '../logic/turret.js';
import { stepSpeed, approach, stepSpring } from '../logic/motion.js';
import { Rolling } from './rolling.js';
import { PARTS, PART_RULES } from '../data/parts.js';
import { createParts, engineSpeedMult, fireStep, partLevel } from '../logic/parts.js';

const KMH = 1 / 3.6;
const DEG = Math.PI / 180;



export class Tank {
  constructor({ data, model, team, isCommand = false, label = '' }) {
    this.data = data;
    this.team = team;            // 'ally' | 'enemy'
    this.isCommand = isCommand;  // 지휘차 (깃발)
    this.label = label;
    this.root = new THREE.Group();
    this.root.name = 'tank_' + data.id;
    this.model = model;
    this.root.add(model);
    model.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.userData.tank = this; }
    });

    // 3D 모델 사양서의 노드 규칙: turret(피벗) → gun(피벗)
    this.turret = model.getObjectByName('turret');
    this.gun = this.turret.getObjectByName('gun');
    this.turretYaw = 0;
    this.turretVel = 0; // 포탑 각속도 (rad/s)
    this.gunPitch = 0;
    this.gunVel = 0;

    // 포구 위치: 포신 메시의 가장 앞(−Z) 끝, gun 기준 좌표
    const barrel = this.gun.getObjectByName('gun_barrel');
    model.updateMatrixWorld(true);
    const box = new THREE.Box3();
    barrel.geometry.computeBoundingBox();
    box.copy(barrel.geometry.boundingBox).applyMatrix4(barrel.matrix);
    this.muzzleLocal = new THREE.Vector3(0, (box.min.y + box.max.y) / 2, box.min.z);

    // 상태
    this.speed = 0;
    this.liner = createLiner(GAME.linerPerZone);
    this.tracks = { L: true, R: true };
    this.vision = true;
    this.parts = createParts(PARTS);   // 부품 체력 (0.2.0)
    this.visionBroken = [];            // 깨진 관측창 [{name, side}] (내 전차면 화면에 금)
    this.fireAcc = 0; this.engineSmokeAcc = 0;
    this.loadedType = 'AP';
    this.loadingType = null;
    this.nextType = 'AP';
    this.reloadLeft = 0;
    this.radius = 3.0; // 충돌용 원 반지름 (m)

    // 달리는 느낌용 상태 (0.0.5)
    this.turnVel = 0;            // 차체 선회 각속도 (rad/s)
    this.throttle = 0;
    this.accelNow = 0;           // 이번 프레임 가속도 (m/s²)
    this.pitch = 0; this.pitchVel = 0; // 차체 앞뒤 출렁임
    this.roll = 0; this.rollVel = 0;   // 차체 좌우 기울어짐
    this.clock = Math.random() * 10;
    this.markDist = 0;
    this.exhaustAcc = 0; this.dustAcc = 0;
    this.layoutFromModel();
    this.readMarkers();
    this.rolling = new Rolling(model); // 바퀴·궤도 굴리기 (0.0.8)

    if (isCommand) this.addCommandFlag();
    this.whiteFlag = null;
  }

  get alive() { return !this.liner.whiteFlag; }
  get engineOk() { return this.parts.engine.hp > 0; }

  // 궤도 끊어짐 (궤도·주행장치 피격)
  breakTrack(side) {
    this.tracks[side] = false;
    this.parts[side === 'L' ? 'trackL' : 'trackR'].hp = 0;
  }

  // 관측창 하나가 깨짐. 처음 깨진 거면 true
  breakVision(name, side) {
    if (this.visionBroken.some((v) => v.name === name && v.side === side)) return false;
    this.visionBroken.push({ name, side });
    const p = this.parts.vision;
    p.hp = Math.max(0, p.hp - PART_RULES.visionPerPort);
    this.vision = p.hp > 0;
    return true;
  }

  // 부품 시간 경과: 엔진 화재. 반환: 이번 프레임에 생긴 일 (화면 표시용)
  updateParts(dt) {
    const e = this.parts.engine;
    if (e.fire > 0) {
      const wasOk = e.hp > 0;
      const out = fireStep(e, dt, PART_RULES);
      if (wasOk && e.hp <= 0) return '화재로 엔진 파손';
      if (out) return '엔진 화재 꺼짐';
    }
    return null;
  }
  get mobile() { return this.tracks.L && this.tracks.R; }

  // 모델 크기에서 궤도·배기구 위치를 잰다 (전차 기준 좌표)
  layoutFromModel() {
    this.model.updateMatrixWorld(true);
    const inRoot = (obj) => {
      const b = new THREE.Box3().setFromObject(obj);
      const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
      return b.applyMatrix4(inv);
    };
    const all = inRoot(this.model);
    const tl = this.model.getObjectByName('track_L'), tr = this.model.getObjectByName('track_R');
    const bl = tl ? inRoot(tl) : null, br = tr ? inRoot(tr) : null;
    this.tracks3d = [bl, br].filter(Boolean).map((b) => ({
      x: (b.min.x + b.max.x) / 2, width: b.max.x - b.min.x,
      front: b.min.z, rear: b.max.z, mid: (b.min.z + b.max.z) / 2,
    }));
    this.trackGauge = this.tracks3d.length === 2 ? Math.abs(this.tracks3d[0].x - this.tracks3d[1].x) : 2.4;
    // 배기구: 차체 뒤쪽 위 (임시 위치, 전차공장 모델에 배기구 노드가 생기면 그걸 쓸 것)
    const y = all.min.y + (all.max.y - all.min.y) * 0.42;
    this.exhausts = [new THREE.Vector3(-0.35, y, all.max.z - 0.25), new THREE.Vector3(0.35, y, all.max.z - 0.25)];
  }

  // 전차공장 표지 노드 (0.1.1, 규약 "표지 노드"): 메시 없는 빈 노드. extras가 userData로 들어온다.
  //   exhaust → 매연 나오는 점과 방향, hitbox → 보이지 않는 판정 상자, camera → 시점 자리
  readMarkers() {
    this.exhaustNodes = [];
    this.hitboxes = [];
    this.cams = {};
    this.model.traverse((o) => {
      const u = o.userData || {};
      if (u.exhaust) this.exhaustNodes.push({ node: o, dir: new THREE.Vector3().fromArray(u.exhaust.dir || [0, 1, 0]) });
      if (u.hitbox) this.hitboxes.push({ node: o, part: u.hitbox.part, half: new THREE.Vector3().fromArray(u.hitbox.size).multiplyScalar(0.5) });
      if (u.camera) this.cams[u.camera.view] = o;
    });
  }

  // 차체 출렁임·흔들림 (모델에만 적용, 전차 위치에는 영향 없음)
  updateBody(dt) {
    this.clock += dt;
    this.rolling.update(dt, this.speed, this.turnVel);
    const sp = Math.abs(this.speed);
    // 가속하면 앞이 들리고(뒤가 주저앉음), 감속하면 앞이 숙여짐. 멈춘 뒤 몇 번 출렁이다 선다
    const pitchTarget = Math.max(-0.045, Math.min(0.045, this.accelNow * 0.011));
    [this.pitch, this.pitchVel] = stepSpring(this.pitch, this.pitchVel, pitchTarget, 38, 3.2, dt);
    // 달리면서 선회하면 바깥쪽으로 기울어짐
    const rollTarget = Math.max(-0.035, Math.min(0.035, -this.speed * this.turnVel * 0.012));
    [this.roll, this.rollVel] = stepSpring(this.roll, this.rollVel, rollTarget, 30, 4, dt);
    // 주행 진동: 달릴 때만, 속도에 비례. 정차 중에는 떨림 없음 (0.0.6)
    const amp = 0.014 * Math.min(1, Math.max(0, sp - 0.3) / 8);
    const t = this.clock;
    const bob = amp * (Math.sin(t * 23) * 0.6 + Math.sin(t * 37 + 1.3) * 0.4);
    const jit = amp * 0.25 * Math.sin(t * 29 + 0.7);
    this.model.position.y = bob;
    this.model.rotation.x = this.pitch + jit * 0.5;
    this.model.rotation.z = this.roll + jit * 0.3;
  }

  // 매연, 궤도 먼지, 궤도 자국
  emitEffects(dt, particles, marks) {
    const sp = Math.abs(this.speed);
    const yaw = this.root.rotation.y;
    const back = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const rnd = (a) => (Math.random() - 0.5) * a;

    if (this.alive && this.engineOk) {
      // 매연: 가속할 때 짙고 많이, 공회전은 옅게
      const accelerating = this.throttle !== 0 && Math.abs(this.accelNow) > 0.3;
      const rate = accelerating ? 26 : 5 + sp * 0.8;
      this.exhaustAcc += rate * dt;
      while (this.exhaustAcc >= 1) {
        this.exhaustAcc -= 1;
        let e, vel;
        if (this.exhaustNodes.length) {
          // 0.1.1: 모델의 배기구 노드에서, 노드 방향(4호는 위, T-34는 뒤)으로
          const x = this.exhaustNodes[(Math.random() * this.exhaustNodes.length) | 0];
          e = x.node.getWorldPosition(new THREE.Vector3());
          const d = x.dir.clone().transformDirection(x.node.parent.matrixWorld);
          vel = d.multiplyScalar(1.2 + Math.random() * 0.7).add(new THREE.Vector3(rnd(0.5), 0.3, rnd(0.5))).addScaledVector(back, sp * 0.12);
        } else {
          e = this.exhausts[Math.random() < 0.5 ? 0 : 1].clone();
          this.model.localToWorld(e);
          vel = new THREE.Vector3(rnd(0.6), 1.1 + Math.random() * 0.8, rnd(0.6)).addScaledVector(back, 0.8 + sp * 0.15);
        }
        particles.spawn({
          pos: e,
          vel,
          size: accelerating ? 0.45 : 0.3, grow: accelerating ? 2.6 : 1.6, life: accelerating ? 2.4 : 1.6,
          color: accelerating ? '#4a4844' : '#8d8a84', opacity: accelerating ? 0.55 : 0.28, drag: 0.9, rise: 0.35,
        });
      }
    }

    this.emitEngineDamage(dt, particles, rnd);

    // 궤도 먼지: 빠를수록 많이. 제자리 선회 때도 조금
    const turnSpeed = Math.abs(this.turnVel) * this.trackGauge * 0.5;
    const dustRate = (sp > 0.8 ? sp * 2.2 : 0) + (turnSpeed > 0.4 ? turnSpeed * 3 : 0);
    this.dustAcc += dustRate * dt;
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      for (const tr of this.tracks3d) {
        const z = this.speed >= 0 ? tr.rear : tr.front;
        const p = new THREE.Vector3(tr.x + rnd(tr.width), 0.25, z);
        this.root.localToWorld(p);
        particles.spawn({
          pos: p,
          vel: new THREE.Vector3(rnd(1.2), 0.6 + Math.random() * 0.8, rnd(1.2)).addScaledVector(back, Math.sign(this.speed || 1) * (0.5 + sp * 0.12)),
          size: 0.6, grow: 2.8 + sp * 0.08, life: 1.6 + Math.random() * 0.8,
          color: '#a3926f', opacity: 0.34, drag: 1.4, rise: 0.1,
        });
      }
    }

    // 궤도 자국: 일정 거리마다 양쪽 궤도 아래에 찍음
    this.markDist += (sp + turnSpeed) * dt;
    const step = 0.55;
    while (this.markDist >= step) {
      this.markDist -= step;
      for (const tr of this.tracks3d) {
        const p = new THREE.Vector3(tr.x, 0, tr.mid);
        this.root.localToWorld(p);
        marks.stamp(p, yaw, tr.width * 0.95, step * 1.15);
      }
    }
  }

  // 엔진 피해 연출 (0.2.0): 손상되면 엔진 덮개에서 연기, 불이 붙으면 불꽃 + 검은 연기
  emitEngineDamage(dt, particles, rnd) {
    const e = this.parts.engine;
    const level = partLevel(e, PART_RULES.levels);
    if (level === 'ok' && e.fire <= 0) return;
    const box = this.hitboxes.find((h) => h.part === 'engine');
    const top = (dx = 0, dz = 0) => {
      const p = box ? new THREE.Vector3(dx * box.half.x, box.half.y + 0.25, dz * box.half.z) : new THREE.Vector3(dx * 0.4, 1.4, 1.6 + dz * 0.4);
      return (box ? box.node : this.model).localToWorld(p);
    };
    // 연기: 손상이 클수록 짙고 많이
    const smokeRate = e.fire > 0 ? 22 : { light: 3, heavy: 6, critical: 10, broken: 12 }[level] || 0;
    this.engineSmokeAcc += smokeRate * dt;
    while (this.engineSmokeAcc >= 1) {
      this.engineSmokeAcc -= 1;
      const dark = e.fire > 0 || level === 'broken' || level === 'critical';
      particles.spawn({
        pos: top(rnd(1.6), rnd(1.6)), vel: new THREE.Vector3(rnd(0.6), 1.6 + Math.random(), rnd(0.6)),
        size: dark ? 0.9 : 0.6, grow: dark ? 4.5 : 3, life: dark ? 4 : 2.6,
        color: dark ? '#1f1d1b' : '#6d6a66', opacity: dark ? 0.6 : 0.35, drag: 0.6, rise: 0.5,
      });
    }
    // 불꽃: 밝은 주황·노랑, 짧게 빠르게 솟음 (가산 혼합)
    if (e.fire > 0) {
      this.fireAcc += 110 * dt;
      while (this.fireAcc >= 1) {
        this.fireAcc -= 1;
        const hot = Math.random() < 0.4;
        particles.spawn({
          pos: top(rnd(1.4), rnd(1.4)), vel: new THREE.Vector3(rnd(0.5), 1.8 + Math.random() * 1.6, rnd(0.5)),
          size: 0.8 + Math.random() * 0.6, grow: -0.4, life: 0.5 + Math.random() * 0.4,
          color: hot ? '#ffd45a' : '#ff6a1a', opacity: 0.95, drag: 1.5, rise: 2.5, additive: true,
        });
      }
    }
  }

  addCommandFlag() {
    // 지휘차 표시: 포탑 위 작은 붉은 깃발
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4), new THREE.MeshLambertMaterial({ color: '#333' }));
    pole.position.set(0.5, 1.2, 0.6);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.38), new THREE.MeshLambertMaterial({ color: '#c8352b', side: THREE.DoubleSide }));
    flag.position.set(0.8, 1.7, 0.6);
    this.turret.add(pole, flag);
  }

  raiseWhiteFlag() {
    if (this.whiteFlag) return;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4), new THREE.MeshLambertMaterial({ color: '#444' }));
    pole.position.y = 1.2;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), new THREE.MeshLambertMaterial({ color: '#f4f4f0', side: THREE.DoubleSide }));
    flag.position.set(0.56, 2.0, 0);
    g.add(pole, flag);
    g.position.set(-0.4, 0.6, 0.4);
    this.turret.add(g);
    this.whiteFlag = g;
    this.speed = 0;
  }

  // 조종: throttle −1~1 (W/S), steer −1~1 (A/D, +가 왼쪽)
  // 0.0.5: 관성 — 페달을 떼면 미끄러지듯 천천히 서고, 선회도 서서히 붙고 서서히 멈춘다.
  // world: game/world.js (0.3.0부터 지형·강·집은 world.model.blockedAt으로 막음)
  drive(dt, throttle, steer, world, others) {
    const m = this.data.mobility;
    if (!this.alive || !this.engineOk) { throttle = 0; steer = 0; } // 엔진이 파손되면 못 움직임 (포탑은 돎)
    if (!this.mobile) throttle = 0; // 궤도가 끊기면 전진·후진 불가 (제자리 회전만)
    this.throttle = throttle;
    const prevSpeed = this.speed;
    this.speed = stepSpeed(this.speed, throttle, {
      vmax: m.maxSpeedKmh * KMH * GAME.speedScale * engineSpeedMult(this.parts.engine, PART_RULES),
      vrev: m.reverseKmh * KMH * GAME.speedScale,
      accel: m.accel, brake: m.brakeDecel, coast: m.coastDecel,
    }, dt);
    this.accelNow = (this.speed - prevSpeed) / Math.max(dt, 1e-4);

    // 선회: 정지 상태에서도 제자리 회전 가능. 후진 중에는 조향 반대.
    const wantTurn = m.hullTurnDeg * DEG * steer * (this.speed < -0.1 ? -1 : 1);
    this.turnVel = approach(this.turnVel, wantTurn, m.hullTurnAccelDeg * DEG, dt);
    this.root.rotation.y += this.turnVel * dt;

    const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.root.rotation.y);
    const prev = this.root.position.clone();
    this.root.position.addScaledVector(fwd, this.speed * dt);
    if (this.collides(world, others)) {
      this.root.position.copy(prev);
      this.pitchVel += -Math.sign(this.speed) * Math.min(0.6, Math.abs(this.speed) * 0.08); // 부딪히면 쿵
      this.speed *= -0.2;
    }
  }

  collides(world, others) {
    const p = this.root.position;
    if (world.model.blockedAt(p.x, p.z, this.radius * 0.85)) return true; // 강(다리 빼고)·집·바위·지도 끝
    for (const o of others) {
      if (o === this) continue;
      const q = o.root.position;
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (this.radius + o.radius) ** 2) return true;
    }
    return false;
  }

  // 땅 위에 올려놓기 (0.3.0): 높이를 따라가고, 앞뒤·좌우 높이 차로 차체를 기울인다
  settle(world, dt) {
    const p = this.root.position, h = world.height;
    const yaw = this.root.rotation.y;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const L = 2.6, Wd = 1.4;
    const hf = h(p.x + fx * L, p.z + fz * L), hb = h(p.x - fx * L, p.z - fz * L);
    const hr = h(p.x + rx * Wd, p.z + rz * Wd), hl = h(p.x - rx * Wd, p.z - rz * Wd);
    const y = Math.max(h(p.x, p.z), (hf + hb + hr + hl) / 4);
    const pitch = Math.atan2(hf - hb, 2 * L), roll = Math.atan2(hr - hl, 2 * Wd);
    const k = this.settled ? Math.min(1, dt * 8) : 1;
    p.y += (y - p.y) * k;
    this.root.rotation.order = 'YXZ';
    this.root.rotation.x += (pitch - this.root.rotation.x) * k;
    this.root.rotation.z += (roll - this.root.rotation.z) * k;
    this.settled = true;
  }

  // 월드 좌표 목표점으로 포탑과 포를 돌린다.
  // 실제 포탑처럼: 각속도에 가속·감속이 있고, 최고 선회 속도를 넘지 않으며, 목표에 가까우면 부드럽게 멈춘다.
  aimAt(point, dt) {
    if (!this.alive) return;
    const g = this.data.gun, m = this.data.mobility;

    // 포탑 선회 (차체 기준)
    const local = this.root.worldToLocal(point.clone());
    const tp = this.turret.position;
    const wantYaw = Math.atan2(-(local.x - tp.x), -(local.z - tp.z));
    const diff = Math.atan2(Math.sin(wantYaw - this.turretYaw), Math.cos(wantYaw - this.turretYaw));
    this.turretVel = smoothTurn(this.turretVel, diff, m.turretTraverseDeg * DEG, m.turretAccelDeg * DEG, dt);
    this.turretYaw += this.turretVel * dt;
    this.turret.rotation.y = this.turretYaw;

    // 포 부앙 (포탑 기준)
    this.turret.updateMatrixWorld(true);
    const tl = this.turret.worldToLocal(point.clone()).sub(this.gun.position);
    const wantPitch = Math.max(g.elevMin * DEG, Math.min(g.elevMax * DEG, Math.atan2(tl.y, Math.hypot(tl.x, tl.z))));
    this.gunVel = smoothTurn(this.gunVel, wantPitch - this.gunPitch, g.elevSpeedDeg * DEG, g.elevAccelDeg * DEG, dt);
    this.gunPitch = Math.max(g.elevMin * DEG, Math.min(g.elevMax * DEG, this.gunPitch + this.gunVel * dt));
    this.gun.rotation.x = this.gunPitch;
  }

  // 자동 장전 (장전 키 없음). 장전 시작 때 고른 탄종이 들어간다.
  updateReload(dt) {
    if (!this.alive || this.reloadLeft <= 0) return;
    this.reloadLeft -= dt;
    if (this.reloadLeft <= 0) {
      this.reloadLeft = 0;
      this.loadedType = this.loadingType;
      this.loadingType = null;
    }
  }

  get ready() { return this.alive && this.parts.barrel.hp > 0 && this.reloadLeft <= 0 && this.loadedType; }

  // 탄 교체는 다음 탄부터 (이미 장전된 탄은 못 뺌)
  selectNext(type) { this.nextType = type; }

  // 발사: 포구 위치·방향·탄 정보를 돌려준다.
  fire() {
    if (!this.ready) return null;
    this.model.updateMatrixWorld(true);
    const pos = this.muzzleLocal.clone();
    this.gun.localToWorld(pos);
    const q = new THREE.Quaternion();
    this.gun.getWorldQuaternion(q);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const type = this.loadedType;
    const shell = this.data.gun.shells[type];
    this.loadedType = null;
    this.loadingType = this.nextType;
    this.pitchVel += 0.22; // 발사 반동으로 차체가 출렁
    this.rollVel += Math.sin(this.turretYaw) * 0.12;
    this.reloadLeft = this.data.gun.reloadSec;
    return { pos, dir, type, shell, owner: this };
  }

  // 지금 포가 가리키는 광선 (조준 표시용)
  gunRay() {
    this.model.updateMatrixWorld(true);
    const pos = this.muzzleLocal.clone();
    this.gun.localToWorld(pos);
    const q = new THREE.Quaternion();
    this.gun.getWorldQuaternion(q);
    return { pos, dir: new THREE.Vector3(0, 0, -1).applyQuaternion(q) };
  }

  // 시점용 위치들
  turretTopWorld() {
    const p = new THREE.Vector3(0, 0.9, 0);
    return this.turret.localToWorld(p);
  }
  sightWorld() {
    // 포수 조준기: 모델의 cam_gunner 노드 (조준경 구멍, 포 부앙을 따라감). 없으면 포 피벗 왼쪽 옆
    if (this.cams.gunner) return this.cams.gunner.getWorldPosition(new THREE.Vector3());
    return this.gun.localToWorld(new THREE.Vector3(-0.35, 0.1, -0.3));
  }
  hatchWorld() {
    // 해치 노출 시점: 모델의 cam_hatch 노드 (큐폴라 위 머리 높이). 없으면 포탑 위
    if (this.cams.hatch) return this.cams.hatch.getWorldPosition(new THREE.Vector3());
    return this.turret.localToWorld(new THREE.Vector3(0, 1.4, 0.3));
  }

  // 관통한 탄이 차체 안을 지나가며 맞힌 판정 상자들 (엔진·조준기·무전기). from·dir은 월드 좌표
  internalHits(from, dir, maxDist, rayHitsBox) {
    const out = [];
    const inv = new THREE.Matrix4();
    for (const h of this.hitboxes) {
      h.node.updateWorldMatrix(true, false);
      inv.copy(h.node.matrixWorld).invert();
      const o = from.clone().applyMatrix4(inv);
      const end = from.clone().addScaledVector(dir, maxDist).applyMatrix4(inv);
      const d = end.sub(o);
      const len = d.length();
      if (rayHitsBox(o, d.divideScalar(len), h.half, len)) out.push(h.part);
    }
    return out;
  }
}
