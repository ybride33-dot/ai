# FORGE — 로컬 개인 코딩 에이전트

![FORGE UI](docs/ui.png)
<sub>목업 엔진으로 찍은 화면 — 실제 실행 시 상단 칩이 `로컬 모델 · 4096 ctx`, 오른쪽에 실제 tok/s 가 표시됩니다.</sub>

내 기기에서만 돌아가는 개인용 AI 코딩 에이전트입니다.
**Ollama 없음 · 외부 API 없음 · 클라우드 없음.** 모델은 GGUF 파일 하나를 직접 로드하고(`node-llama-cpp`),
서버는 `127.0.0.1` 에만 열리며 토큰 없이는 아무 응답도 하지 않습니다.
**데스크톱은 물론 안드로이드 폰(Termux)에서도 돌아갑니다.**

```
나 → 브라우저(127.0.0.1:7801) → FORGE 서버 → 로컬 GGUF 모델
                                    ↓
                     파일 읽기/쓰기/패치 · 셸 실행 · git · 테스트 → 스스로 검증
```

## 특징

- **자유 코딩 에이전트**: 읽기·쓰기·패치·삭제·이동·검색·셸·git 도구를 스스로 골라 호출합니다.
  코드를 고친 뒤 `npm test` 같은 명령으로 **스스로 검증하고 실패하면 다시 고칩니다**.
- **기기에 맞춰 스스로 튜닝**: RAM·코어 수·Termux 여부를 보고 모델 크기(0.5B~14B), 문맥 길이,
  스레드 수, KV 캐시 형식, 도구 출력 예산을 자동으로 정합니다. 폰에서는 가볍게, PC 에서는 넉넉하게.
- **속도를 깎아먹는 낭비를 제거**: 도구 호출이 완성되는 순간 생성을 끊고(조기 종료), 도구 결과를
  문맥 예산만큼만 되돌려주고, UI 는 프레임당 한 번만 그립니다. 같은 모델로도 체감이 크게 다릅니다.
- **완전 로컬**: 네트워크 요청은 모델 다운로드 때 한 번뿐. 추론은 전부 이 기기의 CPU/GPU에서.
- **보안 기본값**: `127.0.0.1` 바인딩 · 접속 토큰 · `HttpOnly` 쿠키 · DNS 리바인딩 차단 ·
  모든 파일 작업이 워크스페이스 폴더 안으로 강제됨(심볼릭 링크 포함) · 셸 on/off 스위치.
- **기억**: 프로젝트 규칙·취향을 `remember` 도구로 `.forge/memory.md` 에 쌓고, 다음 세션 시스템 프롬프트에 자동 주입.
- **폰 UI**: 드로어 사이드바, 44px 이상 터치 타깃, safe-area 대응, 16px 입력창(iOS 자동 확대 방지),
  도구 카드 접기, 오래된 카드 자동 정리.

## 설치 (2단계 · 모델은 알아서 받습니다)

```bash
npm install
npm start
```

끝입니다. `npm start` 가 **기기 사양을 보고 모델 크기를 자동 선택**해 처음 한 번만 내려받습니다.
내려받은 뒤 터미널에 뜨는 주소(`http://127.0.0.1:7801/?token=…`)를 브라우저에서 열면 바로 대화할 수 있습니다.

- 다운로드를 건너뛰려면: `node bin/forge.js --no-install` (이미 models/ 에 GGUF 가 있을 때)
- 크기 강제: `npm start -- --size 1.5b` / 문맥·스레드 강제: `--ctx 2048 --threads 4`
- 토큰은 `.forge/token` 에 저장(0600), `FORGE_TOKEN` 환경변수로 직접 지정 가능

### 폰 (Termux)

```bash
pkg update && pkg install -y nodejs-lts git cmake clang make python
git clone <이 저장소> ~/forge && cd ~/forge
npm install
npm run termux        # Termux 용 바이너리를 소스에서 빌드 (5~20분)
npm start             # 폰 브라우저(Chrome)에서 안내된 주소 열기
```

Termux 는 glibc 가 아니라 bionic libc 라서 **사전 빌드 바이너리를 쓸 수 없습니다.**
`npm run termux` 가 필요한 패키지를 확인하고 `node-llama-cpp` 를 직접 컴파일합니다.
자세한 내용·문제 해결은 **[docs/termux.md](docs/termux.md)** 를 참고하세요.

<p>
<img src="docs/ui-phone.png" width="270" alt="폰 화면" />
<img src="docs/ui-phone-panel.png" width="270" alt="폰 드로어" />
</p>

### 모델 선택 (자동)

