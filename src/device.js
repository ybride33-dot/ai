// FORGE — 기기 성능 프로파일.
// 같은 코드가 32GB 데스크톱에서도, 3GB 안드로이드 폰(Termux)에서도 "쓸 만한 속도"로 돌도록
// 모델 크기·문맥 길이·스레드·KV 캐시 형식·도구 출력 예산을 기기에서 계산한다.
import fs from 'node:fs';
import os from 'node:os';

export const GB = 1024 ** 3;

/** Termux/안드로이드 감지 (테스트에서 env/플랫폼을 주입할 수 있다) */
export function isTermux(env = process.env, platform = process.platform) {
  if (platform === 'android') return true;
  if (env.TERMUX_VERSION) return true;
  if (env.PREFIX && String(env.PREFIX).includes('com.termux')) return true;
  if (env.HOME && String(env.HOME).startsWith('/data/data/com.termux')) return true;
  try {
    if (fs.existsSync('/system/build.prop') && fs.existsSync('/data/data/com.termux')) return true;
  } catch { /* ignore */ }
  return false;
}

/**
 * 순수 함수: 기기 사실값 → 추론 튜닝값.
 * @param {{ramGB:number, cores:number, termux?:boolean, platform?:string}} facts
 */
export function profileFrom({ ramGB = 8, cores = 4, termux = false, platform = process.platform } = {}) {
  const c = Math.max(1, Math.floor(Number(cores) || 1));
  const ram = Math.max(0.5, Number(ramGB) || 0.5);
  const phone = Boolean(termux);

  let tier;
  if (phone) {
    if (ram <= 3) tier = 'micro';
    else if (ram < 4.5) tier = 'small';
    else if (ram < 8) tier = 'mid';
    else tier = 'large';
  } else if (ram < 8) tier = 'small';
  else if (ram < 12) tier = 'mid';
  else if (ram < 30) tier = 'large';
  else tier = 'xl';

  const presets = {
    micro: { size: '0.5b', contextSize: 1024, threads: 4, batchSize: 128, maxTokensPerStep: 256, maxSteps: 8, kv: 'q8_0' },
    small: { size: '1.5b', contextSize: 2048, threads: 4, batchSize: 256, maxTokensPerStep: 384, maxSteps: 10, kv: 'q8_0' },
    mid: { size: '3b', contextSize: 3072, threads: 4, batchSize: 256, maxTokensPerStep: 448, maxSteps: 12, kv: 'q8_0' },
    large: { size: '3b', contextSize: 4096, threads: 6, batchSize: 512, maxTokensPerStep: 512, maxSteps: 16, kv: 'q8_0' },
    xl: { size: '14b', contextSize: 8192, threads: 12, batchSize: 512, maxTokensPerStep: 1024, maxSteps: 24, kv: 'f16' },
  };

  // PC 는 기존 모델 선택 기준(12GB↑ 7B, 30GB↑ 14B)을 유지하되 문맥·스레드를 키운다.
  if (!phone) {
    presets.small = { size: '3b', contextSize: 4096, threads: 4, batchSize: 256, maxTokensPerStep: 640, maxSteps: 16, kv: 'q8_0' };
    presets.mid = { size: '3b', contextSize: 8192, threads: 8, batchSize: 512, maxTokensPerStep: 1024, maxSteps: 20, kv: 'f16' };
    presets.large = { size: '7b', contextSize: 8192, threads: 8, batchSize: 512, maxTokensPerStep: 1024, maxSteps: 24, kv: 'f16' };
    presets.xl = { size: '14b', contextSize: 8192, threads: 12, batchSize: 512, maxTokensPerStep: 1200, maxSteps: 24, kv: 'f16' };
  }

  const p = presets[tier];
  // 폰은 big.LITTLE 이라 코어를 전부 쓰면 오히려 느려진다 → 최대 4~6개
  const threads = phone
    ? Math.max(1, Math.min(p.threads, c))
    : Math.max(1, Math.min(p.threads, c > 4 ? c - 1 : c));

  return {
    termux: phone,
    platform,
    ramGB: Number(ram.toFixed(1)),
    cores: c,
    tier,
    modelSize: p.size,
    contextSize: p.contextSize,
    threads,
    batchSize: p.batchSize,
    kvCacheType: p.kv,
    maxTokensPerStep: p.maxTokensPerStep,
    maxSteps: p.maxSteps,
    gpuLayers: phone ? 0 : 'auto',
    // 도구가 한 번에 돌려주는 최대 글자 수 (작은 문맥에서는 더 짧게 잘라 prefill 비용을 줄인다)
    maxOutputChars: Math.max(1200, Math.min(12000, Math.round(p.contextSize * 1.5))),
    // 모델에게 되돌려주는 도구 결과 예산
    maxResultChars: Math.max(900, Math.min(6000, Math.round(p.contextSize * 0.9))),
    label: phone
      ? `폰/태블릿(Termux) · RAM ${ram.toFixed(1)}GB · ${c}코어`
      : `PC · RAM ${ram.toFixed(1)}GB · ${c}코어`,
  };
}

let cached = null;

/** 실제 이 기기의 프로파일 (캐시, 테스트에서는 force) */
export function profileDevice({ force = false } = {}) {
  if (cached && !force) return cached;
  cached = profileFrom({
    ramGB: os.totalmem() / GB,
    cores: os.cpus()?.length || 1,
    termux: isTermux(),
    platform: os.platform(),
  });
  return cached;
}

/** 기본 설정에 기기 튜닝값을 덮어쓴다 (파일/CLI 값이 있으면 그쪽이 나중에 이긴다). */
export function tuneWithDevice(cfg, profile = profileDevice()) {
  return {
    ...cfg,
    contextSize: profile.contextSize,
    threads: profile.threads,
    batchSize: profile.batchSize,
    kvCacheType: profile.kvCacheType,
    maxTokensPerStep: profile.maxTokensPerStep,
    maxSteps: profile.maxSteps,
    gpuLayers: profile.gpuLayers,
    maxOutputChars: profile.maxOutputChars,
    maxResultChars: profile.maxResultChars,
    device: profile,
  };
}

/** 화면·로그에 쓰는 짧은 요약 */
export function describeDevice(profile = profileDevice()) {
  return `${profile.label} → ${profile.modelSize} · ctx ${profile.contextSize} · threads ${profile.threads} · KV ${profile.kvCacheType}`;
}
