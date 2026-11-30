// FORGE — 에이전트 루프와 도구 호출 프로토콜
// 어떤 instruct 모델이든 쓸 수 있도록 "텍스트 태그" 프로토콜을 쓴다.
//   <tool name="read_file">{"path":"src/app.js"}</tool>
//   <final>...</final>
//
// 속도 최적화의 핵심 두 가지:
//   1. <tool>/<final> 이 완성되는 순간 생성을 끊는다 (createStopGate + AbortController)
//   2. 도구 결과를 문맥 예산에 맞춰 잘라 되돌려준다 (compactResult)

import { TOOL_SPECS } from './tools.js';
import { readMemory } from './memory.js';
import { createStopGate, compactResult, estimateTokens, tokensPerSecond, mergeSignals } from './stream.js';

export function systemPrompt(workspace, memory = '', device = null) {
  const toolLines = TOOL_SPECS.map((t) => `- ${t.name} ${t.args}   // ${t.desc}`).join('\n');
  const budget = device
    ? `\n이 기기: ${device.label} · 문맥 ${device.contextSize}토큰 · 도구 결과는 ${device.maxResultChars}자까지만 전달된다.`
    : '';
  return `너는 FORGE, 사용자의 컴퓨터에서만 동작하는 개인 코딩 에이전트다.
작업 루트: ${workspace}${budget}
${memory ? `\n이 프로젝트에서 이미 배운 것(반드시 지킬 것):\n${memory}\n` : ''}규칙:
1. 파일을 직접 고칠 때는 반드시 도구를 사용한다. 추측으로 코드를 말하지 않는다.
2. 읽지 않은 파일을 수정하지 않는다. 먼저 read_file로 확인한다.
3. 한 번에 도구 하나만 호출한다. 호출 형식은 아래 두 줄 사이의 형태를 정확히 지킨다.
<tool name="도구이름">{"인자":"값"}</tool>
4. 도구 실행 결과는 <result ...>...</result> 로 돌아온다. 결과를 확인하고 다음 행동을 정한다.
5. 코드를 고친 뒤에는 가능하면 run 으로 빌드/테스트를 돌려 스스로 검증한다. 실패하면 에러를 읽고 고친다.
6. 모든 답변과 코드 주석은 한국어로 쓴다. (식별자·명령은 원문 유지)
7. 작업이 끝나면 <final>사용자에게 보여줄 요약</final> 로 마무리한다.
8. 프로젝트 규칙·사용자 취향·반복되는 실수를 알게 되면 remember 도구로 저장한다. 다음 세션에서도 지켜야 한다.
9. 속도가 생명이다. 파일은 필요한 줄만(start/end) 읽고, 찾을 때는 search 를 먼저 쓴다. 설명은 짧게.
10. 도구를 호출할 때는 인자 JSON 만 쓰고, 그 앞뒤에 다른 말을 붙이지 않는다.`;

}

const TOOL_RE = /<tool\s+name=["']([\w-]+)["']\s*>([\s\S]*?)<\/tool>/i;
const FINAL_RE = /<final>([\s\S]*?)<\/final>/i;

function parseJsonLoose(raw) {
  const cleaned = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(cleaned); } catch { /* fallthrough */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { /* ignore */ }
  }
  return null;
}

export function parseTool(text) {
  const m = text.match(TOOL_RE);
  if (m) {
    const args = parseJsonLoose(m[2]) ?? {};
    return { name: m[1], args };
  }
  // 폴백: ```json {"tool":"read_file","args":{...}} ```
  const fence = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
  if (fence) {
    const obj = parseJsonLoose(fence[1]);
    if (obj && (obj.tool || obj.name)) return { name: obj.tool || obj.name, args: obj.args || obj.arguments || obj.parameters || {} };
  }
  return null;
}

export function parseFinal(text) {
  const m = text.match(FINAL_RE);
  return m ? m[1].trim() : null;
}

export function createChatSession({ engine, chatId, workspace, device = null }) {
  const memory = readMemory(workspace);
  return engine.createChat({ chatId, system: systemPrompt(workspace, memory, device) });
}

/** 결과의 성격에 따라 꼬리를 얼마나 남길지 */
function tailShareFor(name) {
  if (name === 'run' || name === 'search') return 0.55;
  if (name === 'list_dir' || name === 'git') return 0.45;
  return 0.25;
}

/**
 * 한 턴 실행: 사용자 입력 → (도구 호출 → 결과) 반복 → final
 * emit(event) 로 UI에 진행 상황을 흘려보낸다.
 */
export async function runTurn({ chat, toolbox, cfg, input, emit, signal }) {
  let prompt = input;
  const steps = [];
  const budget = Number(cfg?.maxResultChars) || 6000;
  const maxSteps = Math.max(1, Number(cfg?.maxSteps) || 24);

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) {
      emit({ type: 'error', message: '사용자가 중단했습니다.' });
      return;
    }
    const started = Date.now();
    emit({ type: 'step', index: step, at: started });

    const gate = createStopGate();
    const stepCtl = new AbortController();
    const merged = mergeSignals(signal, stepCtl.signal);
    let text = '';
    let firstAt = 0;

    await chat.prompt(prompt, {
      signal: merged,
      onDelta: (d) => {
        if (!firstAt) {
          firstAt = Date.now();
          emit({ type: 'ttft', step, ms: firstAt - started });
        }
        text += d;
        emit({ type: 'delta', text: d });
        gate.feed(d);              // 완성된 <tool>/<final> 감지
        if (gate.reason && !stepCtl.signal.aborted) stepCtl.abort(); // 즉시 생성 중단
      },
    });

    if (signal?.aborted) {
      emit({ type: 'error', message: '사용자가 중단했습니다.' });
      return;
    }

    const ms = Date.now() - started;
    const tokens = estimateTokens(text.length);
    const genMs = Math.max(1, ms - (firstAt ? firstAt - started : 0));
    emit({
      type: 'stats',
      step,
      ms,
      ttftMs: firstAt ? firstAt - started : ms,
      chars: text.length,
      tokens,
      tps: tokensPerSecond(tokens, genMs),
      stop: gate.reason || 'limit',
    });

    const tool = parseTool(text);
    if (tool) {
      emit({ type: 'tool', name: tool.name, args: tool.args });
      const startedTool = Date.now();
      const res = await toolbox.call(tool.name, tool.args);
      const toolMs = Date.now() - startedTool;
      steps.push({ name: tool.name, ok: res.ok, ms: toolMs });
      emit({ type: 'tool_result', name: tool.name, ok: res.ok, ms: toolMs, output: res.output.slice(0, 1600) });
      const compact = compactResult(res.output, { maxChars: budget, keepTail: tailShareFor(tool.name) });
      prompt = `<result name="${tool.name}" ok="${res.ok}" ms="${toolMs}">\n${compact}\n</result>\n`
        + '다음 행동을 하라. 필요하면 도구 하나만 호출하고, 작업이 끝났으면 <final>로 요약하라.';
      continue;
    }

    const final = parseFinal(text) ?? text.trim();
    emit({ type: 'final', text: final, steps });
    return;
  }

  emit({ type: 'error', message: `도구 호출이 ${maxSteps}단계를 넘어 중단했습니다.`, steps });
}
