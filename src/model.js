import fs from 'node:fs';
import { isTermux } from './device.js';

// FORGE — 로컬 추론 엔진 (node-llama-cpp). 외부 API/Ollama 를 쓰지 않는다.
// FORGE_MOCK=1 이면 완전 오프라인 목업 엔진으로 UI/에이전트 루프를 검증한다.

export async function createMockEngine(script = []) {
  const queue = script.slice();
  // 데모/스크린샷에서 실제 속도처럼 보이도록 청크 지연을 조절할 수 있다 (기본 2ms)
  const chunkMs = Math.max(0, Number(process.env.FORGE_MOCK_MS) || 2);
  const stats = { prompts: 0, chars: 0 };
  return {
    kind: 'mock',
    stats,
    modelInfo: { path: 'mock', contextSize: 0 },
    createChat({ chatId }) {
      let i = 0;
      return {
        chatId,
        async prompt(text, { onDelta, signal } = {}) {
          const out = queue.length ? queue[Math.min(i, queue.length - 1)] : `<final>목업: "${String(text).slice(0, 40)}"</final>`;
          i += 1;
          stats.prompts += 1;
          for (const ch of out.match(/[\s\S]{1,24}/g) || []) {
            if (signal?.aborted) break;
            stats.chars += ch.length;
            onDelta?.(ch);
            if (chunkMs) await new Promise((r) => setTimeout(r, chunkMs));
          }
          return out;
        },
        reset() { i = 0; },
        dispose() {},
      };
    },
    async dispose() {},
  };
}

function termuxHint(err) {
  const why = err?.message ? `\n원인: ${err.message}` : '';
  if (isTermux()) {
    return 'node-llama-cpp 를 불러오지 못했습니다. Termux 에는 사전 빌드 바이너리가 없어 직접 빌드해야 합니다.\n'
      + '  터미널에서 `npm run termux` 를 실행하세요 (cmake/clang 설치 후 5~20분, 기기 성능에 따라 더 걸림).'
      + why;
  }
  return 'node-llama-cpp 가 설치되어 있지 않습니다. `npm install` 을 먼저 실행하세요.' + why;
}

export async function createEngine({ cfg, modelPath, log = () => {}, mock = false }) {
  if (mock || process.env.FORGE_MOCK === '1') {
    let script = [];
    const scriptPath = process.env.FORGE_MOCK_SCRIPT;
    if (scriptPath) {
      try { script = JSON.parse(fs.readFileSync(scriptPath, 'utf8')); } catch { script = []; }
    }
    log(`mock 엔진으로 시작합니다 (스크립트 ${script.length}개)`);
    return createMockEngine(script);
  }
  if (!modelPath) throw new Error('모델 파일(.gguf)이 없습니다. `npm run model` 로 내려받으세요.');

  let mod;
  try {
    mod = await import('node-llama-cpp');
  } catch (err) {
    throw new Error(termuxHint(err));
  }
  const { getLlama, LlamaChatSession } = mod;

  const contextSize = Number(cfg.contextSize) || 4096;
  const threads = Number(cfg.threads) || 0;
  const batchSize = Number(cfg.batchSize) || 512;
  const kv = String(cfg.kvCacheType || 'f16');
  const gpuLayers = cfg.gpuLayers === undefined ? 'auto' : cfg.gpuLayers;

  log(`모델 로딩: ${modelPath}`);
  let llama;
  try {
    llama = await getLlama();
  } catch (err) {
    throw new Error(termuxHint(err));
  }

  // GPU 가 있으면 자동으로 올린다(폰은 0). 실패하면 CPU 로 폴백.
  let model;
  try {
    model = await llama.loadModel({ modelPath, gpuLayers });
  } catch (err) {
    log(`GPU 로드 실패 → CPU 로 재시도 (${err.message})`);
    model = await llama.loadModel({ modelPath, gpuLayers: 0 });
  }

  // 저사양/폰: KV 캐시 q8_0 + flash attention 으로 메모리·속도 확보. 실패하면 기본값.
  const contextOpts = { contextSize, batchSize, threads: threads || undefined, flashAttention: true };
  if (kv && kv !== 'f16') { contextOpts.typeK = kv; contextOpts.typeV = kv; }
  let context;
  const t0 = Date.now();
  try {
    context = await model.createContext(contextOpts);
  } catch (err) {
    log(`고급 문맥 옵션 실패 → 기본값으로 재시도 (${err.message})`);
    context = await model.createContext({ contextSize, batchSize });
  }
  log(`모델 준비 완료 · context ${context.contextSize || contextSize} · threads ${threads || 'auto'} · KV ${kv} · ${Date.now() - t0}ms`);

  // 폰에서는 문맥이 하나뿐이므로 채팅 하나만 유지한다(메모리 절약).
  let active = null;

  return {
    kind: 'llama',
    modelInfo: { path: modelPath, contextSize: context.contextSize || contextSize, kvCacheType: kv, threads },
    createChat({ chatId, system }) {
      if (active && active.chatId === chatId) return active.chat;
      if (active) active.chat.dispose();
      const sequence = context.getSequence();
      const session = new LlamaChatSession({ contextSequence: sequence, systemPrompt: system });
      const chat = {
        chatId,
        async prompt(text, { onDelta, signal } = {}) {
          let acc = '';
          const local = new AbortController();
          const onOuterAbort = () => local.abort();
          if (signal) {
            if (signal.aborted) local.abort();
            else signal.addEventListener('abort', onOuterAbort, { once: true });
          }
          try {
            await session.prompt(text, {
              temperature: cfg.temperature,
              maxTokens: cfg.maxTokensPerStep,
              signal: local.signal,
              onTextChunk: (chunk) => {
                acc += chunk;
                onDelta?.(chunk);
              },
            });
            return acc;
          } catch (err) {
            // 조기 종료/사용자 중단은 정상 흐름: 지금까지 생성한 텍스트를 그대로 쓴다.
            if (local.signal.aborted || signal?.aborted || err?.name === 'AbortError') return acc;
            throw err;
          } finally {
            signal?.removeEventListener?.('abort', onOuterAbort);
          }
        },
        reset() {
          try { session.setChatHistory([]); } catch { /* ignore */ }
        },
        dispose() {
          try { sequence.dispose(); } catch { /* ignore */ }
          if (active?.chat === chat) active = null;
        },
      };
      active = { chatId, chat };
      return chat;
    },
    async dispose() {
      active?.chat.dispose();
      active = null;
      try { await context.dispose(); } catch { /* ignore */ }
      try { await model.dispose(); } catch { /* ignore */ }
    },
  };
}

/** 아직 모델이 없을 때도 화면이 뜨도록 하는 안내용 엔진 */
export function createPendingEngine(message) {
  return {
    kind: 'pending',
    modelInfo: { path: '', contextSize: 0 },
    createChat() {
      return {
        async prompt(_text, { onDelta } = {}) {
          const out = `<final>${message}</final>`;
          onDelta?.(out);
          return out;
        },
        reset() {},
        dispose() {},
      };
    },
    async dispose() {},
  };
}
