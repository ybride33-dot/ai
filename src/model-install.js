// FORGE — 첫 실행 시 모델을 스스로 설치한다. 사용자는 경로를 몰라도 된다.
import fs from 'node:fs';
import path from 'node:path';
import { profileDevice, isTermux } from './device.js';

const HF = 'https://huggingface.co';
const qwen = (size) => ({
  id: `qwen2.5-coder-${size}-instruct-q4_k_m.gguf`,
  repo: `Qwen/Qwen2.5-Coder-${size.toUpperCase()}-Instruct-GGUF`,
});

function entry(size, bytes, note) {
  const { id, repo } = qwen(size);
  return {
    id: `Qwen2.5-Coder-${size.toUpperCase()}-Instruct-Q4_K_M`,
    uri: `hf:${repo}/${id}`,
    url: `${HF}/${repo}/resolve/main/${id}`,
    bytes,
    note,
  };
}

/** 폰 0.5B(0.5GB) → 14B(9GB) 까지. 작을수록 빠르고, 클수록 코드 품질이 좋다. */
export const MODEL_CATALOG = {
  '0.5b': entry('0.5b', 0.5e9, '초저사양 폰 · 가장 빠름'),
  '1.5b': entry('1.5b', 1.2e9, '폰/저사양 · 실사용 최소선'),
  '3b': entry('3b', 2.0e9, '노트북/폰(8GB+) · 빠름'),
  '7b': entry('7b', 4.7e9, 'PC 12GB+ · 균형(권장)'),
  '14b': entry('14b', 9.0e9, 'PC 30GB+ · 품질 최상'),
};

export const SIZE_KEYS = Object.keys(MODEL_CATALOG);

/** 이 기기 사양에 맞는 크기 자동 선택 (폰이면 더 작게) */
export function pickSize(profile = profileDevice()) {
  return profile.modelSize;
}

export function modelsDir(workspace) {
  const dir = path.join(workspace, 'models');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function human(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)}GB`;
}

/** 이미 받아둔 .gguf 중 지금 기기에 가장 알맞은 것 */
export function findInstalled(dir, profile = profileDevice(), { size = '', strict = false } = {}) {
  if (!fs.existsSync(dir)) return '';
  const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.gguf')).sort();
  if (!files.length) return '';
  const want = `-${(size || profile.modelSize)}-`.toLowerCase();
  const match = files.find((f) => f.toLowerCase().includes(want));
  if (match) return path.join(dir, match);
  return strict ? '' : path.join(dir, files[0]);
}

/**
 * 모델이 없으면 자동으로 내려받는다. 실패하면 '' 반환(호출자가 안내 모드로 전환).
 * node-llama-cpp 의 다운로더는 이어받기(resume)·진행률을 지원한다.
 */
export async function ensureModel({ workspace, size, log = () => {}, force = false, profile = profileDevice() }) {
  const dir = modelsDir(workspace);
  if (!force) {
    const existing = findInstalled(dir, profile, { size: size || '', strict: Boolean(size) });
    if (existing) return existing;
  }

  const key = size || pickSize(profile);
  const pick = MODEL_CATALOG[key];
  if (!pick) throw new Error(`알 수 없는 모델 크기: ${key} (가능: ${SIZE_KEYS.join(', ')})`);

  log(`로컬 모델 자동 설치: ${pick.id} (약 ${human(pick.bytes)}, 최초 1회)`);
  log(`저장 위치: ${dir}`);

  let mod;
  try {
    mod = await import('node-llama-cpp');
  } catch {
    log(isTermux()
      ? 'node-llama-cpp 가 없어 자동 설치를 건너뜁니다. Termux 라면 `npm run termux` 로 먼저 빌드하세요.'
      : 'node-llama-cpp 가 없어 자동 설치를 건너뜁니다. `npm install` 을 먼저 실행하세요.');
    return '';
  }

  let lastPct = -10;
  const onProgress = (evt) => {
    try {
      const done = Number(evt?.downloadedSize ?? evt?.downloaded ?? 0);
      const total = Number(evt?.totalSize ?? evt?.total ?? pick.bytes);
      if (!total) return;
      const pct = Math.floor((done / total) * 100);
      if (pct >= lastPct + 10) {
        lastPct = pct;
        log(`내려받는 중… ${pct}% (${human(done)} / ${human(total)})`);
      }
    } catch { /* 진행률 표시는 실패해도 무시 */ }
  };

  try {
    const file = await mod.resolveModelFile(pick.uri, { directory: dir, cli: true, onProgress });
    log(`모델 준비 완료: ${file}`);
    return file;
  } catch (err) {
    log(`자동 다운로드 실패: ${err.message}`);
    log('수동 설치: 브라우저에서 아래 주소를 받아 models/ 폴더에 넣어 주세요 (이어받기 가능)');
    log(`  ${pick.url}`);
    return '';
  }
}
