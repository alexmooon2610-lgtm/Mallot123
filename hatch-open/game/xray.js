// O키 투시 화면 (0.2.0, 워썬더 부품 투시 참고): 내 전차를 반투명으로 그려
//   - 차체·포탑 면은 맞은 구역(전면·측면·후면·상부)의 라이너 체력 색
//   - 궤도·포신·관측창, 안쪽 엔진·조준기·무전기 상자는 부품 상태 색
// 색 단계: 무색(정상) → 노랑 → 주황 → 빨강. 구역 판정 규칙은 logic/armor.js zoneFromLocalNormal과 같음.
import * as THREE from 'three';
import { PART_RULES } from '../data/parts.js';
import { levelOf, partLevel } from '../logic/parts.js';
import { ZONES } from '../logic/liner.js';

export const LEVEL_COLOR = {
  ok: '#e8e6dc', light: '#f2d14b', heavy: '#f08a2c', critical: '#e0453a', broken: '#c4241a',
};
const LEVEL_ALPHA = { ok: 0.35, light: 0.7, heavy: 0.8, critical: 0.9, broken: 0.95 };

const ZONE_VERT = `
uniform mat3 uFrameInv;
varying vec3 vFrameN;
varying vec3 vViewN;
varying vec3 vViewPos;
void main() {
  vec3 wn = normalize(mat3(modelMatrix) * normal);
  vFrameN = uFrameInv * wn;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vViewN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;
// 구역 순서: 0 전면, 1 측면, 2 후면, 3 상부 (ZONES와 같음)
const ZONE_FRAG = `
uniform vec3 uColors[4];
uniform float uAlpha[4];
varying vec3 vFrameN;
varying vec3 vViewN;
varying vec3 vViewPos;
void main() {
  vec3 n = normalize(vFrameN);
  vec3 c; float a;
  if (n.y > 0.75) { c = uColors[3]; a = uAlpha[3]; }
  else if (abs(n.z) >= abs(n.x)) {
    if (n.z < 0.0) { c = uColors[0]; a = uAlpha[0]; } else { c = uColors[2]; a = uAlpha[2]; }
  } else { c = uColors[1]; a = uAlpha[1]; }
  float fres = 1.0 - abs(dot(normalize(-vViewPos), normalize(vViewN)));
  gl_FragColor = vec4(c, a * (0.18 + 0.82 * fres * fres));
}`;

function zoneMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: ZONE_VERT, fragmentShader: ZONE_FRAG,
    uniforms: {
      uFrameInv: { value: new THREE.Matrix3() },
      uColors: { value: [0, 1, 2, 3].map(() => new THREE.Color()) },
      uAlpha: { value: [0.3, 0.3, 0.3, 0.3] },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

const under = (o, name) => { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; };
const startsUnder = (o, pre) => { for (let p = o; p; p = p.parent) if (p.name && p.name.startsWith(pre)) return p.name; return null; };

export class XRay {
  constructor(templates) {
    this.templates = templates; // 전차 id → 원본 모델 (Tank가 쓰기 전의 깨끗한 것)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1.5, 0.1, 100);
    this.open = false;
    this.az = 0.7;
    this.forId = null;
  }

  build(tank) {
    if (this.root) this.scene.remove(this.root);
    const src = this.templates[tank.data.id];
    const m = src.clone(true);
    this.root = m;
    this.forId = tank.data.id;
    this.turret = m.getObjectByName('turret');
    this.gun = this.turret.getObjectByName('gun');
    this.hullMat = zoneMaterial();
    this.turretMat = zoneMaterial();
    const basic = (opacity) => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    this.partMats = { trackL: basic(0.55), trackR: basic(0.55), barrel: basic(0.7), vision: basic(0.9) };
    const faint = basic(0.06);
    faint.color.set('#c9d2c0');
    const meshes = [];
    m.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      const tr = startsUnder(o, 'track_');
      if (tr) o.material = this.partMats[tr.startsWith('track_L') ? 'trackL' : 'trackR'];
      else if (startsUnder(o, 'running_gear_') || startsUnder(o, 'detail_')) o.material = faint;
      else if (o.name === 'gun_barrel' || o.name === 'gun_bore') o.material = this.partMats.barrel;
      else if (startsUnder(o, 'vision_')) o.material = this.partMats.vision;
      else o.material = under(o, 'turret') ? this.turretMat : this.hullMat;
      o.castShadow = o.receiveShadow = false;
    }
    // 안쪽 부품 상자 (엔진·조준기·무전기): 늘 보이게 깊이 검사 없이 맨 위에
    this.boxes = [];
    m.traverse((o) => {
      const h = o.userData && o.userData.hitbox;
      if (!h) return;
      const geo = new THREE.BoxGeometry(...h.size);
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthTest: false });
      const box = new THREE.Mesh(geo, mat);
      box.renderOrder = 10;
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: '#111', depthTest: false }));
      edge.renderOrder = 11;
      box.add(edge);
      o.add(box);
      this.boxes.push({ part: h.part, mat });
    });
    this.scene.add(m);
    const bb = new THREE.Box3().setFromObject(m);
    this.center = bb.getCenter(new THREE.Vector3());
    this.radius = bb.getSize(new THREE.Vector3()).length() * 0.5;
  }

  // 플레이어 전차 상태를 색으로 옮기고, 패널 자리에 그린다
  render(dt, tank, viewEl) {
    if (!this.open) return;
    if (this.forId !== tank.data.id) this.build(tank);
    const L = PART_RULES.levels;

    // 포탑·포 각도 맞추기
    this.turret.rotation.y = tank.turretYaw;
    this.gun.rotation.x = tank.gunPitch;
    this.root.updateMatrixWorld(true);

    // 구역 색 = 라이너 체력 단계
    ZONES.forEach((z, i) => {
      const lv = levelOf(tank.liner.zones[z] / tank.liner.max, L);
      for (const mat of [this.hullMat, this.turretMat]) {
        mat.uniforms.uColors.value[i].set(LEVEL_COLOR[lv]);
        mat.uniforms.uAlpha.value[i] = LEVEL_ALPHA[lv];
      }
    });
    const inv = new THREE.Matrix4();
    this.hullMat.uniforms.uFrameInv.value.setFromMatrix4(inv.copy(this.root.matrixWorld).invert());
    this.turretMat.uniforms.uFrameInv.value.setFromMatrix4(inv.copy(this.turret.matrixWorld).invert());
    // 부품 색
    for (const [id, mat] of Object.entries(this.partMats)) mat.color.set(LEVEL_COLOR[partLevel(tank.parts[id], L)]);
    const blink = (performance.now() / 300) % 2 < 1;
    for (const b of this.boxes) {
      const p = tank.parts[b.part];
      const lv = partLevel(p, L);
      b.mat.color.set(p.fire > 0 && blink ? '#ffb020' : LEVEL_COLOR[lv]);
    }

    // 천천히 돌며 비스듬히 위에서 봄
    this.az += dt * 0.35;
    const r = this.radius * 2.6;
    this.camera.position.set(
      this.center.x + Math.sin(this.az) * r * 0.9,
      this.center.y + r * 0.45,
      this.center.z + Math.cos(this.az) * r * 0.9,
    );
    this.camera.lookAt(this.center);

    // 투시 화면은 자기 캔버스에 따로 그린다 (화면 위 금·조준기 그늘에 가리지 않게)
    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.setClearColor('#151a14', 1);
      this.renderer.domElement.style.display = 'block';
      viewEl.append(this.renderer.domElement);
    }
    const w = viewEl.clientWidth, h = viewEl.clientHeight;
    if (w < 2) return;
    if (this.w !== w || this.h !== h) {
      this.w = w; this.h = h;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  }
}
