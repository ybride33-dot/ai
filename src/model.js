import fs from 'node:fs';

// FORGE — 로컬 추론 엔진 (node-llama-cpp). 외부 API/Ollama 를 쓰지 않는다.
// FORGE_MOCK=1 이면 완전 오프라인 목업 엔진으로 UI/에이전트 루프를 검증한다.

export async function createMockEngine(script = []) {
  const queue = script.slice();
  return {
    kind: 'mock',
    modelInfo: { path: 'mock', contextSize: 0 },
    createChat({ chatId }) {
      let i = 0;
      return {
        chatId,
        async prompt(text, { onDelta } = {}) {
          const out = queue.length ? queue[Math.min(i, queue.length - 1)] : `<final>목업: "${String(text).slice(0, 40)}"</final>`;
          i += 1;
          for (const ch of out.match(/[\s\S]{1,24}/g) || []) {
            onDelta?.(ch);
            await new Promise((r) => setTimeout(r, 2));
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
  } catch {
    throw new Error('node-llama-cpp 가 설치되어 있지 않습니다. `npm install` 을 먼저 실행하세요.');
  }
  const { getLlama, LlamaChatSession } = mod;
  log(`모델 로딩: ${modelPath}`);
  const llama = await getLlama();
  const model = await llama.loadModel({ modelPath, gpuLayers: 0 });
  const context = await model.createContext({ contextSize: cfg.contextSize });
  log(`모델 준비 완료 (context ${cfg.contextSize})`);

  const chats = new Map();
  return {
    kind: 'llama',
    modelInfo: { path: modelPath, contextSize: cfg.contextSize },
    createChat({ chatId, system }) {
      const existing = chats.get(chatId);
      if (existing) return existing;
      const sequence = context.getSequence();
      const session = new LlamaChatSession({ contextSequence: sequence, systemPrompt: system });
      const chat = {
        async prompt(text, { onDelta, signal } = {}) {
          const out = await session.prompt(text, {
            temperature: cfg.temperature,
            maxTokens: cfg.maxTokensPerStep,
            signal,
            onTextChunk: (chunk) => onDelta?.(chunk),
          });
          return out;
        },
        reset() {
          try { session.setChatHistory([]); } catch { /* ignore */ }
        },
        dispose() {
          try { sequence.dispose(); } catch { /* ignore */ }
          chats.delete(chatId);
        },
      };
      chats.set(chatId, chat);
      return chat;
    },
    async dispose() {
      for (const c of chats.values()) c.dispose();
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
