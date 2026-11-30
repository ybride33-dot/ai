#!/usr/bin/env node
// FORGE — 로컬 모델(.gguf) 내려받기. 인터넷이 되는 이 PC에서만 실행하면 된다.
// 사용법: npm run model            (기본 7B)
//         npm run model -- --size 3b|7b|14b
//         npm run model -- --url <gguf 직링크>
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import os from 'node:os';

import { MODEL_CATALOG } from '../src/model-install.js';

const MODELS = Object.fromEntries(Object.entries(MODEL_CATALOG).map(([k, v]) => [k, {
  label: v.id,
  uri: v.uri,
  url: v.url,
  size: `~${(v.bytes / 1024 ** 3).toFixed(1)} GB`,
  ram: k === '3b' ? '8GB+' : k === '7b' ? '16GB+' : '32GB+',
}]));


const argv = process.argv.slice(2);
const getArg = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : '';
};

const size = getArg('--size') || '7b';
const pick = MODELS[size];
const customUrl = getArg('--url');
const dir = path.join(process.cwd(), 'models');
fs.mkdirSync(dir, { recursive: true });

const gb = os.totalmem() / 1024 ** 3;
console.log(`\n  이 PC: RAM ${gb.toFixed(1)}GB · CPU ${os.cpus().length}코어 · ${os.platform()}`);
if (pick && gb < 8 && size === '7b') console.log('  ⚠ 8GB 미만이면 --size 3b 를 권장합니다.');

if (!customUrl) {
  console.log(`  모델: ${pick.label} (${pick.size}, 권장 RAM ${pick.ram})\n`);
}

async function main() {
  let mod;
  try {
    mod = await import('node-llama-cpp');
  } catch {
    console.log('  ✗ node-llama-cpp 가 없습니다. 먼저 `npm install` 을 실행하세요.\n');
    process.exit(1);
  }

  const resolver = mod.resolveModelFile || mod.createModelDownloader;
  if (!resolver) throw new Error('이 버전의 node-llama-cpp 에는 다운로더가 없습니다.');

  let file;
  if (customUrl) {
    file = await mod.resolveModelFile(customUrl, { directory: dir, cli: true });
  } else {
    file = await mod.resolveModelFile(pick.uri, { directory: dir, cli: true });
  }
  console.log(`\n  ✓ 준비 완료: ${file}\n  이제 \`npm start\` 로 실행하세요.\n`);
}

main().catch((err) => {
  console.log(`\n  ✗ 자동 다운로드 실패: ${err.message}`);
  console.log('\n  수동으로 받아도 됩니다:');
  if (pick) {
    console.log(`    1) 브라우저에서 열기: ${pick.url}`);
    console.log(`    2) 받은 .gguf 파일을 ${dir} 폴더에 넣기`);
    console.log('    3) npm start\n');
  }
});
