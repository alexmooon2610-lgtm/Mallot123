// 전장 3D (0.3.0): 지도 모델(logic/mapgen.js)로 땅·강·다리·철도·마을·숲·바위를 만든다.
// 땅은 높이 함수로 언덕을 만들고, 탄·시선·카메라의 땅 판정은 메시 대신 높이 함수로 한다 (빠름).
import * as THREE from 'three';
import { buildMapModel } from '../logic/mapgen.js';
import { buildNavGrid } from '../logic/pathfind.js';

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// 땅 색 그림: 밭 조각, 마을 흙바닥, 도로, 철도 자갈, 강가 진흙. 캔버스 위쪽 = 북쪽
function paintGround(m) {
  const PX = 0.7; // 1 px = 1/0.7 m
  const cw = Math.round(m.W * PX), ch = Math.round(m.H * PX);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const X = (x) => (x + m.W / 2) * PX, Z = (z) => (z + m.H / 2) * PX;
  g.fillStyle = '#6f7a48';
  g.fillRect(0, 0, cw, ch);
  // 밭: 비스듬한 직사각형 조각 (그림의 밭 경계 느낌)
  const r = rng(99);
  const fieldCols = ['#76804c', '#6a7745', '#808a52', '#8c8a56', '#717c4a', '#7f7a4c', '#667242'];
  for (let i = 0; i < 260; i++) {
    const x = (r() - 0.5) * m.W, z = (r() - 0.5) * m.H;
    const w = 60 + r() * 120, d = 40 + r() * 110;
    g.save();
    g.translate(X(x), Z(z));
    g.rotate((r() - 0.5) * 0.5);
    g.fillStyle = fieldCols[(r() * fieldCols.length) | 0];
    g.fillRect(-w * PX / 2, -d * PX / 2, w * PX, d * PX);
    g.strokeStyle = 'rgba(70,72,40,0.35)';
    g.lineWidth = 1.2;
    g.strokeRect(-w * PX / 2, -d * PX / 2, w * PX, d * PX);
    g.restore();
  }
  // 잔디 얼룩
  for (let i = 0; i < 90000; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? 'rgba(70,80,40,0.25)' : 'rgba(150,150,100,0.18)';
    g.fillRect(r() * cw, r() * ch, 1 + r() * 2, 1 + r() * 2);
  }
  // 마을 흙바닥
  const T = m.def.town;
  const tc = m.toWorld(T.center);
  g.fillStyle = 'rgba(150,135,100,0.55)';
  g.beginPath();
  g.ellipse(X(tc.x), Z(tc.z), T.radius[0] * m.W * PX * 1.05, T.radius[1] * m.H * PX * 1.05, 0, 0, Math.PI * 2);
  g.fill();
  const line = (pts, width, color) => {
    g.strokeStyle = color; g.lineWidth = width * PX; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
    g.stroke();
  };
  // 강가 진흙
  line(m.river.pts, m.river.halfW * 2 + 14, '#5e5536');
  // 마을 골목
  for (const u of T.streetsU) line([m.toWorld([u, T.center[1] - T.radius[1]]), m.toWorld([u, T.center[1] + T.radius[1]])], T.streetWidth, '#9c8c6a');
  for (const v of T.streetsV) line([m.toWorld([T.center[0] - T.radius[0], v]), m.toWorld([T.center[0] + T.radius[0], v])], T.streetWidth, '#9c8c6a');
  // 도로
  for (const rd of m.roads) { line(rd.pts, rd.halfW * 2 + 2, '#7d6f50'); line(rd.pts, rd.halfW * 2, '#a39272'); }
  // 철도 자갈
  line(m.rail.pts, m.rail.halfW * 2 + 2, '#6b6a62');
  line(m.rail.pts, m.rail.halfW * 2, '#8b8a80');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 선을 따라가는 띠 메시 (강물)
function ribbon(pts, halfW, y) {
  const pos = [], idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    pos.push(pts[i].x + nx * halfW, y, pts[i].z + nz * halfW, pts[i].x - nx * halfW, y, pts[i].z - nz * halfW);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 굽은 선을 촘촘히 나눔
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  return out;
}

export function buildWorld(scene, mapDef) {
  const m = buildMapModel(mapDef);
  const nav = buildNavGrid(m);

  scene.background = new THREE.Color('#b9c9cf');
  scene.fog = new THREE.Fog('#b9c9cf', 350, 1500);
  const hemi = new THREE.HemisphereLight('#e8f0ff', '#5a5a3c', 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4dc', 2.2);
  sun.position.set(80, 120, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.near = 10; sc.far = 400;
  scene.add(sun, sun.target);

  // 땅 (언덕 높이 반영)
  const geo = new THREE.PlaneGeometry(m.W, m.H, 200, 300);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, m.height(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: paintGround(m) }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  // 강물
  const water = new THREE.Mesh(ribbon(densify(m.river.pts, 10), m.river.halfW + 3, m.waterLevel),
    new THREE.MeshPhongMaterial({ color: '#5f7f88', shininess: 80, specular: '#9fb4b8', transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
  water.receiveShadow = true;
  scene.add(water);

  const colliders = []; // 전차 충돌은 m.blockedAt으로 하고, 이건 인공지능 장애물 피하기용
  const solids = [];    // 탄·시선이 멈추는 물체 (땅은 높이 함수로 따로)

  // 다리: 상판 + 난간
  const deckMat = new THREE.MeshLambertMaterial({ color: '#7a6f60' });
  const railMat = new THREE.MeshLambertMaterial({ color: '#4d453b' });
  for (const b of m.bridges) {
    const grp = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(b.halfW * 2, 0.6, b.halfLen * 2), deckMat);
    deck.position.y = -0.27;
    deck.castShadow = deck.receiveShadow = true;
    grp.add(deck);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, b.halfLen * 2), railMat);
      rail.position.set(s * (b.halfW - 0.15), 0.5, 0);
      rail.castShadow = true;
      grp.add(rail);
    }
    // 교각
    for (const k of [-0.5, 0, 0.5]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(b.halfW * 2 - 1, 3, 1.5), deckMat);
      pier.position.set(0, -2, k * b.halfLen);
      grp.add(pier);
    }
    grp.position.set(b.x, 0, b.z);
    grp.rotation.y = Math.atan2(b.dx, b.dz);
    scene.add(grp);
    solids.push(deck);
  }

  // 철도: 침목 + 레일 두 줄 (높이를 따라 20 m씩)
  const railPts = densify(m.rail.pts, 1.4);
  const sleeper = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.16, 0.3), new THREE.MeshLambertMaterial({ color: '#4a3b2c' }), railPts.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  railPts.forEach((pt, i) => {
    const nb = railPts[Math.min(railPts.length - 1, i + 1)], pb = railPts[Math.max(0, i - 1)];
    q.setFromAxisAngle(up, Math.atan2(nb.x - pb.x, nb.z - pb.z));
    mtx.compose(new THREE.Vector3(pt.x, m.height(pt.x, pt.z) + 0.1, pt.z), q, one);
    sleeper.setMatrixAt(i, mtx);
  });
  sleeper.receiveShadow = true;
  scene.add(sleeper);
  const segPts = densify(m.rail.pts, 20);
  const railGeo = new THREE.BoxGeometry(0.12, 0.16, 1);
  const rails = new THREE.InstancedMesh(railGeo, new THREE.MeshLambertMaterial({ color: '#5c5a57' }), (segPts.length - 1) * 2);
  let ri = 0;
  for (let i = 0; i + 1 < segPts.length; i++) {
    const a = segPts[i], b = segPts[i + 1];
    const ya = m.height(a.x, a.z) + 0.26, yb = m.height(b.x, b.z) + 0.26;
    const yaw = Math.atan2(b.x - a.x, b.z - a.z), len = Math.hypot(b.x - a.x, b.z - a.z);
    const pitch = -Math.atan2(yb - ya, len);
    q.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    for (const s of [-0.72, 0.72]) {
      const mx = (a.x + b.x) / 2 + Math.cos(yaw) * s, mz = (a.z + b.z) / 2 - Math.sin(yaw) * s;
      mtx.compose(new THREE.Vector3(mx, (ya + yb) / 2, mz), q, new THREE.Vector3(1, 1, Math.hypot(len, yb - ya)));
      rails.setMatrixAt(ri++, mtx);
    }
  }
  scene.add(rails);

  // 마을 집: 벽 + 지붕 (인스턴스로 한 번에 그림)
  const H = m.houses;
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), H.length);
  const roofGeo = new THREE.ConeGeometry(0.75, 1, 4).rotateY(Math.PI / 4);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), H.length);
  const wallCols = ['#b8ab92', '#c4b8a0', '#a99d86', '#bfb29a', '#9e9480'].map((c) => new THREE.Color(c));
  const roofCols = ['#7d4b3a', '#6e4234', '#5d5a55', '#86533f'].map((c) => new THREE.Color(c));
  const rh = rng(55);
  H.forEach((h, i) => {
    const y = m.height(h.x, h.z);
    mtx.compose(new THREE.Vector3(h.x, y + h.h / 2, h.z), new THREE.Quaternion(), new THREE.Vector3(h.w, h.h, h.d));
    walls.setMatrixAt(i, mtx);
    walls.setColorAt(i, wallCols[(rh() * wallCols.length) | 0]);
    mtx.compose(new THREE.Vector3(h.x, y + h.h + 2, h.z), new THREE.Quaternion(), new THREE.Vector3(h.w * 1.45, 4, h.d * 1.45));
    roofs.setMatrixAt(i, mtx);
    roofs.setColorAt(i, roofCols[(rh() * roofCols.length) | 0]);
    colliders.push({ box: new THREE.Box3(new THREE.Vector3(h.x - h.w / 2, y, h.z - h.d / 2), new THREE.Vector3(h.x + h.w / 2, y + h.h, h.z + h.d / 2)) });
  });
  walls.castShadow = walls.receiveShadow = roofs.castShadow = true;
  walls.computeBoundingSphere();
  scene.add(walls, roofs);
  solids.push(walls);

  // 바위
  const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#8a8780' }), m.rocks.length);
  const rr = rng(31);
  m.rocks.forEach((k, i) => {
    q.setFromEuler(new THREE.Euler(rr() * 3, rr() * 3, 0));
    mtx.compose(new THREE.Vector3(k.x, m.height(k.x, k.z) + k.r * 0.4, k.z), q, new THREE.Vector3(k.r, k.r, k.r));
    rockMesh.setMatrixAt(i, mtx);
    colliders.push({ box: new THREE.Box3(new THREE.Vector3(k.x - k.r, 0, k.z - k.r), new THREE.Vector3(k.x + k.r, k.r * 2, k.z + k.r)) });
  });
  rockMesh.castShadow = rockMesh.receiveShadow = true;
  rockMesh.computeBoundingSphere();
  scene.add(rockMesh);
  solids.push(rockMesh);

  // 숲 (나무는 시야만 가리고 탄은 통과: 0.0.1 단순화). trees = 인공지능 시선 판정용
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 4), new THREE.MeshLambertMaterial({ color: '#5b4632' }), m.trees.length);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(2.8, 8.5, 7), new THREE.MeshLambertMaterial({ color: '#ffffff' }), m.trees.length);
  const leafCols = ['#4d6a34', '#46622f', '#56733a', '#3f5a2b'].map((c) => new THREE.Color(c));
  const trees = [];
  m.trees.forEach((t, i) => {
    const y = m.height(t.x, t.z);
    mtx.compose(new THREE.Vector3(t.x, y + 2 * t.s, t.z), new THREE.Quaternion(), new THREE.Vector3(t.s, t.s, t.s));
    trunks.setMatrixAt(i, mtx);
    mtx.compose(new THREE.Vector3(t.x, y + 7.2 * t.s, t.z), new THREE.Quaternion(), new THREE.Vector3(t.s, t.s, t.s));
    crowns.setMatrixAt(i, mtx);
    crowns.setColorAt(i, leafCols[i % leafCols.length]);
    trees.push({ x: t.x, z: t.z, r: t.r, h: y + t.h });
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);

  // ---- 땅 판정 (높이 함수) ----
  const ray = new THREE.Raycaster();
  // 광선이 땅에 닿는 곳: 4 m 걸음으로 가다가 땅 밑으로 들어가면 반씩 좁혀 찾음
  function terrainHit(origin, dir, far) {
    const step = 4;
    let prevT = 0;
    let prevAbove = origin.y - m.height(origin.x, origin.z);
    if (prevAbove < 0) return { distance: 0, point: origin.clone() };
    for (let t = step; t <= far + step; t += step) {
      const tt = Math.min(t, far);
      const x = origin.x + dir.x * tt, y = origin.y + dir.y * tt, z = origin.z + dir.z * tt;
      const above = y - m.height(x, z);
      if (above < 0) {
        let lo = prevT, hi = tt;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          const a2 = origin.y + dir.y * mid - m.height(origin.x + dir.x * mid, origin.z + dir.z * mid);
          if (a2 < 0) hi = mid; else lo = mid;
        }
        return { distance: hi, point: origin.clone().addScaledVector(dir, hi) };
      }
      prevT = tt; prevAbove = above;
      if (tt >= far) break;
    }
    return null;
  }

  // 메시(건물·전차 등)와 땅 중 먼저 닿는 곳. meshes가 없으면 solids만
  function raycast(origin, dir, far, meshes = solids, minDist = 0) {
    ray.set(origin, dir);
    ray.far = far;
    const hits = ray.intersectObjects(meshes, false).filter((h) => h.distance > minDist);
    const th = terrainHit(origin, dir, far);
    const mh = hits[0];
    if (th && th.distance > minDist && (!mh || th.distance < mh.distance)) {
      const point = th.point;
      return { distance: th.distance, point, object: ground, water: m.waterAt(point.x, point.z) };
    }
    return mh ? { ...mh } : null;
  }

  // 두 점 사이 시선이 언덕에 가리는가
  function terrainBlocks(a, b) {
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const n = Math.floor(len / 8);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (y < m.height(x, z) + 0.3) return true;
    }
    return false;
  }

  return { model: m, nav, sun, ground, water, colliders, solids, trees, raycast, terrainBlocks, height: m.height };
}
