// FORGE — 에이전트가 쓸 수 있는 도구들. 모든 경로는 워크스페이스 안으로 강제된다.
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { appendMemory } from './memory.js';

const IGNORE_DIRS = new Set(['.git', 'node_modules', '.forge', 'models', 'dist', 'build', '.next', '__pycache__', '.venv']);
const MAX_READ_CHARS = 24000;
const MAX_OUTPUT_CHARS = 12000;

export class Workspace {
  constructor(root) {
    this.root = path.resolve(root);
  }

  /** 워크스페이스 밖으로 나가는 경로는 전부 거부 (심볼릭 링크 포함) */
  resolve(input = '.') {
    const target = path.resolve(this.root, String(input || '.'));
    const rel = path.relative(this.root, target);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`워크스페이스 밖 접근 차단: ${input}`);
    }
    return target;
  }

  rel(abs) {
    return path.relative(this.root, abs).split(path.sep).join('/') || '.';
  }
}

function truncate(text, max = MAX_OUTPUT_CHARS) {
  if (text.length <= max) return text;
  const head = text.slice(0, Math.floor(max * 0.7));
  const tail = text.slice(-Math.floor(max * 0.25));
  return `${head}\n… [${text.length - head.length - tail.length}자 생략] …\n${tail}`;
}

