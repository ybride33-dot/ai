#!/usr/bin/env node
// FORGE — 로컬 개인 코딩 에이전트 실행기
import process from 'node:process';
import { spawn } from 'node:child_process';
import { loadConfig, ensureToken, findLocalModel, recommendModel } from '../src/config.js';
import { createEngine, createPendingEngine } from '../src/model.js';
import { createServer } from '../src/server.js';
import { ensureModel } from '../src/model-install.js';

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

  npm start 은 처음 한 번 모델을 자동으로 내려받습니다 (약 2~9GB, PC 사양에 맞춰 자동 선택)
  --size 3b|7b|14b    모델 크기 강제 지정
  --no-install        자동 다운로드 없이 실행(모델이 이미 있을 때)
  접속 주소는 실행 시 토큰과 함께 출력됩니다 (.forge/token)
`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }

  const workspace = args.workspace ? args.workspace : process.cwd();
  const cfg = loadConfig(workspace, {
    ...(args.port ? { port: args.port } : {}),
    ...(args.shellEnabled === false ? { shellEnabled: false } : {}),
  });
  const token = args.token || ensureToken(cfg.workspace);
  const log = (msg) => console.log(`  ${msg}`);

  const modelPath = args.modelPath || findLocalModel(cfg.workspace, cfg);
  let engine;
  if (args.mock || process.env.FORGE_MOCK === '1') {
    engine = await createEngine({ cfg, modelPath: '', log, mock: true });
  } else if (!modelPath) {
    if (args.noInstall || process.env.FORGE_NO_INSTALL === '1') {
      const rec = recommendModel();
      console.log('\n  ⚠ 모델 파일이 없습니다(--no-install). 안내 모드로 실행합니다.');
      console.log(`    추천: ${rec.id} · ${rec.note}\n`);
      engine = createPendingEngine(`로컬 모델이 아직 없습니다. --no-install 로 실행 중이니, 터미널에서 \`npm run model\` 을 실행한 뒤 다시 시작하세요. 추천: ${rec.id}`);
    } else {
      const file = await ensureModel({ workspace: cfg.workspace, size: args.size, log });
      if (file) {
        engine = await createEngine({ cfg, modelPath: file, log });
      } else {
        engine = createPendingEngine('모델 자동 설치에 실패했습니다. 네트워크를 확인하고 `npm run model` 을 실행해 보세요. (오프라인이라면 GGUF 파일을 models/ 폴더에 직접 넣으면 됩니다)');
      }
    }
  } else {
    engine = await createEngine({ cfg, modelPath, log });
  }

  const { server } = createServer({ cfg, token, engine, log });
  server.listen(cfg.port, cfg.host, () => {
    const url = `http://${cfg.host}:${cfg.port}/?token=${encodeURIComponent(token)}`;
    console.log('\n  FORGE — 로컬 코딩 에이전트');
    console.log(`  워크스페이스 : ${cfg.workspace}`);
    console.log(`  엔진         : ${engine.kind}${engine.modelInfo?.path ? ` (${engine.modelInfo.path})` : ''}`);
    console.log(`  접속 주소    : ${url}\n`);
    console.log('  이 주소는 이 컴퓨터에서만 열립니다. 종료: Ctrl+C\n');
    if (!args.noOpen && process.platform !== 'linux') {
      try {
        const cmd = process.platform === 'darwin' ? 'open' : 'cmd';
        spawn(cmd, process.platform === 'darwin' ? [url] : ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
      } catch { /* 브라우저 자동 열기 실패는 무시 */ }
    }
  });

  const shutdown = async () => {
    console.log('\n  종료 중…');
    server.close();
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
