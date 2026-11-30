import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Workspace, createToolbox } from '../src/tools.js';
import { createChatSession, runTurn } from '../src/agent.js';
import { createMockEngine } from '../src/model.js';
import { defaultConfig } from '../src/config.js';

function tmpWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'forge-test-'));
}

test('에이전트가 파일 생성 → 패치 → 실행 → final 까지 완주한다', async () => {
  const dir = tmpWorkspace();
  const cfg = defaultConfig({ workspace: dir, maxSteps: 8 });
  const ws = new Workspace(dir);
  const toolbox = createToolbox(ws, cfg);

  const script = [
    '<tool name="write_file">{"path":"hello.js","content":"export const hi = () => \\"v1\\";\\n"}</tool>',
    '<tool name="patch_file">{"path":"hello.js","find":"v1","replace":"v2"}</tool>',
    '<tool name="run">{"cmd":"node -e \\"import(\'./hello.js\').then(m=>console.log(m.hi()))\\""}</tool>',
    '<final>hello.js 를 만들고 v2 로 바꾼 뒤 실행까지 확인했습니다.</final>',
  ];
  const engine = await createMockEngine(script);
  const chat = createChatSession({ engine, chatId: 'test', workspace: dir });

  const events = [];
  await runTurn({ chat, toolbox, cfg, input: 'hello.js 만들어줘', emit: (e) => events.push(e) });

  const written = fs.readFileSync(path.join(dir, 'hello.js'), 'utf8');
  assert.match(written, /v2/);

  const results = events.filter((e) => e.type === 'tool_result');
  assert.equal(results.length, 3);
  assert.ok(results.every((r) => r.ok), '모든 도구 호출이 성공해야 한다');
  assert.match(results[2].output, /v2/, '셸 실행 결과에 v2 가 찍혀야 한다');

  const final = events.find((e) => e.type === 'final');
  assert.ok(final && final.text.includes('hello.js'));
});

test('읽기 도구는 줄 번호를 붙여 반환한다', async () => {
  const dir = tmpWorkspace();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\nthree\n');
  const cfg = defaultConfig({ workspace: dir });
  const toolbox = createToolbox(new Workspace(dir), cfg);
  const res = await toolbox.call('read_file', { path: 'a.txt', start: 2, end: 3 });
  assert.ok(res.ok);
  assert.match(res.output, /2 \| two/);
  assert.match(res.output, /3 \| three/);
  assert.doesNotMatch(res.output, /one/);
});

test('patch 는 여러 곳 일치 시 all 없이는 거부한다', async () => {
  const dir = tmpWorkspace();
  fs.writeFileSync(path.join(dir, 'b.txt'), 'x\nx\n');
  const toolbox = createToolbox(new Workspace(dir), defaultConfig({ workspace: dir }));
  const denied = await toolbox.call('patch_file', { path: 'b.txt', find: 'x', replace: 'y' });
  assert.equal(denied.ok, false);
  const allowed = await toolbox.call('patch_file', { path: 'b.txt', find: 'x', replace: 'y', all: true });
  assert.equal(allowed.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8'), 'y\ny\n');
});

test('셸 비활성 설정이면 run 이 거부된다', async () => {
  const dir = tmpWorkspace();
  const toolbox = createToolbox(new Workspace(dir), defaultConfig({ workspace: dir, shellEnabled: false }));
  const res = await toolbox.call('run', { cmd: 'echo hi' });
  assert.equal(res.ok, false);
  assert.match(res.output, /꺼져/);
});

test('remember 도구가 .forge/memory.md 에 누적되고 다음 세션 프롬프트에 들어간다', async () => {
  const dir = tmpWorkspace();
  const cfg = defaultConfig({ workspace: dir });
  const toolbox = createToolbox(new Workspace(dir), cfg);
  const res = await toolbox.call('remember', { note: '이 프로젝트는 npm 대신 pnpm 을 쓴다' });
  assert.equal(res.ok, true);

  const { readMemory } = await import('../src/memory.js');
  const memory = readMemory(dir);
  assert.match(memory, /pnpm/);

  const { systemPrompt } = await import('../src/agent.js');
  assert.match(systemPrompt(dir, memory), /pnpm/);
});
