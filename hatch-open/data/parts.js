// 부품(모듈) 수치. 엔진과 무관한 순수 데이터. 전부 "임시" (시험 플레이로 맞출 값, 고증은 나중에).

// 부품 목록: 화면 아래 아이콘 줄의 순서이기도 하다. icon: false면 아이콘 줄에 안 나옴 (부품으로는 그대로 동작)
export const PARTS = [
  { id: 'engine', label: '엔진', hp: 100 },
  { id: 'trackL', label: '왼쪽 궤도', hp: 100 },
  { id: 'trackR', label: '오른쪽 궤도', hp: 100 },
  { id: 'barrel', label: '포신', hp: 100 },
  { id: 'sight', label: '조준기', hp: 100, icon: false },   // 0.2.1: 아이콘 줄에서 뺌 (화면 금으로 보여줌)
  { id: 'vision', label: '관측창', hp: 100, icon: false }, // 관측창은 여러 개: 깨진 개수만큼 줄어듦. 0.2.1: 아이콘 줄에서 뺌
  { id: 'radio', label: '무전기', hp: 100 },
];

export const PART_RULES = {
  // 상태 단계 (체력 비율): 이 값 이상이면 그 단계. 색은 무색 → 노랑 → 주황 → 빨강
  levels: { ok: 0.75, light: 0.5, heavy: 0.25 }, // 그 밑은 critical, 0은 broken
  // 아래 아이콘 줄은 세 가지 색만 (0.2.1): 정상 무색 / 손상·심한 손상 노랑 / 위험·파손 빨강 (파손은 빨간불도)
  iconTone: { ok: 'ok', light: 'warn', heavy: 'warn', critical: 'bad', broken: 'bad' },
  // 탄이 부품을 지나갈 때 깎는 체력 (탄종별)
  damage: { AP: 60, HE: 45 },   // 임시
  reach: 3,                      // 임시: 관통한 탄이 안으로 날아가며 부품을 맞히는 거리 (m). 0.1.1은 4 m
  trackHitBreaks: true,          // 궤도·주행장치는 맞으면 바로 끊어짐 (0.0.1부터 그대로)
  visionPerPort: 34,             // 임시: 관측창 하나 깨질 때마다 관측창 체력 −34
  // 엔진
  engineSpeed: { ok: 1, light: 0.8, heavy: 0.6, critical: 0.4, broken: 0 }, // 임시: 최고 속도 배율
  fireChance: { AP: 0.35, HE: 0.5 }, // 임시: 엔진을 맞았을 때 불이 붙을 확률
  fireSec: 10,                   // 임시: 화재가 타는 시간
  fireDps: 7,                    // 임시: 화재 중 엔진 체력이 초당 깎이는 양
};
