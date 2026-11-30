// FORGE — 에이전트 루프와 도구 호출 프로토콜
// 어떤 instruct 모델이든 쓸 수 있도록 "텍스트 태그" 프로토콜을 쓴다.
//   <tool name="read_file">{"path":"src/app.js"}</tool>
//   <final>...</final>

import { TOOL_SPECS } from './tools.js';
import { readMemory } from './memory.js';

export function systemPrompt(workspace, memory = '') {
  const toolLines = TOOL_SPECS.map((t) => `- ${t.name} ${t.args}   // ${t.desc}`).join('\n');
  return `너는 FORGE, 사용자의 컴퓨터에서만 동작하는 개인 코딩 에이전트다.
작업 루트: ${workspace}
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

사용 가능한 도구:
${toolLines}

중요: 설명만 하지 말고 실제로 도구를 호출해 파일을 만들어라. 도구 호출 없이 끝내면 사용자는 아무것도 얻지 못한다.`;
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

export function createChatSession({ engine, chatId, workspace }) {
  const memory = readMemory(workspace);
  return engine.createChat({ chatId, system: systemPrompt(workspace, memory) });
}

/**
 * 한 턴 실행: 사용자 입력 → (도구 호출 → 결과) 반복 → final
 * emit(event) 로 UI에 진행 상황을 흘려보낸다.
 */
export async function runTurn({ chat, toolbox, cfg, input, emit, signal }) {
  let prompt = input;
  const steps = [];

  for (let step = 0; step < cfg.maxSteps; step++) {
    if (signal?.aborted) {
      emit({ type: 'error', message: '사용자가 중단했습니다.' });
      return;
    }
    let text = '';
    emit({ type: 'step', index: step });
    await chat.prompt(prompt, {
      onDelta: (d) => { text += d; emit({ type: 'delta', text: d }); },
      signal,
    });

    const tool = parseTool(text);
    if (tool) {
      emit({ type: 'tool', name: tool.name, args: tool.args });
      const started = Date.now();
      const res = await toolbox.call(tool.name, tool.args);
      const ms = Date.now() - started;
      steps.push({ name: tool.name, ok: res.ok, ms });
      emit({ type: 'tool_result', name: tool.name, ok: res.ok, ms, output: res.output.slice(0, 2000) });
      prompt = `<result name="${tool.name}" ok="${res.ok}" ms="${ms}">\n${res.output}\n</result>`;
      continue;
    }

    const final = parseFinal(text) ?? text.trim();
    emit({ type: 'final', text: final, steps });
    return;
  }

  emit({ type: 'error', message: `도구 호출이 ${cfg.maxSteps}단계를 넘어 중단했습니다.`, steps });
}
