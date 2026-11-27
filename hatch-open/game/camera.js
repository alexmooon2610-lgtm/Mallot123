// 시점: 3인칭(기본)과 포수 조준기. 조준점(화면 가운데가 가리키는 곳)도 여기서 구한다.
import * as THREE from 'three';

const DEG = Math.PI / 180;

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;          // 0 = −Z(북쪽)를 봄
    this.pitch = -8 * DEG;
    this.dist = 11;
    this.mode = 'third';   // 'third' | 'sight'
    this.sens = 0.0022;
    this.ray = new THREE.Raycaster();
  }

  look(dx, dy) {
    const s = this.sens * (this.mode === 'sight' ? 0.3 : 1);
    this.yaw -= dx * s;
    this.pitch = Math.max(-35 * DEG, Math.min(25 * DEG, this.pitch - dy * s));
  }

  dirVec() {
    return new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
  }

  update(tank, solids) {
    const cam = this.camera;
    const dir = this.dirVec();
    if (this.mode === 'sight') {
      cam.fov = 14; // 약 4배 확대 (임시)
      cam.position.copy(tank.sightWorld());
    } else {
      cam.fov = 60;
      const pivot = tank.turretTopWorld();
      const want = pivot.clone().addScaledVector(dir, -this.dist).add(new THREE.Vector3(0, 1.2, 0));
      // 카메라가 땅이나 건물 속으로 들어가지 않게
      this.ray.set(pivot, want.clone().sub(pivot).normalize());
      this.ray.far = pivot.distanceTo(want);
      const h = this.ray.intersectObjects(solids, false);
      if (h.length) want.copy(h[0].point).addScaledVector(dir, 0.6);
      want.y = Math.max(want.y, 0.8);
      cam.position.copy(want);
    }
    cam.updateProjectionMatrix();
    cam.lookAt(cam.position.clone().add(dir));
  }

  // 화면 가운데가 가리키는 월드 위치 (없으면 1 km 앞)
  aimPoint(targets) {
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    this.ray.set(cam.position, dir);
    this.ray.far = 1500;
    const h = this.ray.intersectObjects(targets, false);
    // 3인칭에서 카메라와 전차 사이에 걸린 것은 건너뛴다
    const minDist = this.mode === 'third' ? this.dist : 2;
    const hit = h.find((x) => x.distance > minDist);
    return hit ? hit.point : cam.position.clone().addScaledVector(dir, 1000);
  }
}
