// 맵: 땅, 하늘, 빛, 장애물(건물·바위·나무). 0.0.1은 평지.
import * as THREE from 'three';

export const MAP_HALF = 400; // 맵 한 변 800 m

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6f7a48';
  g.fillRect(0, 0, 256, 256);
  // 잔디 얼룩
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? 'rgba(90,100,55,0.35)' : 'rgba(140,140,90,0.25)';
    g.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 4, 2 + rnd() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(160, 160);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(scene) {
  scene.background = new THREE.Color('#b9c9cf');
  scene.fog = new THREE.Fog('#b9c9cf', 250, 900);

  const hemi = new THREE.HemisphereLight('#e8f0ff', '#5a5a3c', 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4dc', 2.2);
  sun.position.set(80, 120, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -60; sc.right = sc.top = 60; sc.near = 10; sc.far = 400;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2),
    new THREE.MeshLambertMaterial({ map: grassTexture() }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  // 장애물: 충돌용 상자 목록과 탄 판정용 메시 목록
  const colliders = []; // {box: THREE.Box3}
  const solids = [ground]; // 탄이 멈추는 물체

  const wallMat = new THREE.MeshLambertMaterial({ color: '#b8ab92' });
  const roofMat = new THREE.MeshLambertMaterial({ color: '#7d4b3a' });
  const rockMat = new THREE.MeshLambertMaterial({ color: '#8a8780' });
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#5b4632' });
  const leafMat = new THREE.MeshLambertMaterial({ color: '#4d6a34' });

  const addBox = (mesh) => {
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    mesh.updateMatrixWorld();
    colliders.push({ box: new THREE.Box3().setFromObject(mesh) });
    solids.push(mesh);
  };

  // 작은 마을 (시가지 맛보기)
  const houses = [
    [40, -90, 12, 8, 10], [62, -96, 10, 7, 9], [40, -120, 14, 9, 8],
    [-55, -150, 12, 10, 10], [-30, -175, 10, 8, 12], [70, -165, 12, 10, 9],
  ];
  for (const [x, z, w, h, d] of houses) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    wall.position.set(x, h / 2, z);
    addBox(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 4, 4), roofMat);
    roof.position.set(x, h + 2, z);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    scene.add(roof);
  }

  // 바위
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const r = 1.5 + rnd() * 2.5;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rockMat);
    rock.position.set((rnd() - 0.5) * 500, r * 0.5, (rnd() - 0.5) * 500);
    if (rock.position.length() < 30) continue;
    rock.rotation.set(rnd() * 3, rnd() * 3, 0);
    addBox(rock);
  }

  // 숲 (나무는 시야만 가리고 탄은 통과: 0.0.1 단순화). trees = 인공지능 시선 판정용 (0.1.0)
  const trees = [];
  for (let i = 0; i < 140; i++) {
    const cx = -150 + (rnd() - 0.5) * 120, cz = -40 + (rnd() - 0.5) * 160;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 4), trunkMat);
    trunk.position.y = 2;
    const crownR = 2.2 + rnd(), crownH = 7 + rnd() * 3;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(crownR, crownH, 7), leafMat);
    crown.position.y = 7;
    trees.push({ x: cx, z: cz, r: crownR * 0.8, h: 7 + crownH * 0.25 });
    tree.add(trunk, crown);
    tree.position.set(cx, 0, cz);
    tree.traverse((o) => { o.castShadow = true; });
    scene.add(tree);
  }

  return { sun, ground, colliders, solids, trees };
}
