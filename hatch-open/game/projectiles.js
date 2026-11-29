// 포탄: 비행(중력 포함)과 충돌 검사. 맞은 뒤의 판정은 combat.js가 한다.
import * as THREE from 'three';

const G = 9.81;
const MAX_LIFE = 4; // 초

export class Projectiles {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.tracerGeo = new THREE.CylinderGeometry(0.05, 0.05, 6, 6).rotateX(Math.PI / 2);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: '#ffd27a' });
  }

  spawn(shot) {
    const vel = shot.dir.clone().multiplyScalar(shot.shell.velocity);
    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
    mesh.position.copy(shot.pos);
    mesh.lookAt(shot.pos.clone().add(vel));
    this.scene.add(mesh);
    this.list.push({ ...shot, vel, mesh, life: 0 });
  }

  // targets: 탄이 맞을 수 있는 메시 목록 (발사한 전차는 빼고 넘김)
  // world.raycast: 메시와 땅(높이 함수) 중 먼저 닿는 곳 (0.3.0)
  update(dt, getTargets, onHit, world) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const start = p.mesh.position.clone();
      p.vel.y -= G * dt;
      const end = start.clone().addScaledVector(p.vel, dt);
      const seg = end.clone().sub(start);
      const len = seg.length();
      const hit = world.raycast(start, seg.normalize(), len, getTargets(p.owner));
      p.life += dt;
      if (hit) {
        onHit(p, hit, seg.clone());
        this.remove(i);
      } else if (p.life > MAX_LIFE) {
        this.remove(i);
      } else {
        p.mesh.position.copy(end);
        p.mesh.lookAt(end.clone().add(p.vel));
      }
    }
  }

  remove(i) {
    this.scene.remove(this.list[i].mesh);
    this.list.splice(i, 1);
  }
}
