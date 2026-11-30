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
| `data/` | 전차 수치, 게임 규칙 수치, 인공지능 수치, 지도(`data/maps/`). "임시" 표시는 출처 확인 전 시험값 | 없음 |
| `logic/` | 판정 계산 (장갑 입사각·유효 장갑·도탄/관통, 구역·부위, 라이너 체력, 인공지능 판단, 지도 모델, 길찾기) | 없음 → Unity C#으로 그대로 옮길 대상 |
| `game/` | Three.js 화면 코드 | Three.js |
| `assets/` | 3D 모델 (GLB). 게시용 `.glb.js`는 `python3 tools/pack_models.py`로 만듦 (아티팩트가 .glb를 서빙하지 않음). 사양서는 프로젝트 문서 `claude/*_model_spec.md` | — |
| `tests/` | `logic/` 테스트. `node --test tests/logic.test.js` | — |

## 파일
| 파일 | 내용 |
|---|---|
| `index.html` | 화면 틀, HUD, Mallot 로고 화면, 제목 화면, Three.js 불러오기(importmap) |
| `main.js` | 시작점. 모델 불러오기, 6 대 6 배치, 제목 → 작전 테이블 → 전투, 게임 루프, 사격 연결, M 지도, 아군 번호표 |
| `data/tanks.js` | `GAME`(공통 규칙 수치), `SHELLS`, `TANKS`(4호 G형, T-34 1942) |
| `data/parts.js` | `PARTS`(부품 목록·체력), `PART_RULES`(상태 단계, 아이콘 세 가지 색 `iconTone`, 탄종별 부품 피해, 엔진 속도 배율·화재, 전부 임시) |
| `data/maps/riverplain.js` | 지도 "하천이 지나는 평야": 강·도로·철도·마을·언덕·숲 (그림 비율 좌표), 출발 지역, 적 기본 작전 |
| `data/ai.js` | `AI_LEVELS.basic`: 인공지능 수치 (시야, 알아보는 시간, 조준 오차, 교전 거리 등, 전부 임시) |
| `logic/armor.js` | `impactAngleDeg`, `effectiveThickness`, `resolveHit`, `zoneFromLocalNormal`, `partFromNames`, `rayHitsBox`(내부 판정 상자) |
| `logic/turret.js` | `smoothTurn`: 포탑·포의 각속도를 가속·감속하며 목표로 (최고 속도, 미리 감속) |
| `logic/motion.js` | `stepSpeed`(가속·관성·제동), `approach`(선회 관성), `stepSpring`(차체 출렁임) |
| `logic/rolling.js` | `trackSpeeds`(좌우 궤도 속도), `pathTable`·`pointAt`(궤도 경로), `hornT`(가이드 혼 자리) |
| `logic/ai.js` | 인공지능 판단 (행동 규범 1장 파악 → 조준 → 사격): `facingOf`, `spotStep`, `treeVisibility`, `chooseAimPart`, `leadPoint`, `spreadDeg`, `steerToward`, `mayFire` |
| `logic/parts.js` | 부품 체력: `createParts`, `levelOf`/`partLevel`(정상·손상·심한 손상·위험·파손), `damagePart`, `engineSpeedMult`, `fireStep` |
| `logic/mapgen.js` | `buildMapModel`: 지도 데이터 → 월드 좌표 모델 (다리 자동 생성, 높이 함수, 집·나무·바위 배치, `blockedAt`, `waterAt`, 출발 위치, 적 작전) |
| `logic/pathfind.js` | 5 m 격자 길찾기: `buildNavGrid`, `findPath`(A* + 길 다듬기), `nearestFree`, `lineFree` |
| `logic/liner.js` | `createLiner`, `applyLinerDamage` (구역별 체력, 취약화, 백기) |
| `game/input.js` | 키보드·마우스 상태, 포인터 잠금 (막히면 끌기·방향키로 대체) |
| `game/world.js` | 지도 모델로 3D 전장 (언덕 땅, 밭 그림, 강물, 다리, 철도, 마을·나무·바위 인스턴스). `raycast`(메시 + 땅 높이), `terrainBlocks`(언덕 시선), `height`, `nav`(길찾기 격자) |
| `game/ai.js` | `TankAI` 자율 전술 AI: 작전 경로를 기본 임무로 삼되, 발견한 적의 위치·사격선·거리·노출 방향·지형·아군 간격을 평가해 접근·우회·거리 확보·사격 위치 재선정. 포성/마지막 접촉 위치 조사, 명령 없는 전차의 중앙 접촉선 자율 전진 포함 |
| `game/mapdraw.js` | `MapPainter`: 종이 지도 그림(등고선·강·도로·철도·다리·집·나무), 말·경로·적 표시 |
| `game/optable.js` | `OpTable`: 작전 테이블 화면 (말 고르기, 경유점, 끝점 행동, 바라볼 방향, 작전 개시) |
| `game/tank.js` | `Tank`: 이동(관성), 충돌, 차체 출렁임·진동, 매연·궤도 먼지·자국, 포탑·포 조준(선회 속도·부앙 한계), 자동 장전, 탄 교체, 백기·지휘차 깃발, 표지 노드 읽기(`readMarkers`: 배기구·판정 상자·시점), `internalHits`, 부품 상태(`parts`, `breakTrack`, `breakVision`, `updateParts` 화재), 엔진 연기·불꽃, `settle`(땅 높이·기울기), 충돌은 `world.model.blockedAt` |
| `game/rolling.js` | `Rolling`: 모델 extras를 읽어 바퀴 회전, 궤도 텍스처 흘리기, 가이드 혼 이동 (규약: 프로젝트 문서 "전차 바퀴·궤도 굴리기 규약") |
| `game/particles.js` | 연기·먼지 입자 (스프라이트 풀) |
| `game/trackmarks.js` | 궤도 자국 (땅에 찍는 사각형, 링 버퍼 4000개) |
| `game/projectiles.js` | 포탄 비행(중력)과 선분 충돌 검사 |
| `game/combat.js` | 맞은 메시 → 부위·구역·입사각 → `logic/` 판정 → 라이너 피해, 궤도·관측창·포신, 관통 뒤 내부 부품(엔진·조준기·무전기) 피해·화재. 결과의 `notes`에 부품 변화 문장 |
| `game/camera.js` | 3인칭 / 해치 노출(`cam_hatch`) / 포수 조준기(`cam_gunner`) 시점, 화면 가운데 조준점 |
| `game/xray.js` | `XRay`: O키 투시 화면. 원본 모델을 복제해 구역 색 셰이더(라이너)와 부품 색으로 칠하고 자기 캔버스에 그림. `LEVEL_COLOR` |
| `game/cracks.js` | `Cracks`: 관측창 깨짐 → 3인칭 화면 금(관측창 자리별 위치), 조준기 손상 → 조준기 금 |
| `game/icons.js` | 부품 아이콘 SVG |
| `game/effects.js` | 포구 화염, 착탄 연기, 합성 소리 |
| `game/hud.js` | 상단 양쪽 전차(차종만), 내 전차 상태, 탄 상태, 판정 기록, 내 전차 피격 기록·붉은 번쩍임, 승리·패배 문구, 아래 부품 아이콘 줄(조준기·관측창 제외, 무색·노랑·빨강), 투시 화면 글자 |

