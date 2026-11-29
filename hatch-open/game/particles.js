// 연기·먼지 입자. 스프라이트를 미리 만들어 두고 돌려쓴다 (풀).
import * as THREE from 'three';

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Particles {
  constructor(scene, max = 900) {
    this.tex = softTexture();
    this.pool = [];
    this.live = [];
    for (let i = 0; i < max; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false }));
      s.visible = false;
      scene.add(s);
      this.pool.push(s);
    }
  }

  // o: { pos, vel, size, grow, life, color, opacity, drag, rise, additive }
  spawn(o) {
    const s = this.pool.pop();
    if (!s) return; // 입자가 모자라면 그냥 건너뜀
    s.visible = true;
    s.position.copy(o.pos);
    s.material.color.set(o.color);
    // 불꽃처럼 빛나는 입자는 가산 혼합 (0.2.0)
    const blend = o.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (s.material.blending !== blend) { s.material.blending = blend; s.material.needsUpdate = true; }
    s.material.opacity = o.opacity;
    s.material.rotation = Math.random() * Math.PI * 2;
    s.scale.setScalar(o.size);
    this.live.push({ s, vel: o.vel.clone(), size: o.size, grow: o.grow, life: o.life, age: 0,
      opacity: o.opacity, drag: o.drag ?? 1.2, rise: o.rise ?? 0 });
  }

  update(dt) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.s.visible = false;
        this.pool.push(p.s);
        this.live.splice(i, 1);
        continue;
      }
      p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.vel.y += p.rise * dt;
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.size + p.grow * t);
      p.s.material.opacity = p.opacity * (1 - t) * Math.min(1, p.age * 8);
    }
  }
}