| 모델 | 파일 | 자동 선택 기준 | 특징 |
| --- | --- | --- | --- |
| Qwen2.5-Coder-0.5B Q4 | ~0.5GB | 폰 RAM 3GB 이하 | 가장 빠름. 한 파일 고치기 정도 |
| Qwen2.5-Coder-1.5B Q4 | ~1.1GB | 폰 RAM 3~4.5GB | 폰 실사용 최소선 |
| Qwen2.5-Coder-3B Q4 | ~2.0GB | RAM 8GB 미만, 폰 8GB+ | 노트북·태블릿 권장 |
| **Qwen2.5-Coder-7B Q4** | **~4.7GB** | **PC RAM 12GB+** | **기본 권장. 실사용 코딩 품질** |
| Qwen2.5-Coder-14B Q4 | ~9.0GB | PC RAM 30GB+ | 품질 최상, CPU 에서는 느림 |

- 다른 모델을 쓰려면 `.gguf` 파일을 `models/` 폴더에 넣기만 하면 자동 인식됩니다.
- 자동 다운로드가 막히는 환경이면 `npm run model` 이 알려주는 주소에서 브라우저로 받아 `models/` 에 넣으세요.
- 목록은 `npm run model:list`.

## 성능

로컬 추론은 "모델이 좋아도 느리면 못 쓴다"가 기본 전제라, 다음을 실제로 줄였습니다.

| 최적화 | 내용 | 효과 |
| --- | --- | --- |
| 조기 종료 | `<tool>…</tool>` / `<final>…</final>` 이 **완성되는 순간** 생성 중단 (`AbortController`) | 로컬 모델이 도구 호출 뒤 덧붙이는 군더더기를 안 기다림 → 단계당 30~60% 단축 |
| 결과 예산 | 도구 출력을 문맥 크기에 맞춰 자름(`compactResult`, 로그는 꼬리 우선) | prefill 토큰 감소. 폰에서 특히 큼 |
| 문맥 자동 | 폰 1024~4096, PC 4096~8192 | KV 메모리·prefill 시간 절반 이하 |
| KV 캐시 q8_0 | 저사양/폰은 KV 를 8bit 로 | 같은 RAM 으로 문맥 2배 |
| 스레드/배치 튜닝 | 폰은 4~6스레드(big.LITTLE), PC 는 코어-1 | 오버서브스크립션 방지 |
| GPU 자동 | PC 는 `gpuLayers: 'auto'`, 폰은 CPU 고정 | GPU 있으면 수 배 빠름, 실패 시 CPU 폴백 |
| 스트리밍 UI | rAF 로 프레임당 1회 렌더 + 첫 토큰 시간/tok/s 표시 | 폰 발열·버벅임 감소, 체감 대기 단축 |
| 대화 기록 상한 | 로그 노드 60개 유지, 15초 하트비트 | 세션이 길어져도 느려지지 않음 |

폰 체감 속도(대략, 기기·발열·모델에 따라 크게 다름):

| 모델 | 최신 폰 (8코어, 8GB) | 중급 폰 (6GB) |
| --- | --- | --- |
| 0.5B | 20~35 tok/s | 15~25 tok/s |
| 1.5B | 8~16 tok/s | 5~10 tok/s |
| 3B | 3~7 tok/s | 2~4 tok/s |

> 폰에서 3B 이상은 "빠릿빠릿"하지 않습니다. 1.5B 로 시작하고, 복잡한 작업은 PC 에서 하는 걸 권합니다.
> 배터리·발열이 신경 쓰이면 `--threads 2` 로 낮추세요(느려지지만 덜 뜨겁습니다).

## 사용

브라우저 채팅창에 그냥 말하면 됩니다.

- `로그인 폼 만들어줘` → 파일 생성 → `npm test` 실행 → 실패하면 수정
- `src/api.js 에서 pagination 버그 고쳐줘` → 파일 읽고 → 패치 → 테스트
- `git log 보고 최근 커밋 요약해줘`

응답마다 **도구 카드**가 뜹니다: 어떤 파일을 읽었고, 무엇을 썼고, 어떤 명령이 어떤 출력으로 끝났는지
(exit code·소요 시간 포함) 그대로 보입니다. 폰에서는 카드를 탭해 펼치고, `중단` 으로 언제든 멈춥니다.

### 도구

| 도구 | 인자 | 설명 |
| --- | --- | --- |
| `list_dir` | `{"path":".","depth":2}` | 디렉터리 트리 |
| `read_file` | `{"path":"a.js","start":1,"end":80}` | 줄 번호 붙여 읽기 |
| `write_file` | `{"path":"a.js","content":"…"}` | 생성/덮어쓰기 |
| `patch_file` | `{"path":"a.js","find":"old","replace":"new"}` | 정확 일치 치환(다중 일치는 `all:true`) |
| `delete_file` / `move_file` | `{"path":…}` / `{"from":…,"to":…}` | 삭제 / 이동 |
| `search` | `{"query":"TODO","glob":"*.js"}` | 정규식 검색 |
| `run` | `{"cmd":"npm test","timeoutMs":120000}` | 셸 실행 (워크스페이스 cwd, 타임아웃) |
| `git` | `{"args":"status --short"}` | status/diff/log/add/commit/checkout 등으로 제한 |
| `remember` | `{"note":"이 프로젝트는 pnpm 대신 npm"}` | `.forge/memory.md` 에 영구 기록(다음 세션에도 적용) |

