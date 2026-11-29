// 효과: 포구 화염, 착탄 먼지·불꽃, 간단한 소리 (Web Audio로 합성, 파일 없음).
import * as THREE from 'three';

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.audio = null;
  }

  startAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !this.audio) this.audio = new AC();
      if (this.audio && this.audio.state === 'suspended') this.audio.resume().catch(() => {});
    } catch (_) { this.audio = null; }
  }

  boom(volume = 1, low = 90) {
    const ac = this.audio;
    if (!ac) return;
    const len = 0.6;
    const buf = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = low * 10;
    const g = ac.createGain();
    g.gain.value = 0.5 * volume;
    src.connect(f).connect(g).connect(ac.destination);
    src.start();
  }

  puff(pos, color, size, life) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(size, 8, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    m.position.copy(pos);
    this.scene.add(m);
    this.items.push({ m, life, age: 0, grow: 1.6 });
  }

  muzzle(pos, dir) {
    this.puff(pos.clone().addScaledVector(dir, 0.6), '#ffcf6b', 0.5, 0.12);
    this.puff(pos.clone().addScaledVector(dir, 1.4), '#cfc8b8', 0.45, 0.7);
    this.boom(1, 80);
  }

  impact(pos, kind) {
    if (kind === 'water') {
      // 물보라 (0.3.0): 흰 물기둥
      this.puff(pos, '#e6eef0', 0.8, 0.9);
      this.puff(pos.clone().add({ x: 0, y: 1.5, z: 0 }), '#cfdde0', 0.6, 1.4);
    } else if (kind === 'ground') {
      this.puff(pos, '#8c7a5a', 1.0, 1.2);
    } else if (kind === 'ricochet') {
      this.puff(pos, '#fff2b0', 0.25, 0.25);
    } else if (kind === 'pen') {
      this.puff(pos, '#ff9a3c', 0.6, 0.3);
      this.puff(pos, '#555048', 1.0, 1.6);
    } else {
      this.puff(pos, '#ffe08a', 0.4, 0.2);
      this.puff(pos, '#9a948a', 0.7, 0.8);
    }
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.life;
      it.m.scale.setScalar(1 + t * it.grow);
      it.m.material.opacity = 0.7 * (1 - t) * (1 - t);
      it.m.position.y += dt * 0.6;
      if (t >= 1) {
        this.scene.remove(it.m);
        it.m.geometry.dispose();
        it.m.material.dispose();
        this.items.splice(i, 1);
      }
    }
  }
}
