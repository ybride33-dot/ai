import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Workspace, createToolbox } from '../src/tools.js';
import { createChatSession, runTurn } from '../src/agent.js';
import { createMockEngine } from '../src/model.js';
import { defaultConfig, loadConfig, findLocalModel } from '../src/config.js';
import { profileFrom, tuneWithDevice } from '../src/device.js';
import { pickSize, MODEL_CATALOG, findInstalled } from '../src/model-install.js';
import { createStopGate, compactResult, estimateTokens, tokensPerSecond } from '../src/stream.js';

function tmpWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'forge-perf-'));
}

// ---------------------------------------------------------------- 기기 프로파일

test('폰(Termux)은 RAM 에 따라 더 작은 모델·문맥을 고른다', () => {
  const low = profileFrom({ ramGB: 2.5, cores: 8, termux: true });
  assert.equal(low.tier, 'micro');
  assert.equal(low.modelSize, '0.5b');
  assert.equal(low.contextSize, 1024);
  assert.equal(low.gpuLayers, 0);
  assert.equal(low.kvCacheType, 'q8_0');
  assert.ok(low.threads <= 4, '폰은 big.LITTLE 이라 스레드를 제한한다');

  const mid = profileFrom({ ramGB: 6, cores: 8, termux: true });
  assert.equal(mid.tier, 'mid');
  assert.equal(mid.modelSize, '3b');
  assert.ok(mid.contextSize >= 2048 && mid.contextSize <= 4096);
  assert.ok(mid.maxResultChars < 4000, '작은 문맥에서는 도구 결과 예산도 줄어야 한다');

  const big = profileFrom({ ramGB: 8, cores: 8, termux: true });
  assert.equal(big.tier, 'large');
  assert.equal(big.kvCacheType, 'q8_0');
});

test('PC 는 기존 모델 기준(12GB↑ 7B, 30GB↑ 14B)을 유지한다', () => {
  assert.equal(profileFrom({ ramGB: 6, cores: 4 }).modelSize, '3b');
  assert.equal(profileFrom({ ramGB: 16, cores: 8 }).modelSize, '7b');
  assert.equal(profileFrom({ ramGB: 32, cores: 12 }).modelSize, '14b');
  assert.equal(profileFrom({ ramGB: 16, cores: 8 }).gpuLayers, 'auto');
  assert.equal(pickSize(profileFrom({ ramGB: 16, cores: 8 })), '7b');
  assert.equal(pickSize(profileFrom({ ramGB: 3, cores: 8, termux: true })), '0.5b');
});

test('모델 카탈로그에 폰용 0.5b/1.5b 가 있고 크기가 작은 순서다', () => {
  const sizes = ['0.5b', '1.5b', '3b', '7b', '14b'];
  assert.deepEqual(Object.keys(MODEL_CATALOG), sizes);
  for (const k of sizes) {
    assert.match(MODEL_CATALOG[k].url, /^https:\/\/huggingface\.co\/Qwen\/.*\.gguf$/);
  }
  assert.ok(MODEL_CATALOG['0.5b'].bytes < MODEL_CATALOG['1.5b'].bytes);
});

test('기기 튜닝은 .forge/config.json 값보다 약하다', () => {
  const profile = profileFrom({ ramGB: 3, cores: 8, termux: true });
  const cfg = loadConfig(tmpWorkspace(), { contextSize: 2048 }, profile);
  assert.equal(cfg.contextSize, 2048);
  assert.equal(cfg.maxSteps, profile.maxSteps);
  assert.equal(cfg.device.termux, true);
  assert.equal(tuneWithDevice(defaultConfig(), profile).maxTokensPerStep, profile.maxTokensPerStep);
});

// ---------------------------------------------------------------- 조기 종료 게이트

test('stop gate 는 완성된 <tool> 에서 즉시 멈추고, 미완성 JSON 에서는 멈추지 않는다', () => {
  const gate = createStopGate();
  assert.equal(gate.feed('<tool name="read_file">{"path":"a'), null);
  assert.equal(gate.reason, null);
  assert.equal(gate.feed('.js"}'), null);
  assert.equal(gate.feed('</tool>'), 'tool');
  assert.equal(gate.feed('그리고 설명을 계속...'), 'tool', '이미 멈췄으면 이후 청크는 무시');
});

test('stop gate 는 <final> 과 설명 속 예시를 구분한다', () => {
  const prose = createStopGate();
  assert.equal(prose.feed('형식은 <tool name="x">{...}</tool> 입니다.'), null, 'JSON 이 아닌 예시로는 멈추지 않는다');

  const fin = createStopGate();
  assert.equal(fin.feed('<final>요약'), null);
  assert.equal(fin.feed('입니다.</final>'), 'final');
});

