// 전차 인공지능 2판 (0.3.0): 아군·적 공통. 판단 계산은 logic/ai.js, 수치는 data/ai.js.
// 행동 규범 1장: 파악 → 조준 → 사격. 보지 못한 적은 쏘지 않는다.
// 임무형 지휘: 작전 테이블에서 받은 경로(경유점)와 끝점 행동(이동·매복·경계)을 따르고,
// 세부 행동(발견하면 멈춰 쏘기, 표적 고르기, 약점 조준)은 스스로 판단한다.
//
// 상태
//   route  : 경로를 따라 이동 중
//   hold   : 끝점에 도착 (경계 = 보이면 쏨, 매복 = 가까이 오거나 맞기 전엔 안 쏨)
//   engage : 적이 보여서 멈춰 서서 쏘는 중 (경로 이동 중이었다면 적을 놓친 뒤 다시 감)
import * as THREE from 'three';
import { AI_LEVELS } from '../data/ai.js';
import {
  facingOf, spotStep, treeVisibility, chooseAimPart, leadPoint, spreadDeg, steerToward, mayFire, yawTo,
} from '../logic/ai.js';
import { findPath } from '../logic/pathfind.js';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export class TankAI {
  // plan: { points: [{x,z}], action: 'move'|'ambush'|'watch', facing: {x,z}|null } 또는 null(제자리)
  constructor(tank, { level = AI_LEVELS.basic, plan = null } = {}) {
    this.tank = tank;
    this.L = level;
    this.contacts = new Map(); // 적 전차 → { spot, visible, lostFor, last }
    this.target = null;
    this.aimSec = 0;
    this.aimPart = null;
    this.alertLeft = 0;
    this.alertAt = null;
    this.provoked = false;     // 매복 중 맞거나 먼저 쏘면 true
    this.checkLeft = Math.random() * 0.25;
    this.stuck = 0; this.reverseLeft = 0; this.reverseSteer = 1; this.unstuckCount = 0;
    this.ray = new THREE.Raycaster();
    this.debug = {};
    this.setPlan(plan);
  }

  setPlan(plan) {
    this.plan = plan && plan.points && plan.points.length ? plan : null;
    this.wp = 0;
    this.path = null;
    this.state = this.plan ? 'route' : 'hold';
  }

  get action() { return this.plan ? this.plan.action : 'watch'; }
  get facing() { return this.plan ? this.plan.facing : null; }

  // 지금 발견해 둔 적 (지도 표시용)
  knownEnemies() {
    const out = [];
    for (const [t, c] of this.contacts) if (c.spot >= 1 && c.lostFor < this.L.loseSec && t.alive) out.push({ tank: t, pos: c.last, visible: c.visible > 0 });
    return out;
  }

  // 포성: 방향만 안다 (규범 1장 예시)
  hearShot(pos, team) {
    if (!this.tank.alive || team === this.tank.team) return;
    const me = this.tank.root.position;
    const dx = pos.x - me.x, dz = pos.z - me.z;
    const dist = Math.hypot(dx, dz);
    if (dist > this.L.hearRange) return;
    const bearing = Math.atan2(dx, dz) + (Math.random() * 2 - 1) * this.L.hearErrDeg * DEG;
    const guess = dist * (0.7 + Math.random() * 0.6);
    this.alertAt = new THREE.Vector3(me.x + Math.sin(bearing) * guess, 0, me.z + Math.cos(bearing) * guess);
    this.alertLeft = 8;
  }

  // 맞았다: 탄이 날아온 쪽을 짐작하고, 매복이면 들킨 것으로 보고 쏘기 시작
  hitFrom(pos, team) {
    this.provoked = true;
    this.hearShot(pos, team);
  }

  // 시선: 내 포탑 위 → 표적 포탑 위 / 차체 가운데. 건물·바위·언덕에 막히면 0, 나무는 가리는 만큼 줄어듦
  lineOfSight(target, world) {
    const eye = this.tank.turretTopWorld();
    const tp = target.root.position;
    const pts = [target.turretTopWorld(), new THREE.Vector3(tp.x, tp.y + 1.1, tp.z)];
    let sum = 0;
    for (const p of pts) {
      const seg = p.clone().sub(eye);
      const len = seg.length();
      if (len > this.L.sightRange) continue;
      if (world.terrainBlocks(eye, p)) continue;
      this.ray.set(eye, seg.divideScalar(len));
      this.ray.far = len - 0.5;
      if (this.ray.intersectObjects(world.solids, false).length) continue;
      sum += treeVisibility(eye, p, world.trees, this.L.treeCover);
    }
    return sum / pts.length;
  }

  // 1. 파악: 적마다 알아본 정도를 갱신
  sense(dt, ctx) {
    const me = this.tank, L = this.L;
    this.checkLeft -= dt;
    const recheck = this.checkLeft <= 0;
    if (recheck) this.checkLeft = 0.25;
    for (const t of ctx.tanks) {
      if (t.team === me.team) continue;
      let c = this.contacts.get(t);
      if (!c) { c = { spot: 0, visible: 0, lostFor: 99, last: t.root.position.clone() }; this.contacts.set(t, c); }
      if (!t.alive) { c.visible = 0; c.spot = 0; continue; }
      const dist = me.root.position.distanceTo(t.root.position);
      if (recheck) c.visible = dist <= L.sightRange ? this.lineOfSight(t, ctx.world) : 0;
      c.spot = spotStep(c.spot, {
        visible: c.visible, dist,
        moving: Math.abs(t.speed) > 1.5 || Math.abs(t.turnVel) > 0.2,
        fired: ctx.now - (t.lastShotAt ?? -99) < 3,
        alert: this.alertLeft > 0, dt,
      }, L);
      if (c.visible > 0 && c.spot >= 1) { c.lostFor = 0; c.last.copy(t.root.position); }
      else c.lostFor += dt;
    }
  }

  // 표적 고르기: 지금 보이는 발견한 적 중 지금 표적을 우선, 없으면 가장 가까운 적
  pickTarget() {
    const me = this.tank.root.position;
    const ok = (t) => { const c = this.contacts.get(t); return t.alive && c && c.spot >= 1 && c.visible > 0; };
    if (this.target && ok(this.target)) return this.target;
    let best = null, bd = Infinity;
    for (const [t] of this.contacts) {
      if (!ok(t)) continue;
      const d = me.distanceTo(t.root.position);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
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
    if (!this.aimPart || this.aimPart.part !== choice.part) this.aimSec *= 0.5;
    this.aimPart = choice;
    t.selectNext(choice.part === 'track' ? 'HE' : 'AP'); // 못 뚫으면 고폭탄으로 궤도 (규범 3절 가)
    let p;
    if (choice.part === 'turret') {
      p = target.turret.localToWorld(new THREE.Vector3(0, 0.45, 0));
    } else if (choice.part === 'hull') {
      p = target.root.localToWorld(new THREE.Vector3(0, 0.9, 0));
    } else {
      const trs = target.tracks3d;
      const tr = trs.length === 2 ? (hullLocal.x < 0 ? (trs[0].x < trs[1].x ? trs[0] : trs[1]) : (trs[0].x < trs[1].x ? trs[1] : trs[0])) : trs[0];
      const z = choice.zone === 'front' ? tr.front + 0.5 : choice.zone === 'rear' ? tr.rear - 0.5 : tr.mid;
      p = target.root.localToWorld(new THREE.Vector3(tr ? tr.x : 0, 0.55, z));
    }
    const shell = t.data.gun.shells[t.loadedType || 'AP'];
    const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, target.root.rotation.y);
    const vel = fwd.multiplyScalar(target.speed);
    const l = leadPoint(p, vel, me.distanceTo(p), shell.velocity, this.L.leadSkill);
    return new THREE.Vector3(l.x, l.y, l.z);
  }

  // 사선이 트였나: 포구에서 표적까지 건물·땅·아군이 먼저 맞지 않는가
  lineOfFireClear(target, ctx, dist) {
    const g = this.tank.gunRay();
    const hit = ctx.world.raycast(g.pos, g.dir, dist + 6, ctx.shotTargets(this.tank));
    if (!hit) return true;
    const who = hit.object.userData && hit.object.userData.tank;
    if (who === target) return true;
    return hit.distance > dist - 2;
  }

  // 가려는 방향이 막혔으면 좌우로 조금씩 틀어 본다 (다른 전차·강·집)
  avoid(wantYaw, ctx) {
    const me = this.tank.root.position, m = ctx.world.model;
    const blocked = (x, z) => m.blockedAt(x, z, 2.6) || ctx.tanks.some((o) => o !== this.tank && (o.root.position.x - x) ** 2 + (o.root.position.z - z) ** 2 < (o.radius + 3) ** 2);
    const free = (yaw) => [6, 11].every((d) => !blocked(me.x - Math.sin(yaw) * d, me.z - Math.cos(yaw) * d));
    if (free(wantYaw)) return wantYaw;
    for (const off of [0.4, -0.4, 0.8, -0.8, 1.3, -1.3]) if (free(wantYaw + off)) return wantYaw + off;
    return wantYaw;
  }

  // 땅 위 어떤 점을 바라볼 때의 조준점 (높이 1.5 m)
  groundPoint(world, x, z) { return new THREE.Vector3(x, world.height(x, z) + 1.5, z); }

  update(dt, ctx) {
    const t = this.tank, L = this.L;
    if (!t.alive) return;
    t.updateReload(dt);
    this.alertLeft = Math.max(0, this.alertLeft - dt);
    this.sense(dt, ctx);
    const me = t.root.position;

    // ---- 표적과 교전 여부 ----
    const target = this.pickTarget();
    if (target !== this.target) this.aimSec *= 0.3;
    this.target = target;
    const dist = target ? me.distanceTo(target.root.position) : Infinity;
    const holding = this.state === 'hold';
    // 매복: 가까이 오거나 들키기(맞기) 전까지는 쏘지 않고 숨어 있음
    const allowed = target && !(holding && this.action === 'ambush' && !this.provoked && dist > L.ambushRange);
    if (allowed) this.state = 'engage';
    else if (this.state === 'engage') {
      // 적을 놓친 지 조금 지나면 하던 일로 돌아감
      const c = this.target && this.contacts.get(this.target);
      if (!this.target || !c || c.lostFor > L.resumeSec) this.state = this.plan && this.wp < this.plan.points.length ? 'route' : 'hold';
    }

    // ---- 2. 조준 ----
    let aim;
    if (allowed) aim = this.aimPointOn(target);
    else if (this.target && this.contacts.get(this.target).lostFor < L.loseSec) aim = this.groundPoint(ctx.world, ...this.xz(this.contacts.get(this.target).last));
    else if (this.alertLeft > 0 && this.alertAt) aim = this.groundPoint(ctx.world, this.alertAt.x, this.alertAt.z);
    else if (this.state === 'hold' && this.facing) aim = this.groundPoint(ctx.world, this.facing.x, this.facing.z);
    else {
      const yaw = t.root.rotation.y;
      aim = this.groundPoint(ctx.world, me.x - Math.sin(yaw) * 120, me.z - Math.cos(yaw) * 120);
    }
    // 매복 중 표적이 보이면 미리 겨눠 둠 (쏘지는 않음)
    if (!allowed && target) aim = this.aimPointOn(target);
    t.aimAt(aim, dt);

    const steady = allowed && Math.abs(t.speed) < 1;
    if (steady) this.aimSec += dt * (Math.abs(target.speed) > 1.5 ? 0.4 : 1);
    else if (!target) this.aimSec = 0;

    // ---- 3. 사격 ----
    const g = t.gunRay();
    const want = aim.clone().sub(g.pos).normalize();
    const alignDeg = Math.acos(Math.min(1, Math.max(-1, g.dir.dot(want)))) / DEG;
    const canTry = allowed && t.ready && alignDeg < L.fireAlignDeg;
    if (mayFire({
      spotted: !!allowed, visibleNow: !!allowed, ready: !!t.ready, speed: t.speed,
      alignDeg, aimSec: this.aimSec, clear: canTry && this.lineOfFireClear(target, ctx, dist),
    }, L)) {
      const shot = t.fire();
      if (shot) {
        const s = spreadDeg(this.aimSec, L) * DEG * Math.sqrt(Math.random());
        const side = new THREE.Vector3().crossVectors(shot.dir, UP).normalize();
        const axis = side.applyAxisAngle(shot.dir, Math.random() * Math.PI * 2);
        shot.dir.applyAxisAngle(axis, s).normalize();
        this.provoked = true;
        ctx.fireShot(shot);
      }
    }

    // ---- 이동 ----
    this.move(dt, ctx, target);
    Object.assign(this.debug, { state: this.state, wp: this.wp, target: target ? target.label || target.data.name : null, aimSec: this.aimSec, alignDeg });
  }

  xz(v) { return [v.x, v.z]; }

  move(dt, ctx, target) {
    const t = this.tank, L = this.L, me = t.root.position;
    let throttle = 0, steer = 0;

    if (this.reverseLeft > 0) {
      // 막혀서 못 가면 잠깐 뒤로 빼면서 튼다
      this.reverseLeft -= dt;
      throttle = -1; steer = this.reverseSteer;
    } else if (this.state === 'route' && t.mobile) {
      const goal = this.plan.points[this.wp];
      if (!this.path) {
        this.path = findPath(ctx.world.nav, me, goal) || [goal];
        this.pi = 0;
      }
      let node = this.path[this.pi];
      const dNode = Math.hypot(node.x - me.x, node.z - me.z);
      const last = this.pi >= this.path.length - 1;
      if (dNode < (last ? L.arriveRadius : L.nodeRadius)) {
        if (!last) { this.pi++; node = this.path[this.pi]; }
        else {
          // 경유점 도착
          this.wp++; this.path = null;
          if (this.wp >= this.plan.points.length) this.state = 'hold';
        }
      }
      if (this.state === 'route') {
        // 바로 앞에 움직이는 아군이 있으면 기다림 (다리 같은 좁은 길에서 엉키지 않게).
        // 앞 전차가 백기거나 4초 넘게 안 움직이면 옆으로 돌아감
        const yaw0 = t.root.rotation.y, fx = -Math.sin(yaw0), fz = -Math.cos(yaw0);
        const ahead = ctx.tanks.find((o) => {
          if (o === t) return false;
          const rx = o.root.position.x - me.x, rz = o.root.position.z - me.z, d = Math.hypot(rx, rz);
          return d < 16 && (rx * fx + rz * fz) / d > 0.8;
        });
        const wait = ahead && ahead.alive && ahead.team === t.team && (Math.abs(ahead.speed) > 0.5 || this.waitT < 4);
        this.waitT = wait ? (this.waitT || 0) + dt : 0;
        const wantYaw = this.avoid(yawTo(node.x - me.x, node.z - me.z), ctx);
        const s = steerToward(t.root.rotation.y, wantYaw);
        steer = s.steer;
        const toGoal = Math.hypot(goal.x - me.x, goal.z - me.z);
        const finalLeg = this.wp === this.plan.points.length - 1;
        throttle = wait ? 0 : s.pedal * (finalLeg && toGoal < 30 ? 0.5 : 1);
        if (wait) { steer = 0; if (t.speed > 0.5) throttle = -1; }
        if (throttle > 0 && Math.abs(t.speed) < 0.4) {
          this.stuck += dt;
          if (this.stuck > 1.6) {
            this.stuck = 0; this.reverseLeft = 1.4; this.reverseSteer = Math.random() < 0.5 ? 1 : -1;
            if (++this.unstuckCount % 2 === 0) this.path = null; // 두 번 막히면 길을 다시 찾음
          }
        } else this.stuck = 0;
      }
    } else {
      // 서 있음: 달리던 중이면 제동
      if (t.speed > 0.5) throttle = -1;
      else if (t.speed < -0.5) throttle = 1;
      // 교전 중이면 차체 정면을 적에게 (가장 두꺼운 쪽), 끝점에서는 바라볼 쪽으로
      let lookAt = null;
      if (this.state === 'engage' && target) lookAt = target.root.position;
      else if (this.state === 'hold' && this.facing) lookAt = this.facing;
      if (lookAt) {
        const s = steerToward(t.root.rotation.y, yawTo(lookAt.x - me.x, lookAt.z - me.z));
        if (Math.abs(s.diff) > (this.state === 'engage' ? 30 : 12) * DEG) steer = s.steer;
      }
    }
    t.drive(dt, throttle, steer, ctx.world, ctx.tanks);
  }
}
