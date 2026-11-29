// 전차 데이터 표. 엔진(Three.js / Unity)과 무관한 순수 데이터.
// 값 옆 주석의 "출처"는 프로젝트 문서 "땅크 게임 전차 데이터 (미·소·독)"(영문 위키백과) 기준.
// "임시"라고 적힌 값은 출처를 아직 확인하지 못한 시험용 값이다. 고증 확인 후 바꿀 것.

export const GAME = {
  speedScale: 1.5,        // 임시: "전차 속도는 현실보다 빠르게" 결정의 배율
  ricochetAngle: 70,      // 임시: 이 각도(도, 면 법선 기준) 이상이면 도탄
  overmatchRatio: 3,      // 임시: 구경이 장갑 두께의 3배 이상이면 도탄 없음
  linerPerZone: 100,      // 임시: 라이너 체력, 구역당 (수치는 나중에 정하기로 함)
  vulnerabilityStep: 0.5, // 임시: 같은 구역을 다시 맞을 때마다 피해 +50%
  gearDamageMult: 0.5,    // 임시: 바퀴·서스펜션을 맞고 관통했을 때 라이너 피해 배율 (궤도는 끊어짐)
};

export const SHELLS = {
  AP: { label: '철갑탄 (AP)', short: 'AP' },
  HE: { label: '고폭탄 (HE)', short: 'HE' },
};

export const TANKS = {
  pz4g: {
    id: 'pz4g',
    name: '4호 전차 G형',
    nation: '독일',
    cls: '중형',
    model: 'assets/pz4g.glb',
    // 장갑 (mm). 출처: 4호 H형 값을 빌려 씀 (G형 값은 확인 필요 → 임시)
    armor: {
      hull: { front: 80, side: 30, rear: 20, top: 10 },
      turret: { front: 50, side: 30, rear: 30, top: 10 },
      mantlet: 50, // 임시
    },
    mobility: {
      maxSpeedKmh: 40,    // 출처: 4호 H형 38~42 km/h의 중간값
      reverseKmh: 12,     // 임시
      accel: 3.0,         // 임시 (m/s²)
      brakeDecel: 6.0,    // 임시: 반대로 밟을 때 감속 (m/s²)
      coastDecel: 1.3,    // 임시: 페달 뗐을 때 관성 감속 (m/s²)
      hullTurnAccelDeg: 45, // 임시: 차체 선회 각가속도 (도/초²)
      hullTurnDeg: 32,    // 임시 (도/초)
      turretTraverseDeg: 14, // 임시 (도/초). 선회 방식: 전기식(발전기)
      turretAccelDeg: 18,    // 임시 (도/초²). 클수록 빨리 붙고 빨리 멈춤
      traverseType: '보조동력', // 확인 필요 (기획 메모 예시)
    },
    gun: {
      name: '7.5 cm KwK 40 L/43',  // 출처: 3D 모델 사양서
      caliber: 75,
      elevMin: -8, elevMax: 20,    // 출처: 3D 모델 사양서
      elevSpeedDeg: 6, elevAccelDeg: 14, // 임시: 포 부앙 속도·가속
      reloadSec: 6.0,              // 임시
      shells: {
        AP: { pen: 90, velocity: 740, damage: 40 }, // 임시
        HE: { pen: 10, velocity: 550, damage: 15 }, // 임시
      },
    },
  },

  t34_1942: {
    id: 't34_1942',
    name: 'T-34 1942년형',
    nation: '소련',
    cls: '중형',
    model: 'assets/t34_1942.glb',
    // 장갑 (mm). 출처: T-34 1941년형 값 (1942년형은 확인 필요)
    armor: {
      hull: { front: 45, side: 40, rear: 40, top: 20 },
      turret: { front: 45, side: 45, rear: 45, top: 20 },
      mantlet: 45, // 임시
    },
    mobility: {
      maxSpeedKmh: 53,    // 출처
      reverseKmh: 12,     // 임시
      accel: 3.2,         // 임시
      brakeDecel: 6.0,    // 임시
      coastDecel: 1.3,    // 임시
      hullTurnAccelDeg: 45, // 임시
      hullTurnDeg: 34,    // 임시
      turretTraverseDeg: 16, // 임시. 선회 방식: 전기식(출처: 1941년형)
      turretAccelDeg: 18,    // 임시
      traverseType: '주엔진 연동', // 확인 필요
    },
    gun: {
      name: '76.2 mm F-34',       // 출처
      caliber: 76.2,
      elevMin: -5, elevMax: 30,   // 출처: 3D 모델 사양서
      elevSpeedDeg: 6, elevAccelDeg: 14, // 임시
      reloadSec: 6.5,             // 임시
      shells: {
        AP: { pen: 70, velocity: 660, damage: 40 }, // 임시
        HE: { pen: 10, velocity: 520, damage: 15 }, // 임시
      },
    },
  },
};
