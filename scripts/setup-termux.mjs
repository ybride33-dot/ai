#!/usr/bin/env node
// FORGE — Termux(안드로이드) 설치 도우미.
//
// Termux 는 glibc 가 아니라 bionic libc 라서 node-llama-cpp 사전 빌드 바이너리가 동작하지 않는다.
// (linux-arm64 빌드는 glibc 용) → 소스에서 직접 컴파일해야 한다.
//
//   npm run termux            필요한 패키지 확인 + 안내만
//   npm run termux -- --install   pkg install 까지 자동 실행 (Termux 전용)
//   npm run termux -- --build     확인 후 바로 소스 빌드
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);

const C = {
  dim: '\x1b[2m', b: '\x1b[1m', g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', c: '\x1b[36m', x: '\x1b[0m',
};
const log = (s = '') => console.log(s);
const ok = (s) => log(`  ${C.g}✓${C.x} ${s}`);
const warn = (s) => log(`  ${C.y}!${C.x} ${s}`);
const bad = (s) => log(`  ${C.r}✗${C.x} ${s}`);

const isTermux = Boolean(
  process.env.TERMUX_VERSION
  || (process.env.PREFIX && String(process.env.PREFIX).includes('com.termux'))
  || process.platform === 'android',
);

function which(cmd) {
  return spawnSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0;
}

function run(cmd, args) {
  log(`\n  ${C.dim}$ ${cmd} ${args.join(' ')}${C.x}`);
  return spawnSync(cmd, args, { stdio: 'inherit' }).status === 0;
}

log(`\n${C.b}FORGE · Termux 설치 도우미${C.x}`);
log(`  node ${process.version} · ${process.platform} ${process.arch}`);
if (!isTermux) {
  warn('Termux 환경이 아닙니다. 이 스크립트는 안드로이드/Termux 전용입니다.');
  warn('PC 라면 `npm install` 만 하면 됩니다 (사전 빌드 바이너리 자동 사용).');
} else {
  ok('Termux 환경 감지');
}

// 1) 빌드 도구 확인
const need = ['node', 'npm', 'cmake', 'clang', 'make', 'python3', 'git'];
const missing = need.filter((c) => !which(c));
if (missing.length === 0) {
  ok('빌드 도구 준비 완료 (node, npm, cmake, clang, make, python3, git)');
} else {
  bad(`없는 도구: ${missing.join(', ')}`);
  log(`\n  아래를 실행하세요:\n  ${C.c}pkg update && pkg install -y ${missing.join(' ')}${C.x}`);
  if (has('--install') && isTermux) {
    run('pkg', ['update']);
    run('pkg', ['install', '-y', ...missing]);
  }
}

// 2) 저장 공간 (모델 0.5~2GB + 빌드 산출물)
const df = spawnSync('sh', ['-c', 'df -h . 2>/dev/null | tail -1'], { encoding: 'utf8' });
if (df.stdout) log(`\n  디스크: ${df.stdout.trim()}`);
warn('모델은 models/ 폴더에 받습니다. 폰 저장공간이 3GB 이상 남아 있는 게 좋습니다.');

// 3) 소스 빌드
const build = has('--build') || (missing.length === 0 && !has('--check'));
if (!build) {
  log(`\n  다음 단계: ${C.c}npm run termux -- --build${C.x}`);
  log(`  ${C.dim}(cmake/clang 로 node-llama-cpp 를 직접 컴파일합니다. 5~20분, 발열 주의)${C.x}\n`);
  process.exit(0);
}

if (missing.length) {
  bad('빌드 도구가 부족해 컴파일할 수 없습니다. 위 pkg install 을 먼저 실행하세요.\n');
  process.exit(1);
}

log(`\n  ${C.y}소스 빌드를 시작합니다. 앱을 백그라운드로 두지 말고 화면을 켜 두세요.${C.x}`);
log(`  ${C.dim}실패하면: pkg install -y binutils && npm rebuild node-llama-cpp --build-from-source${C.x}`);

if (!run('npm', ['rebuild', 'node-llama-cpp', '--build-from-source'])) {
  bad('빌드 실패. 위 안내를 참고하세요.');
  process.exit(1);
}

// 4) 실제 로드 검증
const probe = spawnSync('node', ['-e', "import('node-llama-cpp').then(()=>console.log('OK')).catch(e=>{console.error(e.message);process.exit(1)})"], { encoding: 'utf8' });
if (probe.status === 0 && probe.stdout.includes('OK')) {
  ok('node-llama-cpp 로드 성공');
} else {
  bad('빌드는 끝났지만 로드에 실패했습니다:');
  log(`  ${String(probe.stderr || probe.stdout).trim().split('\n')[0]}`);
  process.exit(1);
}

log(`\n${C.g}${C.b}  준비 완료!${C.x}`);
log(`  ${C.c}npm start${C.x}  →  폰 브라우저(Chrome)에서 안내된 주소 열기`);
log(`  ${C.dim}모델은 첫 실행 시 자동으로 받습니다 (RAM 에 맞춰 0.5b~3b).${C.x}`);
log(`  ${C.dim}발열/배터리: 충전 중 사용, 필요하면 --threads 2.${C.x}\n`);