## 좌표·모델 규칙
- 위 = +Y, 앞 = −Z, 접지면 Y = 0 (3D 모델 사양서와 같음).
- 모델 노드: `turret`(피벗, Y축 회전, + = 왼쪽) → `gun`(피벗, X축 회전, + = 포구 위).
- 부위 판정은 노드 이름 앞부분으로: `track_L/R`, `vision_*`, `mantlet`, `turret`, 나머지는 차체.
- 표지 노드(메시 없음, extras → userData): `exhaust`(매연), `hitbox`(엔진·조준기·무전기 판정 상자, 관통 후 3 m 광선으로 검사), `camera`(hatch / gunner). 규약: 프로젝트 문서 `claude/전차-굴리기-규약.md`.
- 장갑 구역은 맞은 면의 법선을 차체(포탑 부위는 포탑) 기준으로 바꿔서: 위 → 상부, 앞뒤 성분이 크면 전면/후면, 나머지 측면. 경사는 모델 형상의 법선에 이미 들어 있으므로 데이터에는 판 두께만 넣는다.

## 확인 방법
- 판정 로직: `node --test tests/logic.test.js`
- 화면: 헤드리스 크롬으로 띄워 이동·사격·판정·백기·승리 문구, 인공지능 발견·사격·포성·접근·패배를 확인함 (devtools/playtest.py, 저장소 밖).

## 인공지능 규칙 (0.1.0, 0.3.0에서 작전 따르기 추가)
- 기준 문서: 프로젝트 문서 "인공지능 행동 규범" 1장. 파악 → 조준 → 사격 순서를 건너뛰지 않는다. **보지 못한 적은 쏘지 않는다.**
- 파악: 0.2초마다 포탑 위에서 표적 포탑 위·차체 가운데로 시선을 그어, 건물·바위에 막히면 안 보임, 나무는 한 그루마다 ×0.35. 보이는 동안 "알아본 정도"가 차서 1이 되면 발견. 움직이거나 방금 쏜 표적은 빨리 알아봄.
- 포성: 플레이어가 쏘면 600 m 안의 적은 방향만 안다 (방향 ±12°, 거리 ±30% 오차). 그쪽으로 포탑을 돌리고 다가간다. 맞은 적도 같은 방식으로 짐작.
- 조준: 보이는 쪽(정면·측면·후면)과 장갑 두께 ×1.15를 관통력과 비교해 포탑 → 차체 → 궤도 순으로 고름. 궤도를 노릴 때는 고폭탄을 장전. 낙차와 표적 속도만큼 앞을 겨눔.
- 사격: 멈춰 있을 때만, 포가 조준점 0.5° 안, 사선에 건물·아군이 없을 때. 오차는 오래 겨눌수록 1.4° → 0.3°.
- 이동 (0.3.0): 작전 경로를 기본으로 따르며, 적이 보이면 교전. 앞에 움직이는 아군이 있으면 기다리고 막히면 후진·길 다시 찾기.
- 자율 전술 이동 (1.1.0): 적을 발견하면 8개 후보 사격 위치를 평가하고, 사격선·거리·표적 방향·고도·아군 간격에 따라 접근·측면 재배치·후퇴를 선택. 표적 이동 또는 시간 경과 시 새 위치를 평가. 포성을 듣거나 적을 놓치면 마지막 추정 위치 주변을 조사. 작전 지시가 없는 AI는 적 진영 방향의 고정 접촉선까지 자율 진격.
- **보지 못한 적은 쏘지 않는다.** 포성은 정확한 위치가 아닌 오차가 있는 방향 추정으로만 조사 이동에 사용.
