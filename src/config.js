// FORGE — 설정/경로/토큰 관리 (모두 로컬)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const APP_DIR = '.forge';

export function defaultConfig(overrides = {}) {
  return {
    host: '127.0.0.1',              // 절대 0.0.0.0 으로 열지 않는다
    port: 7801,
    workspace: process.cwd(),       // 에이전트가 만질 수 있는 유일한 루트
    modelPath: '',                  // 비어 있으면 models/ 안의 *.gguf 자동 탐색
    contextSize: 8192,
    temperature: 0.2,
    maxSteps: 24,
    maxTokensPerStep: 1024,
    shellEnabled: true,
    shellTimeoutMs: 120000,
    modelId: 'Qwen2.5-Coder-7B-Instruct-Q4_K_M',
    ...overrides,
  };
}

export function appDir(workspace) {
  const dir = path.join(workspace, APP_DIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadConfig(workspace, overrides = {}) {
  const cfgPath = path.join(workspace, APP_DIR, 'config.json');
  let fileCfg = {};
  try {
    if (fs.existsSync(cfgPath)) fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch { /* 깨진 설정은 무시하고 기본값 */ }
  return defaultConfig({ ...fileCfg, workspace, ...overrides });
}

export function saveConfig(cfg) {
  const dir = appDir(cfg.workspace);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(cfg, null, 2));
}

/** 접속 토큰: FORGE_TOKEN > .forge/token > 새로 생성 */
export function ensureToken(workspace) {
  if (process.env.FORGE_TOKEN) return process.env.FORGE_TOKEN.trim();
  const file = path.join(appDir(workspace), 'token');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return existing;
  } catch { /* 없으면 만든다 */ }
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(file, token + '\n', { mode: 0o600 });
  return token;
}

export function findLocalModel(workspace, cfg) {
  if (cfg.modelPath && fs.existsSync(cfg.modelPath)) return cfg.modelPath;
  const dirs = [path.join(workspace, 'models'), path.join(appDir(workspace), 'models')];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const gguf = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.gguf')).sort();
    if (gguf.length) return path.join(dir, gguf[0]);
  }
  return '';
}

export function recommendModel() {
  const gb = os.totalmem() / 1024 ** 3;
  if (gb >= 32) return { id: 'Qwen2.5-Coder-14B-Instruct-Q4_K_M', note: 'RAM 32GB+ · 코딩 성능 최상' };
  if (gb >= 16) return { id: 'Qwen2.5-Coder-7B-Instruct-Q4_K_M', note: 'RAM 16GB · 균형' };
  return { id: 'Qwen2.5-Coder-3B-Instruct-Q4_K_M', note: 'RAM 8GB 이하 · 가벼운 모델' };
}
