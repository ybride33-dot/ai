# IRONVEIL // DEPOT 07

브라우저에서 바로 돌아가는 5인 전술 데스매치 FPS.
VALORANT / Rainbow Six 스타일의 무게감 있는 슈팅 감각, 헤드샷 2배 데미지, 빈 자리 자동 봇 충원을 목표로 만들었습니다.
빌드 도구 없이 ES 모듈만 사용하며, three.js 렌더러와 Socket.IO 기반 서버 권위 시뮬레이션으로 구성됩니다.

```
npm install
npm start          # http://localhost:3000
```

- 최대 5인 로비 · 30킬 선착 승리 (10분 제한)
- 로비가 비면 전술 봇이 자동으로 채워짐 (최대 4명)
- 헤드샷 피해량 2배 · 원거리 데미지 감쇠 · 관통/엄폐 판정
- 히트마커, 데미지 넘버, 블러드 버스트, 킬 링, 스크린 셰이크, 리코일/ADS
- 자체 호스팅 폰트(Noto Sans KR / Chakra Petch / JetBrains Mono) — CDN 의존 없음

## 조작

| 키 | 동작 |
| --- | --- |
| `W A S D` | 이동 |
| `SHIFT` | 달리기 |
| `CTRL` / `C` | 앉기 |
| `SPACE` | 점프 |
| `마우스 좌클릭` | 사격 |
| `마우스 우클릭` | 조준(ADS) |
| `R` | 재장전 |
| `1` / `2` / 휠 | 주무기 / 보조무기 교체 |
| `TAB` | 전적(스코어보드) |
| `ENTER` | 채팅 |
| `ESC` | 일시정지 · 설정 |

## 무기

| 슬롯 | 무기 | 특징 |
| --- | --- | --- |
| 주무기 | **VX-9 HAVOC** (AR) | 30 데미지 · 650 RPM · 중거리 |
| 주무기 | **K-7 WASP** (SMG) | 22 데미지 · 900 RPM · 근접 압박 |
| 주무기 | **SG-12 BRUTE** (SG) | 8펠릿 산탄 · 6m 이내 즉살 |
| 보조 | **P-19 SIDEARM** | 32 데미지 · 반자동 |

헤드 배율은 모든 무기 공통 2.0배입니다 (`shared/config.js`).

## 구조

```
server/index.js      Express 5 + Socket.IO, 방 매칭/수명 관리
server/room.js       권위 시뮬레이션: 이동 검증, 히트 판정, 매치 진행
server/bots.js       봇 AI: 시야 콘, 반응 지연, 조준 오차, 버스트 사격, 내비게이션
shared/config.js     무기/이동/매치 밸런스 (클라·서버 공용)
shared/map.js        DEPOT 07 맵 정의 (콜라이더 · 네온 · 스카이라인 · 스폰)
shared/nav.js        1.2m 그리드 내비게이션 + A* (봇 이동)
shared/combat.js     레이캐스트, 히트박스, 데미지 계산, 시야 판정
shared/physics.js    AABB 스윕 이동, 계단/경사 처리
public/js/main.js    부트스트랩, 입력, 매치 플로우, 렌더 루프
public/js/world.js   아레나 지오메트리/라이팅/스카이/홀로그램
public/js/weapons.js 뷰모델, 반동, ADS, 재장전 애니메이션
public/js/effects.js 파티클, 트레이서, 데칼, 데미지 넘버
public/js/audio.js   WebAudio 절차적 사운드(총성/리버브/발소리)
public/js/remote.js  원격 플레이어 보간 및 캐릭터 렌더
public/js/hud.js     DOM HUD, 레이더, 킬피드, 스코어보드
```

### 네트워크 모델

- 서버 20Hz 시뮬레이션 · 20Hz 스냅샷
- 클라이언트는 입력을 보내고 즉시 로컬 예측(사격/이동/이펙트)을 수행
- 서버가 히트·킬·데미지를 확정하면 `hit` / `kill` / `hurt` 이벤트로 동기화
- 원격 캐릭터는 스냅샷 버퍼 보간(100ms)으로 부드럽게 렌더

### 렌더 파이프라인

`EffectComposer` → 월드 `RenderPass` → 뷰모델 `RenderPass`(clearDepth) → `UnrealBloomPass` → `OutputPass`
ACES 톤매핑, 4x MSAA(품질 High), PCF 섀도우, 환경 반사(PMREM).

## 튜닝

- 밸런스: `shared/config.js` (`WEAPONS`, `PLAYER`, `MATCH`)
- 봇 난이도: `server/bots.js` 의 `SKILLS` (reaction / aimSpeed / aimError / spread / headBias / fov)
- 그래픽: 설정 화면에서 LOW/MEDIUM/HIGH/ULTRA (해상도 스케일·MSAA·블룸·섀도우 변경)

## 참고

- 빌드 단계 없음: `public/vendor/` 에 three.js / socket.io 클라이언트를 벤더링
- 폰트는 `public/fonts/*.woff2` 로 자체 호스팅 (`public/css/fonts.css`)
- 서버는 `0.0.0.0:${PORT}` 에 바인딩되므로 같은 네트워크의 친구도 접속 가능

## 배포 / 플레이 링크

## ▶ 지금 바로 플레이: <https://ybride33-dot.github.io/ai/>

