// 적 전차 인공지능 (0.1.0). 판단 계산은 logic/ai.js, 수치는 data/ai.js.
// 행동 규범 1장: 파악 → 조준 → 사격. 보지 못한 적은 쏘지 않는다.
//
// 상태
//   hold   : 아무것도 모름. 제자리에서 포탑으로 앞쪽을 천천히 살핀다.
//   alert  : 포성을 들음. 그 방향으로 포탑을 돌리고 (지휘차가 아니면) 조금 다가간다.
//   engage : 발견. 멈춰 서서 약점을 겨누고 쏜다. 너무 멀면 조금 다가간다.
//   search : 놓침. 마지막으로 본 곳으로 가 본다 (지휘차는 그 자리에서 지켜봄).
import * as THREE from 'three';
import { AI_LEVELS } from '../data/ai.js';
import {
  facingOf, spotStep, treeVisibility, chooseAimPart, leadPoint, spreadDeg, steerToward, mayFire, yawTo,
} from '../logic/ai.js';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export class TankAI {
  constructor(tank, level = AI_LEVELS.basic) {
    this.tank = tank;
    this.L = level;
    this.state = 'hold';
    this.spot = 0;          // 알아본 정도 0~1
    this.spotted = false;
    this.visible = 0;       // 지금 시선이 트인 정도 0~1
    this.lostFor = 0;
    this.lastKnown = null;  // 마지막으로 본(또는 짐작한) 위치
    this.alertLeft = 0;
    this.aimSec = 0;
    this.aimPart = null;    // 지금 노리는 곳 {part, zone}
    this.checkLeft = Math.random() * 0.2;
    this.scan = Math.random() * 6;
    this.stuck = 0;
    this.reverseLeft = 0;
    this.reverseSteer = 1;
    this.ray = new THREE.Raycaster();
    this.debug = {};
  }

  // 포성을 들었다: 방향만 안다 (규범 1장 예시). 거리와 방향에 오차를 넣어 짐작 위치를 만든다.
  hearShot(pos) {
    if (!this.tank.alive || this.spotted) return;
    const me = this.tank.root.position;
    const dx = pos.x - me.x, dz = pos.z - me.z;
    const dist = Math.hypot(dx, dz);
    if (dist > this.L.hearRange) return;
    const bearing = Math.atan2(dx, dz) + (Math.random() * 2 - 1) * this.L.hearErrDeg * DEG;
    const guess = dist * (0.7 + Math.random() * 0.6);
    this.lastKnown = new THREE.Vector3(me.x + Math.sin(bearing) * guess, 0, me.z + Math.cos(bearing) * guess);
    this.alertLeft = 10;
    if (this.state === 'hold' || this.state === 'search') this.state = 'alert';
  }

  // 맞았다: 탄이 날아온 쪽을 짐작한다 (포성과 같은 정도로만 앎)
  hitFrom(pos) { this.hearShot(pos); }

  // 시선: 내 포탑 위 → 표적 포탑 위 / 차체 가운데. 건물·바위에 막히면 0, 나무는 가리는 만큼 줄어듦
  lineOfSight(target, world) {
    const eye = this.tank.turretTopWorld();
    const pts = [target.turretTopWorld(), target.root.position.clone().add(new THREE.Vector3(0, 1.1, 0))];
    let sum = 0;
    for (const p of pts) {
      const seg = p.clone().sub(eye);
      const len = seg.length();
      if (len > this.L.sightRange) continue;
      this.ray.set(eye, seg.divideScalar(len));
      this.ray.far = len - 0.5;
      if (this.ray.intersectObjects(world.solids, false).length) continue;
      sum += treeVisibility(eye, p, world.trees, this.L.treeCover);
    }
    return sum / pts.length;
  }

  // 표적의 어느 곳을, 얼마나 앞을 겨눌지 (규범 2절 조준, 3절 사격)
  aimPointOn(target) {
    const t = this.tank, me = t.root.position;
    target.root.updateMatrixWorld(true);
    const hullLocal = target.root.worldToLocal(me.clone());
    const turLocal = target.turret.worldToLocal(me.clone());
    const choice = chooseAimPart({
      hullFacing: facingOf(hullLocal.x, hullLocal.z),
      turretFacing: facingOf(turLocal.x, turLocal.z),
      armor: target.data.armor,
      pen: t.data.gun.shells.AP.pen,
      margin: this.L.armorMargin,
    });
    if (!this.aimPart || this.aimPart.part !== choice.part) this.aimSec *= 0.5; // 노리는 곳을 바꾸면 다시 겨눔
    this.aimPart = choice;
    // 못 뚫으면 고폭탄으로 궤도를 부순다 (규범 3절 가. 고폭탄)
    t.selectNext(choice.part === 'track' ? 'HE' : 'AP');

    let p;
    if (choice.part === 'turret') {
      p = new THREE.Vector3(0, 0.45, 0);
      target.turret.localToWorld(p);
    } else if (choice.part === 'hull') {
      p = new THREE.Vector3(0, 0.9, 0);
      target.root.localToWorld(p);
    } else {
      // 나를 향한 쪽 궤도. 정면이면 궤도 앞끝(기동륜 쪽), 아니면 가운데
      const trs = target.tracks3d;
      const tr = trs.length === 2 ? (hullLocal.x < 0 ? (trs[0].x < trs[1].x ? trs[0] : trs[1]) : (trs[0].x < trs[1].x ? trs[1] : trs[0])) : trs[0];
      const z = choice.zone === 'front' ? tr.front + 0.5 : choice.zone === 'rear' ? tr.rear - 0.5 : tr.mid;
      p = new THREE.Vector3(tr ? tr.x : 0, 0.55, z);
      target.root.localToWorld(p);
    }
    const shell = t.data.gun.shells[t.loadedType || 'AP'];
    const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, target.root.rotation.y);
    const vel = fwd.multiplyScalar(target.speed);
    const l = leadPoint(p, vel, me.distanceTo(p), shell.velocity, this.L.leadSkill);
    return new THREE.Vector3(l.x, l.y, l.z);
  }

  // 사선이 트였나: 포구에서 표적까지 건물·아군 전차가 먼저 맞지 않는가
  lineOfFireClear(target, shotTargets, dist) {
    const g = this.tank.gunRay();
    this.ray.set(g.pos, g.dir);
    this.ray.far = dist + 6;
    const hit = this.ray.intersectObjects(shotTargets(this.tank), false)[0];
    if (!hit) return true;
    const who = hit.object.userData.tank;
    if (who === target) return true;
    return hit.distance > dist - 2;
  }

  // 막힌 곳인가 (차체 반지름 r로 어림)
  blocked(x, z, colliders, tanks, r) {
    if (Math.abs(x) > 380 || Math.abs(z) > 380) return true;
    for (const c of colliders) {
      const b = c.box;
      const cx = Math.max(b.min.x, Math.min(x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(z, b.max.z));
      if ((cx - x) ** 2 + (cz - z) ** 2 < r * r) return true;
    }
    for (const o of tanks) {
      if (o === this.tank) continue;
      const p = o.root.position;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (r + o.radius) ** 2) return true;
    }
    return false;
  }

  // 가려는 방향이 막혔으면 좌우로 조금씩 틀어 본다
  avoid(wantYaw, colliders, tanks) {
    const me = this.tank.root.position;
    const free = (yaw) => [7, 13].every((d) => !this.blocked(me.x - Math.sin(yaw) * d, me.z - Math.cos(yaw) * d, colliders, tanks, 3.2));
    if (free(wantYaw)) return wantYaw;
    for (const off of [0.45, -0.45, 0.9, -0.9, 1.4, -1.4]) if (free(wantYaw + off)) return wantYaw + off;
    return wantYaw;
  }

  // ctx = { target, world, tanks, shotTargets, now, fireShot(shot) }
  update(dt, ctx) {
    const t = this.tank, L = this.L, target = ctx.target;
    if (!t.alive) return;
    t.updateReload(dt);
    const me = t.root.position, tp = target.root.position;
    const dist = me.distanceTo(tp);

    // ---- 1. 파악 ----
    this.checkLeft -= dt;
    if (this.checkLeft <= 0) {
      this.checkLeft = 0.2;
      this.visible = target.alive ? this.lineOfSight(target, ctx.world) : 0;
    }
    this.alertLeft = Math.max(0, this.alertLeft - dt);
    this.spot = spotStep(this.spot, {
      visible: this.visible, dist,
      moving: Math.abs(target.speed) > 1.5 || Math.abs(target.turnVel) > 0.2,
      fired: ctx.now - (target.lastShotAt ?? -99) < 3,
      alert: this.alertLeft > 0, dt,
    }, L);
    if (!target.alive) { this.spotted = false; this.state = 'hold'; }
    else if (this.visible > 0 && this.spot >= 1) {
      this.spotted = true; this.lostFor = 0; this.lastKnown = tp.clone(); this.state = 'engage';
    } else if (this.spotted) {
      if (this.visible > 0) { this.lostFor = 0; this.lastKnown = tp.clone(); }
      else {
        this.lostFor += dt;
        if (this.lostFor > L.loseSec) { this.spotted = false; this.state = 'search'; this.spot = Math.min(this.spot, 0.5); }
      }
    } else if (this.state === 'alert' && this.alertLeft <= 0) this.state = this.lastKnown ? 'search' : 'hold';

    // ---- 2. 조준 ----
    let aim;
    if (this.spotted && this.visible > 0) aim = this.aimPointOn(target);
    else if (this.spotted || this.lastKnown) aim = (this.spotted ? tp : this.lastKnown).clone().setY(1.5);
    else {
      // 아무것도 모르면 앞쪽 ±40°를 천천히 살핌
      this.scan += dt * 0.35;
      const yaw = t.root.rotation.y + Math.sin(this.scan) * 40 * DEG;
      aim = me.clone().add(new THREE.Vector3(-Math.sin(yaw) * 100, 1.5, -Math.cos(yaw) * 100));
    }
    t.aimAt(aim, dt);

    const steady = this.spotted && this.visible > 0 && Math.abs(t.speed) < 1;
    if (steady) this.aimSec += dt * (Math.abs(target.speed) > 1.5 ? 0.4 : 1); // 움직이는 표적은 잘 안 잡힘
    else if (!this.spotted) this.aimSec = 0;

    // ---- 3. 사격 ----
    const g = t.gunRay();
    const want = aim.clone().sub(g.pos).normalize();
    const alignDeg = Math.acos(Math.min(1, Math.max(-1, g.dir.dot(want)))) / DEG;
    const canTry = this.spotted && this.visible > 0 && t.ready && alignDeg < L.fireAlignDeg;
    if (mayFire({
      spotted: this.spotted, visibleNow: this.visible > 0, ready: !!t.ready, speed: t.speed,
      alignDeg, aimSec: this.aimSec, clear: canTry && this.lineOfFireClear(target, ctx.shotTargets, dist),
    }, L)) {
      const shot = t.fire();
      if (shot) {
        // 포수 오차: 오래 겨눌수록 작아짐. 원 안에 고르게 흩뿌린다
        const s = spreadDeg(this.aimSec, L) * DEG * Math.sqrt(Math.random());
        const side = new THREE.Vector3().crossVectors(shot.dir, UP).normalize();
        const axis = side.applyAxisAngle(shot.dir, Math.random() * Math.PI * 2);
        shot.dir.applyAxisAngle(axis, s).normalize();
        this.debug.lastSpreadDeg = s / DEG;
        ctx.fireShot(shot);
      }
    }

    // ---- 이동 ----
    this.move(dt, ctx, dist);
    this.debug.state = this.state; this.debug.spot = this.spot; this.debug.visible = this.visible;
    this.debug.aimSec = this.aimSec; this.debug.aimPart = this.aimPart; this.debug.alignDeg = alignDeg;
  }

  move(dt, ctx, dist) {
    const t = this.tank, L = this.L, me = t.root.position;
    let throttle = 0, steer = 0, goal = null, pedalMax = 1;

    if (this.state === 'engage' && this.visible > 0) {
      // 다가가다가 제동 거리만큼 앞에서 서기 시작한다
      const stopDist = (t.speed * t.speed) / (2 * t.data.mobility.brakeDecel);
      if (!t.isCommand && dist > L.approachRange + stopDist) goal = ctx.target.root.position;
    } else if (this.state === 'engage' || this.state === 'search') {
      if (!t.isCommand && this.lastKnown && me.distanceTo(this.lastKnown) > 25) goal = this.lastKnown;
      else if (this.state === 'search') this.state = this.lastKnown && !t.isCommand ? 'hold' : this.state;
    } else if (this.state === 'alert') {
      if (!t.isCommand && this.lastKnown && me.distanceTo(this.lastKnown) > 110) { goal = this.lastKnown; pedalMax = 0.6; }
    }

    if (this.reverseLeft > 0) {
      // 막혀서 못 가면 잠깐 뒤로 빼면서 튼다
      this.reverseLeft -= dt;
      throttle = -1; steer = this.reverseSteer;
    } else if (goal && t.mobile) {
      const wantYaw = this.avoid(yawTo(goal.x - me.x, goal.z - me.z), ctx.world.colliders, ctx.tanks);
      const s = steerToward(t.root.rotation.y, wantYaw);
      steer = s.steer;
      throttle = s.pedal * pedalMax;
      if (throttle > 0 && Math.abs(t.speed) < 0.4) {
        this.stuck += dt;
        if (this.stuck > 1.6) { this.stuck = 0; this.reverseLeft = 1.4; this.reverseSteer = Math.random() < 0.5 ? 1 : -1; }
      } else this.stuck = 0;
    } else {
      // 서서 쏜다: 달리던 중이면 제동, 그다음 차체 정면을 적에게 (가장 두꺼운 쪽을 보여줌)
      if (t.speed > 0.5) throttle = -1;
      else if (t.speed < -0.5) throttle = 1;
      if (this.state === 'engage' && this.visible > 0) {
        const tp = ctx.target.root.position;
        const s = steerToward(t.root.rotation.y, yawTo(tp.x - me.x, tp.z - me.z));
        if (Math.abs(s.diff) > 30 * DEG) steer = s.steer;
      }
    }
    t.drive(dt, throttle, steer, ctx.world.colliders, ctx.tanks);
  }
}
