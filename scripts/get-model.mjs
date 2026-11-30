#!/usr/bin/env node
// FORGE — 로컬 모델(.gguf) 내려받기. 인터넷이 되는 이 기기에서 한 번만 실행하면 된다.
// 사용법: npm run model                (기기에 맞는 크기 자동)
//         npm run model -- --size 3b
//         npm run model -- --size 1.5b      (폰 권장)
//         npm run model -- --list
//         npm run model -- --url <gguf 직링크>
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { MODEL_CATALOG, pickSize, SIZE_KEYS, findInstalled } from '../src/model-install.js';
import { profileDevice, describeDevice, isTermux } from '../src/device.js';

const argv = process.argv.slice(2);
const getArg = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : '';
};

const profile = profileDevice();
const dir = path.join(process.cwd(), 'models');
fs.mkdirSync(dir, { recursive: true });

const gb = (v) => `~${(v / 1024 ** 3).toFixed(1)}GB`;

if (argv.includes('--list')) {
  console.log(`\n  ${describeDevice(profile)}\n`);
  for (const key of SIZE_KEYS) {
    const m = MODEL_CATALOG[key];
    console.log(`  ${key.padEnd(5)} ${m.id.padEnd(42)} ${gb(m.bytes).padStart(8)}  ${m.note}`);
  }
  console.log(`\n  사용법: npm run model -- --size ${profile.modelSize}\n`);
  process.exit(0);
}

const size = getArg('--size') || pickSize(profile);
const pick = MODEL_CATALOG[size];
const customUrl = getArg('--url');

console.log(`\n  이 기기: ${profile.label} (${profile.platform})`);
console.log(`  자동 선택: ${profile.modelSize} · ctx ${profile.contextSize} · threads ${profile.threads} · KV ${profile.kvCacheType}`);
if (isTermux()) console.log('  Termux: 저장 공간이 넉넉한지 확인하세요 (모델은 models/ 폴더에 들어갑니다)');

if (!customUrl && !pick) {
  console.log(`\n  ✗ 알 수 없는 크기: ${size} (가능: ${SIZE_KEYS.join(', ')})\n`);
  process.exit(1);
}

if (!customUrl) {
  console.log(`  모델: ${pick.id} (${gb(pick.bytes)}) · ${pick.note}\n`);
}

async function main() {
  const already = findInstalled(dir, profile, { size: getArg('--size'), strict: Boolean(getArg('--size')) });
  if (already && !customUrl) {
    console.log(`  ✓ 이미 있습니다: ${already}\n  이제 \`npm start\` 로 실행하세요.\n`);
    return;
  }

  let mod;
  try {
    mod = await import('node-llama-cpp');
  } catch {
    console.log(isTermux()
      ? '  ✗ node-llama-cpp 가 없습니다. Termux 는 `npm run termux` 로 먼저 빌드하세요.\n'
      : '  ✗ node-llama-cpp 가 없습니다. 먼저 `npm install` 을 실행하세요.\n');
    process.exit(1);
  }

  const resolver = mod.resolveModelFile || mod.createModelDownloader;
  if (!resolver) throw new Error('이 버전의 node-llama-cpp 에는 다운로더가 없습니다.');

  let lastPct = -10;
  const onProgress = (evt) => {
    const done = Number(evt?.downloadedSize ?? evt?.downloaded ?? 0);
    const total = Number(evt?.totalSize ?? evt?.total ?? 0);
    if (!total) return;
    const pct = Math.floor((done / total) * 100);
    if (pct >= lastPct + 10) { lastPct = pct; console.log(`  내려받는 중… ${pct}% (${gb(done)} / ${gb(total)})`); }
  };

  const file = await mod.resolveModelFile(customUrl || pick.uri, { directory: dir, cli: true, onProgress });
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
