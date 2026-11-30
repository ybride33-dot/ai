// FORGE — 설정/경로/토큰 관리 (모두 로컬)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { profileDevice, tuneWithDevice } from './device.js';

export const APP_DIR = '.forge';

export function defaultConfig(overrides = {}) {
  return {
    host: '127.0.0.1',              // 절대 0.0.0.0 으로 열지 않는다
    port: 7801,
    workspace: process.cwd(),       // 에이전트가 만질 수 있는 유일한 루트
    modelPath: '',                  // 비어 있으면 models/ 안의 *.gguf 자동 탐색
    contextSize: 8192,              // 기기 프로파일이 덮어쓴다 (폰은 1024~4096)
    temperature: 0.2,
    maxSteps: 24,                   // 폰은 8~16
    maxTokensPerStep: 1024,         // 폰은 256~512
    threads: 0,                     // 0/'auto' → 기기 코어 수에서 자동
    batchSize: 512,
    kvCacheType: 'f16',             // 저사양/폰은 q8_0 (KV 메모리 절반)
    gpuLayers: 'auto',              // 폰은 0 (CPU 전용)
    maxOutputChars: 12000,          // 도구 1회 출력 상한
    maxResultChars: 6000,           // 모델에게 되돌려주는 결과 예산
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

/**
 * 우선순위: 기기 자동 튜닝 < .forge/config.json < CLI 인자.
 * 즉 폰에서도 사용자가 직접 값을 적으면 그 값이 이긴다.
 */
export function loadConfig(workspace, overrides = {}, profile = profileDevice()) {
  const tuned = tuneWithDevice(defaultConfig(), profile);
  const cfgPath = path.join(workspace, APP_DIR, 'config.json');
  let fileCfg = {};
  try {
    if (fs.existsSync(cfgPath)) fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch { /* 깨진 설정은 무시하고 기본값 */ }
  const merged = { ...tuned, ...fileCfg, workspace, ...overrides };
  // 'auto'/0 같은 센티넬은 여전히 기기 값으로 해석
  if (merged.threads === 0 || merged.threads === 'auto') merged.threads = profile.threads;
  if (!merged.device) merged.device = profile;
  return merged;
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

export function findLocalModel(workspace, cfg, preferSize = '') {
  if (cfg.modelPath && fs.existsSync(cfg.modelPath)) return cfg.modelPath;
  const dirs = [path.join(workspace, 'models'), path.join(appDir(workspace), 'models')];
  // 기기에 맞는 크기(또는 --size)가 여러 모델 중 있으면 그걸 쓴다
  const want = String(preferSize || cfg.device?.modelSize || '').toLowerCase();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const gguf = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.gguf')).sort();
    if (!gguf.length) continue;
    if (want) {
      const match = gguf.find((f) => f.toLowerCase().includes(`-${want}-`));
      if (match) return path.join(dir, match);
    }
    return path.join(dir, gguf[0]);
  }
  return '';
}

export function recommendModel(profile = profileDevice()) {
  const notes = {
    '0.5b': '초저사양 폰 · 0.4GB · 빠름(품질 낮음)',
    '1.5b': '폰/저사양 · 1.1GB · 실사용 최소선',
    '3b': '노트북/폰(8GB+) · 2.0GB · 가볍고 빠름',
    '7b': 'RAM 12GB+ · 4.7GB · 균형',
    '14b': 'RAM 30GB+ · 9.0GB · 품질 최상',
  };
  return { id: `Qwen2.5-Coder-${profile.modelSize.toUpperCase()}-Instruct-Q4_K_M`, note: notes[profile.modelSize] || '' };
}
