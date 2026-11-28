# 땅크 (가제) 시제 — 코드 지도

다음에 이 코드를 이어받는 사람(또는 인공능지)이 먼저 읽는 문서.
코드는 Claude 혼자 작성한다 (여러 손이 섞여 망가진 스틸 템페스트의 교훈).

## 버전 규칙
`대규모.소규모.수정` (예: 0.0.1)
- 첫 자리: 대규모 패치
- 둘째 자리: 소규모 패치 (기능 추가)
- 셋째 자리: 버그 수정 및 테스트 알림

## 폴더
| 폴더 | 하는 일 | 엔진 의존 |
|---|---|---|
| `data/` | 전차 수치, 게임 규칙 수치. "임시" 표시는 출처 확인 전 시험값 | 없음 |
| `logic/` | 판정 계산 (장갑 입사각·유효 장갑·도탄/관통, 구역·부위, 라이너 체력) | 없음 → Unity C#으로 그대로 옮길 대상 |
| `game/` | Three.js 화면 코드 | Three.js |
| `assets/` | 3D 모델 (GLB). 게시용 `.glb.js`는 `python3 tools/pack_models.py`로 만듦 (아티팩트가 .glb를 서빙하지 않음). 사양서는 프로젝트 문서 `claude/*_model_spec.md` | — |
| `tests/` | `logic/` 테스트. `node --test tests/logic.test.js` | — |

## 파일
| 파일 | 내용 |
|---|---|
| `index.html` | 화면 틀, HUD, Mallot 로고 화면, 제목 화면, Three.js 불러오기(importmap) |
| `main.js` | 시작점. 모델 불러오기, 전차 배치, 게임 루프, 사격 연결 |
| `data/tanks.js` | `GAME`(공통 규칙 수치), `SHELLS`, `TANKS`(4호 G형, T-34 1942) |
| `logic/armor.js` | `impactAngleDeg`, `effectiveThickness`, `resolveHit`, `zoneFromLocalNormal`, `partFromNames` |
| `logic/turret.js` | `smoothTurn`: 포탑·포의 각속도를 가속·감속하며 목표로 (최고 속도, 미리 감속) |
| `logic/motion.js` | `stepSpeed`(가속·관성·제동), `approach`(선회 관성), `stepSpring`(차체 출렁임) |
| `logic/rolling.js` | `trackSpeeds`(좌우 궤도 속도), `pathTable`·`pointAt`(궤도 경로), `hornT`(가이드 혼 자리) |
| `logic/liner.js` | `createLiner`, `applyLinerDamage` (구역별 체력, 취약화, 백기) |
| `game/input.js` | 키보드·마우스 상태, 포인터 잠금 (막히면 끌기·방향키로 대체) |
| `game/world.js` | 땅, 빛, 마을, 바위, 숲. 충돌 상자(`colliders`)와 탄 판정 물체(`solids`) |
| `game/tank.js` | `Tank`: 이동(관성), 충돌, 차체 출렁임·진동, 매연·궤도 먼지·자국, 포탑·포 조준(선회 속도·부앙 한계), 자동 장전, 탄 교체, 백기·지휘차 깃발 |
| `game/rolling.js` | `Rolling`: 모델 extras를 읽어 바퀴 회전, 궤도 텍스처 흘리기, 가이드 혼 이동 (규약: 프로젝트 문서 "전차 바퀴·궤도 굴리기 규약") |
| `game/particles.js` | 연기·먼지 입자 (스프라이트 풀) |
| `game/trackmarks.js` | 궤도 자국 (땅에 찍는 사각형, 링 버퍼 4000개) |
| `game/projectiles.js` | 포탄 비행(중력)과 선분 충돌 검사 |
| `game/combat.js` | 맞은 메시 → 부위·구역·입사각 → `logic/` 판정 → 라이너 피해·부위 고장 |
| `game/camera.js` | 3인칭 / 포수 조준기 시점, 화면 가운데 조준점 |
| `game/effects.js` | 포구 화염, 착탄 연기, 합성 소리 |
| `game/hud.js` | 상단 양쪽 전차(차종만), 내 전차 상태, 탄 상태, 판정 기록, 승리 문구 |

## 좌표·모델 규칙
- 위 = +Y, 앞 = −Z, 접지면 Y = 0 (3D 모델 사양서와 같음).
- 모델 노드: `turret`(피벗, Y축 회전, + = 왼쪽) → `gun`(피벗, X축 회전, + = 포구 위).
- 부위 판정은 노드 이름 앞부분으로: `track_L/R`, `vision_*`, `mantlet`, `turret`, 나머지는 차체.
- 장갑 구역은 맞은 면의 법선을 차체(포탑 부위는 포탑) 기준으로 바꿔서: 위 → 상부, 앞뒤 성분이 크면 전면/후면, 나머지 측면. 경사는 모델 형상의 법선에 이미 들어 있으므로 데이터에는 판 두께만 넣는다.

## 확인 방법
- 판정 로직: `node --test tests/logic.test.js`
- 화면: 헤드리스 크롬으로 띄워 이동·사격·판정·백기·승리 문구를 확인함 (devtools/playtest.py, 저장소 밖).
