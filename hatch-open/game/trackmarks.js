// 궤도 자국: 땅 위에 납작한 사각형을 찍는다. 오래된 것부터 덮어쓴다 (링 버퍼).
import * as THREE from 'three';

export class TrackMarks {
  constructor(scene, max = 4000) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#3e3424', transparent: true, opacity: 0.42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.max = max;
    this.next = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.s = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  // 월드 위치 pos에 yaw 방향으로, 폭 width·길이 len 자국 하나. heightAt = 땅 높이 함수 (0.3.0)
  stamp(pos, yaw, width, len) {
    this.q.setFromAxisAngle(this.up, yaw);
    this.s.set(width, 1, len);
    this.m.compose(new THREE.Vector3(pos.x, (this.heightAt ? this.heightAt(pos.x, pos.z) : 0) + 0.04, pos.z), this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.next = (this.next + 1) % this.max;
    this.mesh.count = Math.min(this.max, this.mesh.count + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