## 보안 설계

| 항목 | 구현 |
| --- | --- |
| 네트워크 노출 | `127.0.0.1` 에만 바인딩. `--host` 옵션 자체를 제공하지 않음 |
| 인증 | 32바이트 랜덤 토큰(`.forge/token`, 0600). `Authorization: Bearer` 또는 `?token=` |
| 브라우저 보호 | `HttpOnly` + `SameSite=Strict` 쿠키, `X-Frame-Options: DENY`, CSP `script-src 'self'` |
| DNS 리바인딩 | `Host` 헤더가 localhost 계열이 아니면 403 |
| 파일 경유 | 모든 경로를 `path.resolve` 후 워크스페이스 밖이면 거부 (`../`, 절대경로, 심볼릭 링크) |
| 명령 실행 | `shellEnabled` 로 on/off, 타임아웃·출력 상한, 모든 실행이 콘솔 로그에 남음 |
| 외부 통신 | 런타임에 아웃바운드 요청 없음(모델 다운로드 스크립트 제외) |

토큰을 새로 만들려면 `.forge/token` 을 지우고 다시 실행하세요.

## 개발

```bash
npm test                      # 도구·보안·에이전트 루프·성능 테스트 21개
npm run model:list            # 이 기기 기준 모델 추천 목록
node bin/forge.js --mock      # 모델 없이 UI/도구 동작 확인
FORGE_MOCK=1 FORGE_MOCK_MS=110 npm start   # 목업을 실제 속도처럼 (스크린샷용)
```

구조:

```
bin/forge.js        실행기(기기 감지·토큰·모델 탐색·서버 기동)
src/server.js       HTTP/SSE, 인증, 정적 파일, 하트비트
src/agent.js        에이전트 루프 + 도구 호출 파서 + 시스템 프롬프트
src/stream.js       조기 종료 게이트, 결과 예산 압축, tok/s 계산
src/device.js       기기 프로파일(폰/PC, RAM, 코어) → 추론 튜닝값
src/tools.js        파일/셸/git 도구 + 워크스페이스 감옥
src/model.js        node-llama-cpp 엔진(+ 목업 엔진)
src/model-install.js 첫 실행 자동 다운로드(0.5B~14B, 이어받기)
src/memory.js       개인 기억(.forge/memory.md)
src/config.js       설정·토큰·모델 탐색
web/                UI (index.html, app.js, style.css)
scripts/get-model.mjs    GGUF 다운로더
scripts/setup-termux.mjs Termux 빌드 도우미
test/               node:test (보안·에이전트·성능)
```

### 도구 호출 프로토콜

로컬 모델은 네이티브 tool-calling 지원이 제각각이라, **텍스트 태그 프로토콜**을 씁니다.

```
<tool name="read_file">{"path":"src/app.js"}</tool>
   → 서버가 실행하고  <result name="read_file" ok="true" ms="3">…</result>  를 돌려줌
<final>사용자에게 보여줄 요약</final>
```

`src/agent.js` 의 `systemPrompt()` 를 고치면 에이전트 성격/규칙을 바꿀 수 있습니다.

## 문제 해결

- **"모델 파일이 없습니다"** → `npm run model` 또는 `models/*.gguf` 직접 배치
- **응답이 매우 느림** → 더 작은 모델(`--size 1.5b`), `--ctx 2048`, `--threads 4` 로 낮추기.
  상단 칩의 tok/s 로 실제 속도를 확인할 수 있습니다.
- **도구를 안 쓰고 설명만 함** → 모델이 지시를 약하게 따르는 경우입니다. 7B 이상 권장, `temperature` 0.1~0.2
- **셸을 막고 싶다** → `node bin/forge.js --no-shell` 또는 `.forge/config.json` 에 `"shellEnabled": false`
- **Termux 빌드 실패** → [docs/termux.md](docs/termux.md) 의 "빌드가 실패할 때"
- **폰에서 화면이 꺼지면 멈춤** → 실행 시 `termux-wake-lock` 이 자동으로 걸립니다.
  그래도 멈추면 Termux 알림의 "Acquire wakelock" 을 켜고, 배터리 최적화 예외에 Termux 를 추가하세요.
