// 바퀴·궤도 굴리기 (Three.js 쪽). 모델 안의 extras(userData)를 읽어서 움직인다.
// 규약: 프로젝트 문서 "전차 바퀴·궤도 굴리기 규약". 계산은 logic/rolling.js.
import * as THREE from 'three';
import { trackSpeeds, pathTable, pointAt, hornT } from '../logic/rolling.js';

const sideOf = (name) => (/_L(_|$)/.test(name) ? 'L' : /_R(_|$)/.test(name) ? 'R' : null);

export class Rolling {
  // model: 전차 모델(gltf.scene 복제본). 굴리기 정보가 없는 옛 모델이면 enabled = false
  constructor(model) {
    this.wheels = [];
    this.tracks = {};
    let spacing = null;
    model.traverse((o) => {
      const u = o.userData || {};
      if (u.rolling && spacing == null) spacing = u.rolling.trackSpacing;
      if (u.roll && u.roll.radius) {
        const side = sideOf(o.name);
        if (side) this.wheels.push({ obj: o, radius: u.roll.radius, side });
      }
      if (u.track && u.track.path && !this.tracks[u.track.side]) {
        this.tracks[u.track.side] = { node: o, info: u.track };
      }
    });
    this.spacing = spacing ?? 2.4;

    for (const side of ['L', 'R']) {
      const t = this.tracks[side];
      if (!t) continue;
      t.table = pathTable(t.info.path);
      t.loop = t.info.loopLength;
      t.shift = 0;
      // 궤도 띠 재질의 텍스처 (좌우가 서로 다른 Texture 객체여야 함)
      t.node.traverse((o) => {
        if (o.isMesh && o.material && o.material.name === 'track_' + side && o.material.map && !t.map) {
          // 다른 전차와 텍스처를 공유하지 않도록 이 전차 것만 복제
          o.material = o.material.clone();
          o.material.map = o.material.map.clone();
          o.material.map.wrapS = THREE.RepeatWrapping;
          o.material.map.needsUpdate = true;
          t.map = o.material.map;
        }
      });
      // 가이드 혼: 이름 끝 번호 순서대로
      const horns = [];
      t.node.traverse((o) => {
        const m = /_horn_(\d+)$/.exec(o.name);
        if (m && o !== t.node) horns.push({ obj: o, k: Number(m[1]) });
      });
      horns.sort((a, b) => a.k - b.k);
      t.horns = horns;
    }
    this.enabled = this.wheels.length > 0 || Object.keys(this.tracks).length > 0;
  }

  // speed: 차체 앞으로 속도 (m/s), turnVel: 선회 각속도 (rad/s, + = 왼쪽)
  update(dt, speed, turnVel) {
    if (!this.enabled) return;
    const v = trackSpeeds(speed, turnVel, this.spacing);
    const d = { L: v.L * dt, R: v.R * dt };
    if (Math.abs(d.L) < 1e-6 && Math.abs(d.R) < 1e-6) return; // 멈춰 있으면 아무것도 안 함

    for (const w of this.wheels) w.obj.rotation.x -= d[w.side] / w.radius;

    for (const side of ['L', 'R']) {
      const t = this.tracks[side];
      if (!t) continue;
      if (t.map) t.map.offset.x -= d[side] / t.loop;
      t.shift += d[side];
      t.shift %= t.loop;
      const n = t.horns.length;
      const count = t.info.hornCount || n;
      for (const h of t.horns) {
        const p = pointAt(t.table, hornT(h.k, t.info.hornPhase || 0, t.loop, count, t.shift));
        h.obj.position.set(p.x, p.y, p.z);
        h.obj.rotation.set(Math.atan2(-p.dY, p.dZ), 0, 0);
      }
    }
  }
}