// ---------------------------------------------------------------- 결과 압축

test('compactResult 는 예산 안으로 자르고 생략 표시를 남긴다', () => {
  const text = 'HEAD'.repeat(500) + 'TAIL'.repeat(500);
  const out = compactResult(text, { maxChars: 600, keepTail: 0.4 });
  assert.ok(out.length <= 700, `길이 ${out.length}`);
  assert.match(out, /생략/);
  assert.match(out, /TAIL/);
  assert.equal(compactResult('짧음', { maxChars: 600 }), '짧음');
  assert.equal(estimateTokens(300), 100);
  assert.equal(tokensPerSecond(100, 2000), 50);
  assert.equal(tokensPerSecond(0, 500), 0);
});

// ---------------------------------------------------------------- 루프 통합

test('도구 호출 뒤 설명이 길어도 조기 종료로 잘라내고 다음 단계로 넘어간다', async () => {
  const dir = tmpWorkspace();
  const cfg = defaultConfig({ workspace: dir, maxSteps: 4, maxResultChars: 500 });
  const toolbox = createToolbox(new Workspace(dir), cfg);

  const noise = '이 부분은 모델이 습관적으로 덧붙이는 긴 설명입니다. '.repeat(40);
  const script = [
    `<tool name="write_file">{"path":"a.txt","content":"hello"}</tool>\n${noise}`,
    `<tool name="read_file">{"path":"a.txt"}</tool>\n${noise}`,
    '<final>a.txt 를 만들고 확인했습니다.</final>\n' + noise,
  ];
  const engine = await createMockEngine(script);
  const chat = createChatSession({ engine, chatId: 'perf', workspace: dir });

  const events = [];
  const started = Date.now();
  await runTurn({ chat, toolbox, cfg, input: 'a.txt 만들어줘', emit: (e) => events.push(e) });
  const elapsed = Date.now() - started;

  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'hello');
  const stats = events.filter((e) => e.type === 'stats');
  assert.equal(stats.length, 3);
  assert.equal(stats[0].stop, 'tool', '도구 호출 직후 생성이 끊겨야 한다');
  assert.equal(stats[2].stop, 'final');
  assert.ok(stats.every((s) => s.tps >= 0 && s.tokens > 0));
  assert.ok(elapsed < 3000, `조기 종료가 동작하면 3초 안에 끝난다 (실제 ${elapsed}ms)`);

  const done = events.find((e) => e.type === 'final');
  assert.match(done.text, /a\.txt/);
  assert.ok(!done.text.includes('습관적으로'), '조기 종료된 꼬리 설명이 final 에 섞이면 안 된다');
});

test('긴 도구 출력은 모델에게 예산만큼만 전달된다', async () => {
  const dir = tmpWorkspace();
  fs.writeFileSync(path.join(dir, 'big.txt'), 'X'.repeat(4000));
  const cfg = defaultConfig({ workspace: dir, maxSteps: 3, maxResultChars: 400 });
  const toolbox = createToolbox(new Workspace(dir), cfg);
  const engine = await createMockEngine([
    '<tool name="read_file">{"path":"big.txt"}</tool>',
    '<final>읽었습니다</final>',
  ]);
  const chat = createChatSession({ engine, chatId: 'budget', workspace: dir });
  const prompts = [];
  const spied = {
    async prompt(text, opts) {
      prompts.push(text);
      return chat.prompt(text, opts);
    },
    reset() {},
    dispose() {},
  };
  await runTurn({ chat: spied, toolbox, cfg, input: '읽어줘', emit: () => {} });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /생략/);
  assert.ok(prompts[1].length < 1200, `전달 프롬프트가 짧아야 한다 (${prompts[1].length}자)`);
});

test('여러 모델이 있으면 이 기기에 맞는 크기를 고른다', () => {
  const dir = tmpWorkspace();
  const models = path.join(dir, 'models');
  fs.mkdirSync(models);
  for (const n of ['qwen2.5-coder-1.5b-instruct-q4_k_m.gguf', 'qwen2.5-coder-7b-instruct-q4_k_m.gguf']) {
    fs.writeFileSync(path.join(models, n), 'x');
  }
  const pc = profileFrom({ ramGB: 16, cores: 8 });
  assert.match(findInstalled(models, pc), /-7b-/);
  assert.match(findInstalled(models, pc, { size: '1.5b', strict: true }), /-1\.5b-/);
  assert.equal(findInstalled(models, pc, { size: '14b', strict: true }), '', '없는 크기는 빈 값 → 다운로드');

  const cfg = loadConfig(dir, {}, pc);
  assert.match(findLocalModel(dir, cfg), /-7b-/);
  assert.match(findLocalModel(dir, cfg, '1.5b'), /-1\.5b-/);
});
