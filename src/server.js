// FORGE — 로컬 전용 HTTP 서버. 127.0.0.1 에만 바인딩하고 토큰 없이는 아무것도 응답하지 않는다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Workspace, createToolbox } from './tools.js';
import { createChatSession, runTurn } from './agent.js';
import { readMemory } from './memory.js';
import { profileDevice, describeDevice } from './device.js';

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function safeEqual(a = '', b = '') {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function json(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('요청이 너무 큽니다')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON 파싱 실패')); }
    });
    req.on('error', reject);
  });
}

export function createServer({ cfg, token, engine, log = () => {} }) {
  const workspace = new Workspace(cfg.workspace);
  const device = cfg.device || profileDevice();
  const toolbox = createToolbox(workspace, cfg, (kind, info) => log(`[tool] ${kind} ${JSON.stringify(info)}`));
  const chats = new Map();
  const busy = new Map();

  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

  function hostOk(req) {
    const host = String(req.headers.host || '').split(':')[0];
    return allowedHosts.has(host);
  }

  function tokenFrom(req, url) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    if (url?.searchParams.get('token')) return url.searchParams.get('token');
    const cookie = req.headers.cookie || '';
    const m = cookie.match(/(?:^|;\s*)forge_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function authorized(req, url) {
    return safeEqual(tokenFrom(req, url), token);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);

    // DNS rebinding 방어: 로컬 호스트명으로 들어온 요청만 처리
    if (!hostOk(req)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('FORGE 는 127.0.0.1 에서만 접속할 수 있습니다.');
      return;
    }

    // 화면(정적 파일)은 토큰이 없으면 안내 페이지만 보여준다
    if (url.pathname === '/' || url.pathname === '/index.html') {
      if (!authorized(req, url)) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(loginPage());
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'set-cookie': `forge_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict`,
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:",
      });
      res.end(fs.readFileSync(path.join(WEB_DIR, 'index.html')));
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      if (!authorized(req, url)) return json(res, 401, { error: '토큰이 필요합니다' });

      if (req.method === 'GET' && url.pathname === '/api/state') {
        return json(res, 200, {
          workspace: cfg.workspace,
          model: engine.modelInfo,
          engineKind: engine.kind,
          shellEnabled: cfg.shellEnabled,
          temperature: cfg.temperature,
          maxSteps: cfg.maxSteps,
          contextSize: cfg.contextSize,
          threads: cfg.threads,
          kvCacheType: cfg.kvCacheType,
          device: {
            label: device.label,
            summary: describeDevice(device),
            termux: device.termux,
            tier: device.tier,
            ramGB: device.ramGB,
            cores: device.cores,
            modelSize: device.modelSize,
            contextSize: device.contextSize,
            threads: device.threads,
            maxResultChars: device.maxResultChars,
          },
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/device') {
        return json(res, 200, device);
      }

      if (req.method === 'GET' && url.pathname === '/api/memory') {
        return json(res, 200, { memory: readMemory(cfg.workspace, 8000) });
      }

      if (req.method === 'GET' && url.pathname === '/api/tree') {
        const target = url.searchParams.get('path') || '.';
        const out = await toolbox.call('list_dir', { path: target, depth: 2 });
        return json(res, 200, { ok: out.ok, output: out.output });
      }

      if (req.method === 'POST' && url.pathname === '/api/reset') {
        const body = await readBody(req);
        const chatId = String(body.chatId || 'main');
        chats.get(chatId)?.reset();
        return json(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/abort') {
        const body = await readBody(req);
        const chatId = String(body.chatId || 'main');
        busy.get(chatId)?.abort();
        return json(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const body = await readBody(req);
        const chatId = String(body.chatId || 'main');
        const text = String(body.text || '').slice(0, 20000);
        if (!text.trim()) return json(res, 400, { error: '빈 입력' });
        if (busy.has(chatId)) return json(res, 409, { error: '이전 작업이 아직 실행 중입니다' });

        let chat = chats.get(chatId);
        if (!chat) {
          chat = createChatSession({ engine, chatId, workspace: workspace.root, device });
          chats.set(chatId, chat);
        }
        const controller = new AbortController();
        busy.set(chatId, controller);

        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
        const emit = (evt) => {
          if (res.writableEnded) return;
          res.write(`data: ${JSON.stringify(evt)}\n\n`);
        };
        emit({ type: 'start', at: Date.now(), engine: engine.kind, device: device.summary });

        // 폰에서 prefill 이 길어도 연결이 끊긴 것처럼 보이지 않게 주기적으로 핑
        const heartbeat = setInterval(() => {
          if (!res.writableEnded) res.write(': ping\n\n');
        }, 15000);

        try {
          await runTurn({ chat, toolbox, cfg, input: text, emit, signal: controller.signal });
        } catch (err) {
          emit({ type: 'error', message: String(err?.message || err) });
        } finally {
          clearInterval(heartbeat);
          busy.delete(chatId);
          emit({ type: 'done' });
          res.end();
        }
        return;
      }

      return json(res, 404, { error: '없는 API' });
    }

    // 정적 자원
    const file = path.join(WEB_DIR, path.normalize(url.pathname).replace(/^([/\\])+/, ''));
    if (file.startsWith(WEB_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404');
  });

  server.on('close', () => { for (const c of chats.values()) c.dispose?.(); });

  return { server, chats };
}

function loginPage() {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>FORGE · 잠김</title>
<style>
body{margin:0;height:100vh;display:grid;place-items:center;background:#070d12;color:#cfe9f3;font-family:ui-monospace,Menlo,monospace}
.card{max-width:520px;padding:28px 30px;border:1px solid #1c3644;background:#0a141b}
h1{margin:0 0 6px;font-size:22px;letter-spacing:.14em;color:#6ff0ff}
p{font-size:13px;line-height:1.8;color:#8fa9b8}
input{width:100%;margin-top:14px;padding:12px;background:#050b10;border:1px solid #1c3644;color:#eafcff;font-family:inherit;font-size:13px}
button{margin-top:12px;padding:11px 18px;background:#0e3a4a;border:1px solid #2a6d82;color:#bff3ff;font-family:inherit;letter-spacing:.1em;cursor:pointer}
code{color:#9ef;background:#0a1a22;padding:1px 5px}
</style></head><body><div class="card">
<h1>FORGE</h1>
<p>로컬 전용 개인 코딩 에이전트입니다. 접속 토큰이 필요합니다.<br>
토큰은 <code>.forge/token</code> 파일에 있습니다 (터미널에 출력된 주소에 이미 포함되어 있습니다).</p>
<input id="t" placeholder="토큰 붙여넣기" autocomplete="off">
<button onclick="location.href='/?token='+encodeURIComponent(document.getElementById('t').value)">잠금 해제</button>
</div></body></html>`;
}
