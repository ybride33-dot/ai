#!/usr/bin/env node
// FORGE — 로컬 개인 코딩 에이전트 실행기
import process from 'node:process';
import { spawn, spawnSync } from 'node:child_process';
import { loadConfig, ensureToken, findLocalModel, recommendModel } from '../src/config.js';
import { createEngine, createPendingEngine } from '../src/model.js';
import { createServer } from '../src/server.js';
import { ensureModel } from '../src/model-install.js';
import { profileDevice, describeDevice } from '../src/device.js';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--workspace' || a === '-w') out.workspace = argv[++i];
    else if (a === '--model') out.modelPath = argv[++i];
    else if (a === '--token') out.token = argv[++i];
    else if (a === '--mock') out.mock = true;
    else if (a === '--size') out.size = argv[++i];
    else if (a === '--ctx') out.contextSize = Number(argv[++i]);
    else if (a === '--threads') out.threads = Number(argv[++i]);
    else if (a === '--no-install') out.noInstall = true;
    else if (a === '--no-open') out.noOpen = true;
    else if (a === '--no-shell') out.shellEnabled = false;
    else if (a === '--help' || a === '-h') out.help = true;
    else out._.push(a);
  }
  return out;
}

const HELP = `FORGE — 로컬 코딩 에이전트

  npm start                          현재 폴더를 워크스페이스로 실행
  node bin/forge.js --workspace ~/dev/my-app
  node bin/forge.js --port 7801 --no-shell
  node bin/forge.js --mock           모델 없이 UI/도구 동작 확인

  처음 한 번 모델을 자동으로 내려받습니다 (0.5~9GB, 기기 사양에 맞춰 자동 선택)
  --size 0.5b|1.5b|3b|7b|14b   모델 크기 강제 지정
  --ctx 2048                   문맥 길이 강제 지정 (기본: 기기 자동)
  --threads 4                  CPU 스레드 수 강제 지정
  --no-install                 자동 다운로드 없이 실행(모델이 이미 있을 때)
  --no-open                    브라우저 자동 열기 끄기

  폰(Termux)은 먼저:  npm run termux
  접속 주소는 실행 시 토큰과 함께 출력됩니다 (.forge/token)`;

/** Termux 에서 화면 꺼짐/백그라운드 종료를 막는다 */
function termuxWakeLock(on) {
  try {
    const bin = on ? 'termux-wake-lock' : 'termux-wake-unlock';
    const probe = spawnSync('sh', ['-c', `command -v ${bin}`], { stdio: 'ignore' });
    if (probe.status === 0) spawn(bin, [], { stdio: 'ignore', detached: true }).unref();
  } catch { /* 없으면 무시 */ }
}

function openBrowser(url) {
  try {
    if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* 브라우저 자동 열기 실패는 무시 */ }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }

  const workspace = args.workspace ? args.workspace : process.cwd();
  const profile = profileDevice();
  const cfg = loadConfig(workspace, {
    ...(args.port ? { port: args.port } : {}),
    ...(args.shellEnabled === false ? { shellEnabled: false } : {}),
    ...(args.contextSize ? { contextSize: args.contextSize } : {}),
    ...(args.threads ? { threads: args.threads } : {}),
  }, profile);
  const token = args.token || ensureToken(cfg.workspace);
  const log = (msg) => console.log(`  ${msg}`);

  const modelPath = args.modelPath || findLocalModel(cfg.workspace, cfg, args.size);
  let engine;
  if (args.mock || process.env.FORGE_MOCK === '1') {
    engine = await createEngine({ cfg, modelPath: '', log, mock: true });
  } else if (!modelPath) {
    if (args.noInstall || process.env.FORGE_NO_INSTALL === '1') {
      const rec = recommendModel(profile);
      console.log('\n  ⚠ 모델 파일이 없습니다(--no-install). 안내 모드로 실행합니다.');
      console.log(`    추천: ${rec.id} · ${rec.note}\n`);
      engine = createPendingEngine(`로컬 모델이 아직 없습니다. --no-install 로 실행 중이니, 터미널에서 \`npm run model\` 을 실행한 뒤 다시 시작하세요. 추천: ${rec.id}`);
    } else {
      const file = await ensureModel({ workspace: cfg.workspace, size: args.size, log, profile });
      if (file) {
        engine = await createEngine({ cfg, modelPath: file, log });
      } else {
        engine = createPendingEngine('모델 자동 설치에 실패했습니다. 네트워크를 확인하고 `npm run model` 을 실행해 보세요. (오프라인이라면 GGUF 파일을 models/ 폴더에 직접 넣으면 됩니다)');
      }
    }
  } else {
    engine = await createEngine({ cfg, modelPath, log });
  }

  if (cfg.device?.termux) termuxWakeLock(true);

  const { server } = createServer({ cfg, token, engine, log });
  server.listen(cfg.port, cfg.host, () => {
    const url = `http://${cfg.host}:${cfg.port}/?token=${encodeURIComponent(token)}`;
    console.log('\n  FORGE — 로컬 코딩 에이전트');
    console.log(`  기기         : ${describeDevice(cfg.device || profile)}`);
    console.log(`  워크스페이스 : ${cfg.workspace}`);
    console.log(`  엔진         : ${engine.kind}${engine.modelInfo?.path ? ` (${engine.modelInfo.path})` : ''}`);
    console.log(`  접속 주소    : ${url}\n`);
    if (cfg.device?.termux) {
      console.log('  폰에서는 위 주소를 브라우저(Chrome)에 붙여넣으면 됩니다.');
      console.log('  화면을 꺼도 계속 돌게 하려면 termux-wake-lock 이 자동으로 걸려 있습니다.');
      console.log('  배터리·발열이 걱정되면 충전 중에 쓰거나 --threads 2 로 낮춰 보세요.');
    }
    console.log('  이 주소는 이 컴퓨터에서만 열립니다. 종료: Ctrl+C\n');
    if (!args.noOpen && !cfg.device?.termux && process.platform !== 'linux') openBrowser(url);
  });

  const shutdown = async () => {
    console.log('\n  종료 중…');
    server.close();
    if (cfg.device?.termux) termuxWakeLock(false);
    await engine.dispose?.();
    setTimeout(() => process.exit(0), 200);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('\n  실행 실패:', err.message, '\n');
  process.exit(1);
});