**PC(키보드+마우스)에서 여세요.** 모바일 브라우저는 화면만 뜨고 조작은 지원하지 않습니다(포인터 락 기반 FPS).
배포본은 **솔로 모드(나 vs 봇 4)** 이고, 친구와 같은 방에서 하려면 아래 *실제 멀티플레이* 항목을 보세요.

빌드 산출물 `dist/` 가 `main` 에 커밋되어 있어서 **서버 없이도 바로 플레이**할 수 있습니다.

| 링크 | 상태 | 설명 |
| --- | --- | --- |
| <https://raw.githack.com/ybride33-dot/ai/main/dist/index.html> | ✅ 지금 바로 | 저장소 `dist/` 를 HTML·JS 올바른 MIME 으로 프록시. 첫 방문에 "External Content Notice"가 뜨면 **Open the page** 한 번만 누르면 됩니다. |
| <https://ybride33-dot.github.io/ai/> | ✅ 배포 완료 | 정식 GitHub Pages (Source = GitHub Actions). **`main` 에 푸시할 때마다 자동 배포**됩니다. |
| `npm start` (localhost:3000) | 멀티플레이 | 소켓 서버 권위 시뮬레이션. 같은 네트워크/공인 포트로 친구 접속 가능. |

```bash
npm run build:pages   # dist/ 재생성 (상대경로 + IRONVEIL_STATIC 주입 + .nojekyll)
npm run serve:dist    # Pages 레이아웃 그대로 미리보기 → http://localhost:3200/ai/
```

두 링크 모두 **같은 `dist/` 번들**을 봅니다: GitHub Pages 는 Actions 가 `dist/` 를 업로드하고,
raw.githack 은 `main` 브랜치의 `dist/` 를 그대로 읽습니다.

> Pages 최초 활성화(소유자 클릭 1회)는 완료되었습니다. 이후에는 `.github/workflows/pages.yml` 이
> `main` 푸시마다 빌드→업로드→배포를 자동으로 수행합니다.

| 구분 | 정적 빌드 (Pages / raw.githack) | Node 서버 |
| --- | --- | --- |
| 매치 | 브라우저 내 심 (나 vs 봇 4) | 서버 권위 (최대 5인, 봇 백필) |
| 멀티플레이 | ✗ | ✓ |
| 설치 | 없음 | `npm install` |

## 실제 멀티플레이 (친구와 같은 방)

정적 빌드(Pages·CDN)는 소켓 서버가 없어서 **솔로(나 vs 봇 4)** 입니다.
진짜 멀티플레이는 **Node 서버**(`server/`)를 공개 주소에 올리면 됩니다. 서버가 게임 전체를 함께 서빙하므로
친구는 **그 주소 하나만 열면** 바로 같은 방에 들어옵니다.

### A. 3분 배포 — Render (무료 플랜)

1. <https://render.com/deploy?repo=https://github.com/ybride33-dot/ai> → GitHub 로그인 → **Apply**
   (저장소의 `render.yaml` 블루프린트를 자동으로 읽습니다 — 빌드 스텝 없음, `npm start`)
2. 배포가 끝나면 `https://ironveil-xxxx.onrender.com` 주소가 나옵니다
3. **그 링크를 친구에게 공유** → 접속 즉시 5인 로비(빈 자리는 봇이 채움)

> 무료 플랜은 15분 유휴 후 슬립합니다. 첫 접속이 30초쯤 걸릴 수 있고, 그 뒤로는 정상 속도입니다.
> `main` 에 푸시하면 자동 재배포됩니다.

### B. Docker 가 되는 곳 아무데나 (Railway / Fly.io / Cloud Run …)

```bash
docker build -t ironveil .
docker run -p 8080:8080 ironveil      # PORT 환경변수를 따릅니다
```

### C. 같은 네트워크에서 바로

```bash
npm install && npm start             # 0.0.0.0:3000 에 바인딩
# 친구: http://<내 IP>:3000
```

### 멀티플레이 동작 확인

헤드리스 브라우저 2대를 같은 서버에 붙여 검증했습니다.

| 클라이언트 | 방 | 보이는 상대 | 로비 |
| --- | --- | --- | --- |
| ALPHA | `R01-ZHJ` | 4명 (BRAVO + 봇 3) | 5/5 |
| BRAVO | `R01-ZHJ` | 4명 (ALPHA + 봇 3) | 5/5 |

## 모바일 (터치) 조작

폰·태블릿에서도 플레이할 수 있습니다. 작전 투입을 누르면 전체화면 + 가로 모드로 전환을 시도합니다
(iOS Safari는 전체화면 API를 지원하지 않아 브라우저 화면 그대로 실행됩니다).

| 위치 | 조작 |
| --- | --- |
| 왼쪽 아래 스틱 | 이동 — 끝까지 밀면 자동 달리기 |
| 오른쪽 화면 드래그 | 시점 회전 |
| 우하단 빨간 원 (**발사**) | 누르고 있는 동안 사격 |
| **조준** (토글) / **재장전** / **점프** / **앉기**(토글) / **무기** | 각 버튼 |
| 우상단 **❚❚** | 일시정지 → 재개 / 설정 / 이탈 |

- 터치 기기에서는 기본 품질이 **LOW**(블룸·섀도우 OFF, 해상도 스케일 최소)로 시작합니다. 설정에서 올릴 수 있습니다.
- 세로로 들면 "가로로 돌려 주세요" 안내가 뜹니다.
- 데스크톱 키보드/마우스 조작은 그대로 유지됩니다 (같은 빌드에서 자동 분기).
