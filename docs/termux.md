# FORGE on Termux (안드로이드 폰/태블릿)

폰에서 FORGE 를 돌리기 위한 설치·운영 안내입니다.
**외부 API·Ollama 없이** 폰 안에서 모델이 직접 돌아갑니다.

## 왜 따로 빌드해야 하나

`node-llama-cpp` 는 `@node-llama-cpp/linux-arm64` 같은 **사전 빌드 바이너리**를 내려받습니다.
그 바이너리는 **glibc** 용인데, Termux 는 안드로이드의 **bionic libc** 를 씁니다.
그래서 그대로는 `cannot open shared object file` / `libc.so.6 not found` 류의 오류가 납니다.
→ `npm run termux` 로 **소스에서 직접 컴파일**해야 합니다.

## 설치

```bash
# 1) 기본 패키지 (한 번만)
pkg update
pkg install -y nodejs-lts git cmake clang make python

# 2) 코드와 의존성
git clone <이 저장소> ~/forge
cd ~/forge
npm install

# 3) Termux 용으로 node-llama-cpp 빌드 (5~20분)
npm run termux
```

`npm run termux` 는 다음을 합니다.

1. Termux 환경인지, 빌드 도구가 다 있는지 확인
2. 디스크 여유 공간 확인
3. `npm rebuild node-llama-cpp --build-from-source`
4. `import('node-llama-cpp')` 로 실제 로드까지 검증

옵션:

```bash
npm run termux -- --check     # 확인만
npm run termux -- --install   # 빠진 패키지를 pkg install 로 자동 설치
npm run termux -- --build     # 확인 후 바로 빌드
```

## 실행

```bash
cd ~/forge
npm start
```

- 첫 실행 때 **기기 RAM 을 보고 모델을 자동으로 고릅니다.**
  - RAM 3GB 이하 → 0.5B (~0.5GB)
  - RAM 3~4.5GB → 1.5B (~1.1GB)
  - RAM 4.5~8GB → 3B (~2.0GB)
  - RAM 8GB+ → 3B, 문맥 4096
- 터미널에 `http://127.0.0.1:7801/?token=…` 주소가 뜹니다.
  폰의 Chrome 주소창에 **그대로 붙여넣으면** 됩니다. (같은 기기이므로 127.0.0.1 접속 가능)
- 실행 시 `termux-wake-lock` 이 자동으로 걸려 화면이 꺼져도 서버가 살아 있습니다.
  `Ctrl+C` 로 종료하면 자동 해제됩니다.

모델 크기·문맥·스레드를 직접 정하려면:

```bash
npm start -- --size 1.5b
npm start -- --size 1.5b --ctx 2048 --threads 4
npm start -- --threads 2          # 발열/배터리 절약
npm run model -- --size 1.5b      # 모델만 미리 받기
npm run model:list                # 이 기기 추천 + 전체 목록
```

## 속도가 나오는 이유

폰에서는 **prefill(프롬프트 읽기)이 생성보다 훨씬 비쌉니다.** 그래서 다음을 자동으로 합니다.

| 장치 | 폰 기본값 |
| --- | --- |
| 문맥 | 1024 ~ 4096 (RAM 에 따라) |
| KV 캐시 | `q8_0` (f16 대비 메모리 절반 → 같은 RAM 으로 문맥 2배) |
| 스레드 | 4~6 (big.LITTLE 에서 전부 쓰면 오히려 느림) |
| 도구 출력 예산 | 1200~6000자 (문맥의 약 90%) |
| 단계당 최대 토큰 | 256~512 |
| GPU | 끔 (CPU 전용) |
| 조기 종료 | `<tool>`/`<final>` 완성 즉시 생성 중단 |

체감 속도(대략):

| 모델 | 최신 폰 (8코어, 8GB) | 중급 폰 (6GB) |
| --- | --- | --- |
| 0.5B | 20~35 tok/s | 15~25 tok/s |
| 1.5B | 8~16 tok/s | 5~10 tok/s |
| 3B | 3~7 tok/s | 2~4 tok/s |

> 수치는 기기·발열·백그라운드 앱에 따라 크게 달라집니다. 상단 칩의 `tok/s` 와 첫 토큰 시간으로
> 실제 상태를 확인하세요. 발열로 스로틀링되면 30~50% 떨어집니다.

## 폰에서 쓰는 요령

- **충전 중에 쓰기**: 배터리 절약 모드가 켜지면 CPU 클럭이 크게 떨어집니다.
- **Termux 배터리 최적화 예외**: 설정 → 앱 → Termux → 배터리 → "제한 없음".
- **저장 공간**: 모델은 `~/forge/models/` 에 있습니다. 1.5B 기준 1.1GB.
  다른 폴더로 옮기려면 `--model /path/to.gguf`.
- **여러 프로젝트**: `node bin/forge.js --workspace ~/dev/myapp`.
  `~/storage/shared` 같은 공유 저장소는 Termux 권한 때문에 느릴 수 있습니다.
- **화면이 작아 도구 카드가 접혀 보이면** 카드를 탭하면 펼쳐집니다.
- **응답이 너무 느리면**: `--size 0.5b --ctx 1024 --threads 4` 로 낮춰 보세요.
  0.5B 는 복잡한 리팩터링은 못 하지만, 한 파일 고치기·오타 수정·테스트 추가에는 충분합니다.

## 빌드가 실패할 때

| 증상 | 해결 |
| --- | --- |
| `cmake: command not found` | `pkg install -y cmake` |
| `clang: command not found` | `pkg install -y clang make` |
| `Python.h: No such file` | `pkg install -y python` |
| `ld: cannot find -lstdc++` | `pkg install -y binutils libc++` |
| 빌드 중 메모리 부족(OOM, 앱 종료) | 다른 앱 모두 종료, `--threads 1` 로 빌드: `MAKEFLAGS=-j1 npm rebuild node-llama-cpp --build-from-source` |
| `libc.so.6: cannot open shared object file` | 사전 빌드 바이너리를 쓰고 있음 → `npm run termux -- --build` |
| 로드는 되는데 추론 시 크래시 | `npm rebuild node-llama-cpp --build-from-source` 다시, 그래도 안 되면 `pkg upgrade` |

빌드 로그가 길어 원인을 찾기 어려우면:

```bash
npm rebuild node-llama-cpp --build-from-source 2>&1 | tail -60
```

## 알려진 제약

- **GPU 가속 없음**: 안드로이드에서 Vulkan 백엔드는 자동으로 잡히지 않습니다. CPU 로만 돕니다.
- **백그라운드 종료**: 안드로이드가 Termux 를 죽이면 서버도 죽습니다.
  wake-lock + 배터리 예외로 대부분 해결되지만, 제조사(삼성/샤오미) 정책에 따라 다를 수 있습니다.
- **파일 접근**: Termux 홈(`~/`) 안이 가장 안전하고 빠릅니다.
  공유 저장소를 쓰려면 `termux-setup-storage` 후 `~/storage/shared/...` 경로를 워크스페이스로 지정하세요.
- **모델 다운로드**: 모바일 데이터를 쓸 수 있습니다. 중간에 끊겨도 `npm run model` 이 **이어받기**를 시도합니다.