function walk(dir, base, depth, out, maxFiles) {
  if (out.length >= maxFiles || depth < 0) return;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
  for (const e of entries) {
    if (out.length >= maxFiles) return;
    if (IGNORE_DIRS.has(e.name) || e.name.startsWith('.DS_Store')) continue;
    const abs = path.join(dir, e.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (e.isDirectory()) {
      out.push(rel + '/');
      walk(abs, base, depth - 1, out, maxFiles);
    } else {
      out.push(rel);
    }
  }
}

/** 모델이 부를 수 있는 도구 목록 (프롬프트에 그대로 노출) */
export const TOOL_SPECS = [
  { name: 'list_dir', args: '{"path":".","depth":2}', desc: '디렉터리 트리 보기' },
  { name: 'read_file', args: '{"path":"src/app.js","start":1,"end":120}', desc: '파일 읽기(줄 범위 선택)' },
  { name: 'write_file', args: '{"path":"src/app.js","content":"..."}', desc: '파일 새로 쓰기/덮어쓰기' },
  { name: 'patch_file', args: '{"path":"src/app.js","find":"old","replace":"new"}', desc: '부분 문자열 교체(정확히 일치해야 함)' },
  { name: 'delete_file', args: '{"path":"tmp.txt"}', desc: '파일 삭제' },
  { name: 'move_file', args: '{"from":"a.js","to":"b.js"}', desc: '이름 변경/이동' },
  { name: 'search', args: '{"query":"TODO","path":".","glob":"*.js"}', desc: '텍스트 검색(정규식)' },
  { name: 'run', args: '{"cmd":"npm test","timeoutMs":120000}', desc: '셸 명령 실행' },
  { name: 'git', args: '{"args":"status --short"}', desc: 'git (status/diff/log/add/commit/checkout 등)' },
  { name: 'remember', args: '{"note":"이 프로젝트는 pnpm 대신 npm 을 쓴다"}', desc: '오래 기억할 규칙·취향 저장(.forge/memory.md)' },
];

export function createToolbox(workspace, cfg, log = () => {}) {
  const ws = workspace;
  // 기기 문맥이 작으면 도구 출력도 짧게 (작은 ctx 에서 prefill 폭발 방지)
  const OUT_LIMIT = Math.max(800, Number(cfg?.maxOutputChars) || MAX_OUTPUT_CHARS);
  const gitAllowed = new Set(['status', 'diff', 'log', 'show', 'add', 'commit', 'checkout', 'branch', 'stash', 'rev-parse', 'restore']);

  const tools = {
    list_dir({ path: p = '.', depth = 2 }) {
      const abs = ws.resolve(p);
      const out = [];
      walk(abs, abs, Math.max(0, Math.min(6, Number(depth) || 2)), out, 600);
      return out.length ? out.join('\n') : '(빈 디렉터리)';
    },

    read_file({ path: p, start, end }) {
      const abs = ws.resolve(p);
      const stat = fs.statSync(abs);
      if (stat.isDirectory()) throw new Error('디렉터리입니다. list_dir을 쓰세요.');
      if (stat.size > 2 * 1024 * 1024) throw new Error('파일이 너무 큽니다(2MB 초과). 줄 범위로 읽으세요.');
      const text = fs.readFileSync(abs, 'utf8');
      const lines = text.split('\n');
      const s = Math.max(1, Number(start) || 1);
      const e = Math.min(lines.length, Number(end) || lines.length);
      const slice = lines.slice(s - 1, e);
      const numbered = slice.map((l, i) => `${String(s + i).padStart(5)} | ${l}`).join('\n');
      log('read', { path: p, lines: `${s}-${e}` });
      return truncate(`# ${p} (${lines.length}줄)\n${numbered}`, OUT_LIMIT);
    },

    write_file({ path: p, content = '' }) {
      const abs = ws.resolve(p);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
      fs.writeFileSync(abs, content, 'utf8');
      const lines = content.split('\n').length;
      log('write', { path: p, lines, created: before === null });
      return `${before === null ? '생성' : '덮어쓰기'} 완료: ${p} (${lines}줄, ${Buffer.byteLength(content)}B)`;
    },

    patch_file({ path: p, find, replace = '', all = false }) {
      const abs = ws.resolve(p);
      const text = fs.readFileSync(abs, 'utf8');
      if (!find) throw new Error('find 문자열이 필요합니다.');
      const count = text.split(find).length - 1;
      if (count === 0) throw new Error('find 문자열을 찾지 못했습니다. read_file로 정확한 내용을 확인하세요.');
      if (count > 1 && !all) throw new Error(`find 문자열이 ${count}번 나타납니다. 더 길게 잡거나 all:true를 쓰세요.`);
      const next = all ? text.split(find).join(replace) : text.replace(find, replace);
      fs.writeFileSync(abs, next, 'utf8');
      log('patch', { path: p, count: all ? count : 1 });
      return `패치 완료: ${p} (${all ? count : 1}곳)`;
    },

    delete_file({ path: p }) {
      const abs = ws.resolve(p);
      fs.rmSync(abs, { force: true });
      log('delete', { path: p });
      return `삭제 완료: ${p}`;
    },

    move_file({ from, to }) {
      const a = ws.resolve(from);
      const b = ws.resolve(to);
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.renameSync(a, b);
      log('move', { from, to });
      return `이동 완료: ${from} → ${to}`;
    },

    search({ query, path: p = '.', glob = '' }) {
      if (!query) throw new Error('query가 필요합니다.');
      const re = new RegExp(query, 'i');
      const globRe = glob ? new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$') : null;
      const base = ws.resolve(p);
      const hits = [];
      const visit = (dir, depth) => {
        if (hits.length > 200 || depth < 0) return;
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          if (IGNORE_DIRS.has(e.name)) continue;
          const abs = path.join(dir, e.name);
          if (e.isDirectory()) { visit(abs, depth - 1); continue; }
          if (globRe && !globRe.test(e.name)) continue;
          let text = '';
          try {
            if (fs.statSync(abs).size > 1024 * 1024) continue;
            text = fs.readFileSync(abs, 'utf8');
          } catch { continue; }
          text.split('\n').forEach((line, i) => {
            if (hits.length < 200 && re.test(line)) hits.push(`${ws.rel(abs)}:${i + 1}: ${line.trim().slice(0, 200)}`);
          });
        }
      };
      visit(base, 8);
      log('search', { query, hits: hits.length });
      return hits.length ? truncate(hits.join('\n'), OUT_LIMIT) : '일치하는 줄이 없습니다.';
    },

    run({ cmd, cwd = '.', timeoutMs }) {
      if (!cfg.shellEnabled) throw new Error('셸 실행이 설정에서 꺼져 있습니다.');
      if (!cmd) throw new Error('cmd가 필요합니다.');
      const cwdAbs = ws.resolve(cwd);
      const timeout = Math.min(Number(timeoutMs) || cfg.shellTimeoutMs, 600000);
      const started = Date.now();
      return new Promise((resolve) => {
        exec(cmd, { cwd: cwdAbs, timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true, shell: true }, (err, stdout, stderr) => {
          const ms = Date.now() - started;
          const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
          log('run', { cmd, code, ms });
          const body = [stdout && `STDOUT:\n${stdout}`, stderr && `STDERR:\n${stderr}`].filter(Boolean).join('\n\n');
          resolve(truncate(`$ ${cmd}\n(exit ${code}, ${ms}ms)\n${body || '(출력 없음)'}`, OUT_LIMIT));
        });
      });
    },

    remember({ note }) {
      if (!appendMemory(ws.root, note)) throw new Error('note 가 비어 있습니다.');
      log('remember', { note: String(note).slice(0, 80) });
      return `기억했습니다: ${String(note).slice(0, 200)}`;
    },

    git({ args = 'status --short' }) {
      const sub = String(args).trim().split(/\s+/)[0];
      if (!gitAllowed.has(sub)) throw new Error(`git ${sub} 는 허용되지 않습니다. 허용: ${[...gitAllowed].join(', ')}`);
      return tools.run({ cmd: `git ${args}`, timeoutMs: 60000 });
    },
  };

  return {
    names: Object.keys(tools),
    async call(name, args) {
      if (!tools[name]) return { ok: false, output: `알 수 없는 도구: ${name}` };
      try {
        const out = await tools[name](args || {});
        return { ok: true, output: String(out) };
      } catch (err) {
        return { ok: false, output: `ERROR: ${err.message}` };
      }
    },
  };
}
