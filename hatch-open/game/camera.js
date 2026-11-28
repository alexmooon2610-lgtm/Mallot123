// 시점: 3인칭(기본), 해치 노출(0.1.1), 포수 조준기.
// yaw/pitch = 사수가 "돌리고 싶은" 조준 방향 (마우스로 움직임). 포탑은 이 방향을 선회 속도대로 따라간다.
// 포수 조준기는 포에 붙어 있으므로 화면도 포와 똑같은 속도로 돈다 (0.0.3).
import * as THREE from 'three';

const DEG = Math.PI / 180;
const SIGHT_LEAD_MAX = 1.5 * DEG; // 조준기에서 목표 방향이 실제 포보다 앞서 나갈 수 있는 최대 각 (임시, 0.0.4: 6° → 1.5°)
const SIGHT_SENS = 0.15;            // 조준기 마우스 감도 배율 (3인칭 대비, 임시. 0.0.4: 0.3 → 0.15)

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;          // 0 = −Z(북쪽)를 봄
    this.pitch = -8 * DEG;
    this.dist = 11;
    this.mode = 'third';   // 'third' | 'hatch' | 'sight'
    this.sens = 0.0022;
    this.ray = new THREE.Raycaster();
    this.gunDir = new THREE.Vector3(0, 0, -1);
  }

  look(dx, dy) {
    const s = this.sens * (this.mode === 'sight' ? SIGHT_SENS : 1);
    this.yaw -= dx * s;
    this.pitch = Math.max(-35 * DEG, Math.min(25 * DEG, this.pitch - dy * s));
  }

  static dirFrom(yaw, pitch) {
    return new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  dirVec() { return CameraRig.dirFrom(this.yaw, this.pitch); }

  // 조준기 모드: 목표 방향이 실제 포 방향에서 너무 멀리 앞서가지 않게 붙잡아 둔다.
  // (마우스를 계속 밀어도 목표만 저 멀리 가 있고 포는 한참 뒤처지는 일이 없도록)
  clampLead(gunDir) {
    const gYaw = Math.atan2(-gunDir.x, -gunDir.z);
    const gPitch = Math.asin(Math.max(-1, Math.min(1, gunDir.y)));
    let dy = Math.atan2(Math.sin(this.yaw - gYaw), Math.cos(this.yaw - gYaw));
    dy = Math.max(-SIGHT_LEAD_MAX, Math.min(SIGHT_LEAD_MAX, dy));
    this.yaw = gYaw + dy;
    this.pitch = gPitch + Math.max(-SIGHT_LEAD_MAX, Math.min(SIGHT_LEAD_MAX, this.pitch - gPitch));
  }

  // 3인칭이 아닌 상태로 들어갈 때: 목표 방향을 지금 포 방향에서 시작
  syncToGun(gunDir) {
    this.yaw = Math.atan2(-gunDir.x, -gunDir.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, gunDir.y)));
  }

  update(tank, solids) {
    const cam = this.camera;
    let viewDir;
    if (this.mode === 'sight') {
      // 조준기는 포에 고정: 화면 방향 = 지금 포가 실제로 향한 방향
      cam.fov = 14; // 약 4배 확대 (임시)
      cam.position.copy(tank.sightWorld());
      viewDir = tank.gunRay().dir;
    } else if (this.mode === 'hatch') {
      // 해치 노출: 전차장 머리 자리(cam_hatch)에서 마우스로 둘러봄. 포탑은 3인칭처럼 시선을 따라감
      cam.fov = 60;
      cam.position.copy(tank.hatchWorld());
      viewDir = this.dirVec();
    } else {
      cam.fov = 60;
      viewDir = this.dirVec();
      const pivot = tank.turretTopWorld();
      const want = pivot.clone().addScaledVector(viewDir, -this.dist).add(new THREE.Vector3(0, 1.2, 0));
      // 카메라가 땅이나 건물 속으로 들어가지 않게
      this.ray.set(pivot, want.clone().sub(pivot).normalize());
      this.ray.far = pivot.distanceTo(want);
      const h = this.ray.intersectObjects(solids, false);
      if (h.length) want.copy(h[0].point).addScaledVector(viewDir, 0.6);
      want.y = Math.max(want.y, 0.8);
      cam.position.copy(want);
    }
    cam.updateProjectionMatrix();
    cam.lookAt(cam.position.clone().add(viewDir));
  }

  // 사수가 노리는 월드 위치: 카메라 위치에서 "목표 방향"으로 쏜 광선이 닿는 곳 (없으면 1 km 앞)
  aimPoint(targets) {
    const cam = this.camera;
    const dir = this.dirVec();
    this.ray.set(cam.position, dir);
    this.ray.far = 1500;
    const h = this.ray.intersectObjects(targets, false);
    // 3인칭에서 카메라와 전차 사이에 걸린 것은 건너뛴다
    const minDist = this.mode === 'third' ? this.dist : 2;
    const hit = h.find((x) => x.distance > minDist);
    return hit ? hit.point : cam.position.clone().addScaledVector(dir, 1000);
  }
}
