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

## 배포

### 1) GitHub Pages — 솔로 플레이 (봇 4명) · 설치 없이 바로 실행

Pages는 정적 파일만 호스팅하므로, 브라우저 안에서 매치 시뮬레이션(`Room` + 봇)을 직접 돌리는
**오프라인 모드** 번들을 배포합니다.

- 로컬 빌드: `npm run build:pages` → `dist/`
- 배포 번들 미리보기: `npm run serve:dist` → <http://localhost:3200/ai/>
- GitHub Actions(`.github/workflows/pages.yml`)가 푸시마다 `dist/`를 Pages로 업로드합니다.

> **최초 1회 설정**: 저장소 → Settings → Pages → *Build and deployment* → Source를
> **GitHub Actions**로 지정해야 사이트가 열립니다.
> 그다음 Actions 탭에서 `Deploy IRONVEIL to GitHub Pages`를 실행(= 재실행)하면 배포됩니다.
> 주소: <https://ybride33-dot.github.io/ai/>

### 2) Node 서버 — 멀티플레이 (친구와 같은 방)

```bash
npm install
npm start          # http://localhost:3000
```

같은 포트로 공개 배포할 때는 Render / Railway / Fly.io 같은 Node 호스팅에 그대로 올리면 됩니다
(`PORT` 환경변수 사용, 빌드 스텝 없음).

| 구분 | GitHub Pages | Node 서버 |
| --- | --- | --- |
| 접속 | <https://ybride33-dot.github.io/ai/> | 직접 호스팅 |
| 매치 | 브라우저 내 심 (나 vs 봇 4) | 서버 권위 (최대 5인, 봇 백필) |
| 멀티플레이 | ✗ | ✓ |
