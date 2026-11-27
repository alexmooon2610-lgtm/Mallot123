// 전차 한 대: 모델, 이동, 포탑·포 조준, 장전, 부위 상태.
// 판정 계산은 logic/ 의 순수 함수를 쓴다.
import * as THREE from 'three';
import { GAME } from '../data/tanks.js';
import { createLiner } from '../logic/liner.js';
import { smoothTurn } from '../logic/turret.js';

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
    this.loadedType = 'AP';
    this.loadingType = null;
    this.nextType = 'AP';
    this.reloadLeft = 0;
    this.radius = 3.0; // 충돌용 원 반지름 (m)

    if (isCommand) this.addCommandFlag();
    this.whiteFlag = null;
  }

  get alive() { return !this.liner.whiteFlag; }
  get mobile() { return this.tracks.L && this.tracks.R; }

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
  drive(dt, throttle, steer, colliders, others) {
    const m = this.data.mobility;
    if (!this.alive) { this.speed = 0; return; }
    const vmax = m.maxSpeedKmh * KMH * GAME.speedScale;
    const vrev = m.reverseKmh * KMH * GAME.speedScale;
    let target = throttle > 0 ? throttle * vmax : throttle * vrev;
    if (!this.mobile) target = 0; // 궤도가 끊기면 전진·후진 불가 (제자리 회전만)
    const a = m.accel * (Math.sign(target - this.speed) !== Math.sign(this.speed) && this.speed !== 0 ? 2 : 1);
    const dv = target - this.speed;
    this.speed += Math.sign(dv) * Math.min(Math.abs(dv), a * dt);

    // 선회: 정지 상태에서도 제자리 회전 가능. 후진 중에는 조향 반대.
    const turn = m.hullTurnDeg * DEG * steer * (this.speed < -0.1 ? -1 : 1);
    this.root.rotation.y += turn * dt;

    const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.root.rotation.y);
    const prev = this.root.position.clone();
    this.root.position.addScaledVector(fwd, this.speed * dt);
    if (this.collides(colliders, others)) {
      this.root.position.copy(prev);
      this.speed *= -0.2;
    }
  }

  collides(colliders, others) {
    const p = this.root.position;
    for (const c of colliders) {
      const b = c.box;
      const cx = Math.max(b.min.x, Math.min(p.x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
      if ((cx - p.x) ** 2 + (cz - p.z) ** 2 < this.radius ** 2) return true;
    }
    for (const o of others) {
      if (o === this) continue;
      if (o.root.position.distanceToSquared(p) < (this.radius + o.radius) ** 2) return true;
    }
    return Math.abs(p.x) > 395 || Math.abs(p.z) > 395;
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

  get ready() { return this.alive && this.reloadLeft <= 0 && this.loadedType; }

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
    // 포수 조준기: 포 피벗 왼쪽 옆
    const p = new THREE.Vector3(-0.35, 0.1, -0.3);
    return this.gun.localToWorld(p);
  }
}
