// FORGE — 첫 실행 시 모델을 스스로 설치한다. 사용자는 경로를 몰라도 된다.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const MODEL_CATALOG = {
  '3b': {
    id: 'Qwen2.5-Coder-3B-Instruct-Q4_K_M',
    uri: 'hf:Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/qwen2.5-coder-3b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf',
    bytes: 2.0e9,
  },
  '7b': {
    id: 'Qwen2.5-Coder-7B-Instruct-Q4_K_M',
    uri: 'hf:Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    bytes: 4.7e9,
  },
  '14b': {
    id: 'Qwen2.5-Coder-14B-Instruct-Q4_K_M',
    uri: 'hf:Qwen/Qwen2.5-Coder-14B-Instruct-GGUF/qwen2.5-coder-14b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-Coder-14B-Instruct-GGUF/resolve/main/qwen2.5-coder-14b-instruct-q4_k_m.gguf',
    bytes: 9.0e9,
  },
};

/** 이 PC 사양에 맞는 크기 자동 선택 */
export function pickSize() {
  const gb = os.totalmem() / 1024 ** 3;
  if (gb >= 30) return '14b';
  if (gb >= 12) return '7b';
  return '3b';
}

export function modelsDir(workspace) {
  const dir = path.join(workspace, 'models');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 모델이 없으면 자동으로 내려받는다. 실패하면 '' 반환(호출자가 안내 모드로 전환).
 * 네트워크가 막힌 환경이면 수동 설치 주소를 알려준다.
 */
export async function ensureModel({ workspace, size, log = () => {}, force = false }) {
  const dir = modelsDir(workspace);
  const existing = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.gguf'));
  if (existing.length && !force) return path.join(dir, existing[0]);

  const key = size || pickSize();
  const pick = MODEL_CATALOG[key];
  if (!pick) throw new Error(`알 수 없는 모델 크기: ${key}`);

  const gb = (pick.bytes / 1024 ** 3).toFixed(1);
  log(`로컬 모델 자동 설치: ${pick.id} (약 ${gb}GB, 최초 1회)`);
  log(`저장 위치: ${dir}`);

  let mod;
  try {
    mod = await import('node-llama-cpp');
  } catch {
    log('node-llama-cpp 가 없어 자동 설치를 건너뜁니다. `npm install` 을 먼저 실행하세요.');
    return '';
  }

  try {
    const file = await mod.resolveModelFile(pick.uri, { directory: dir, cli: true });
    log(`모델 준비 완료: ${file}`);
    return file;
  } catch (err) {
    log(`자동 다운로드 실패: ${err.message}`);
    log('수동 설치: 브라우저에서 아래 주소를 받아 models/ 폴더에 넣어 주세요');
    log(`  ${pick.url}`);
    return '';
  }
}
