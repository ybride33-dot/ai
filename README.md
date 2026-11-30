# FORGE — 로컬 개인 코딩 에이전트

![FORGE UI](docs/ui.png)
<sub>목업 엔진으로 찍은 화면 — 실제 실행 시 상단 칩이 `로컬 모델 · 8192 ctx` 로 표시됩니다.</sub>

내 컴퓨터에서만 돌아가는 개인용 AI 코딩 에이전트입니다.
**Ollama 없음 · 외부 API 없음 · 클라우드 없음.** 모델은 GGUF 파일 하나를 직접 로드하고(`node-llama-cpp`),
서버는 `127.0.0.1` 에만 열리며 토큰 없이는 아무 응답도 하지 않습니다.

```
나 → 브라우저(127.0.0.1:7801) → FORGE 서버 → 로컬 GGUF 모델
                                    ↓
                     파일 읽기/쓰기/패치 · 셸 실행 · git · 테스트 → 스스로 검증
```

## 특징

- **자유 코딩 에이전트**: 읽기·쓰기·패치·삭제·이동·검색·셸·git 도구를 스스로 골라 호출합니다.
  코드를 고친 뒤 `npm test` 같은 명령으로 **스스로 검증하고 실패하면 다시 고칩니다** (최대 24스텝).
- **완전 로컬**: 네트워크 요청은 모델 다운로드 때 한 번뿐. 추론은 전부 이 PC의 CPU/GPU에서.
- **보안 기본값**: `127.0.0.1` 바인딩 · 접속 토큰 · `HttpOnly` 쿠키 · DNS 리바인딩 차단 ·
  모든 파일 작업이 워크스페이스 폴더 안으로 강제됨(심볼릭 링크 포함) · 셸 on/off 스위치.
- **기억**: 프로젝트 규칙·취향을 `remember` 도구로 `.forge/memory.md` 에 쌓고, 다음 세션 시스템 프롬프트에 자동 주입.
- **의존성 최소**: 서버 프레임워크 없음(순수 `node:http`), UI는 프레임워크 없는 단일 페이지.

## 설치 (2단계 · 모델은 알아서 받습니다)

```bash
npm install
npm start
```

끝입니다. `npm start` 가 **PC 사양을 보고 모델 크기를 자동 선택**해 처음 한 번만 내려받습니다
(RAM 12GB 미만 → 3B, 12GB+ → 7B, 30GB+ → 14B · `--size 7b` 로 강제 지정 가능).
내려받은 뒤 터미널에 뜨는 주소(`http://127.0.0.1:7801/?token=…`)를 브라우저에서 열면 바로 대화할 수 있습니다.

- 다운로드를 건너뛰려면: `node bin/forge.js --no-install` (이미 models/ 에 GGUF 가 있을 때)
- 다른 모델을 쓰려면: `.gguf` 를 `models/` 폴더에 넣으면 자동 인식
- 토큰은 `.forge/token` 에 저장(0600), `FORGE_TOKEN` 환경변수로 직접 지정 가능

### 모델 선택

| 모델 | 파일 크기 | 권장 RAM | 특징 |
| --- | --- | --- | --- |
| Qwen2.5-Coder-3B-Instruct Q4 | ~2.0GB | 8GB+ | 노트북/저사양. 빠르지만 복잡한 리팩터링은 약함 |
| **Qwen2.5-Coder-7B-Instruct Q4** | ~4.7GB | 16GB+ | **기본 권장.** 실사용 가능한 코딩 품질 |
| Qwen2.5-Coder-14B-Instruct Q4 | ~9.0GB | 32GB+ | 품질 최상, CPU에서는 느림 |

- 다른 모델을 쓰려면 `.gguf` 파일을 `models/` 폴더에 넣기만 하면 자동 인식됩니다.
- 자동 다운로드가 막히는 환경이면 `npm run model` 이 알려주는 주소에서 브라우저로 받아 `models/` 에 넣으세요.
- GPU가 있으면 `node-llama-cpp` 가 자동으로 잡습니다(현재 기본값은 CPU `gpuLayers: 0`).
  GPU 사용 시 `src/model.js` 의 `gpuLayers` 를 `'auto'` 로 바꾸세요.

## 사용

브라우저 채팅창에 그냥 말하면 됩니다.

- `로그인 폼 만들어줘` → 파일 생성 → `npm test` 실행 → 실패하면 수정
- `src/api.js 에서 pagination 버그 고쳐줘` → 파일 읽고 → 패치 → 테스트
- `git log 보고 최근 커밋 요약해줘`

응답마다 **도구 카드**가 뜹니다: 어떤 파일을 읽었고, 무엇을 썼고, 어떤 명령이 어떤 출력으로 끝났는지
(exit code·소요 시간 포함) 그대로 보입니다. `중단` 버튼으로 언제든 멈출 수 있습니다.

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
npm test                      # 도구·보안·에이전트 루프 테스트 10개
node bin/forge.js --mock      # 모델 없이 UI/도구 동작 확인
node bin/forge.js --workspace ~/dev/my-app --port 7802 --no-shell
```

구조:

```
bin/forge.js        실행기(토큰·모델 탐색·서버 기동)
src/server.js       HTTP/SSE, 인증, 정적 파일
src/agent.js        에이전트 루프 + 도구 호출 파서 + 시스템 프롬프트
src/tools.js        파일/셸/git 도구 + 워크스페이스 감옥
src/model.js        node-llama-cpp 엔진(+ 목업 엔진)
src/model-install.js 첫 실행 자동 다운로드(사양 기반 크기 선택)
src/memory.js       개인 기억(.forge/memory.md)
src/config.js       설정·토큰·모델 탐색
web/                UI (index.html, app.js, style.css)
scripts/get-model.mjs  GGUF 다운로더
test/               node:test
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
- **응답이 매우 느림** → 더 작은 모델(3B)로, 또는 `contextSize` 를 4096 으로 낮추기
- **도구를 안 쓰고 설명만 함** → 모델이 지시를 약하게 따르는 경우입니다. 7B 이상 권장, `temperature` 0.1~0.2
- **셸을 막고 싶다** → `node bin/forge.js --no-shell` 또는 `.forge/config.json` 에 `"shellEnabled": false`
