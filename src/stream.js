// FORGE — 생성 스트림 최적화 도구.
//
// 1) createStopGate: 모델이 <tool>…</tool> 또는 <final>…</final> 을 "완성"하는 순간 생성을 중단한다.
//    로컬 모델은 도구 호출 뒤에도 설명을 계속 뱉는 경우가 많아, 이걸 끊는 것만으로
//    한 단계 시간이 30~60% 줄어든다(폰에서는 체감이 훨씬 크다).
// 2) compactResult: 도구 결과를 문맥 예산에 맞춰 자른다. 작은 ctx 에서 prefill 폭발을 막는다.
// 3) estimateTokens: 대략적인 토큰 수(속도 표시용). 한국어/코드 혼합 기준.

const TOOL_BLOCK_RE = /<tool\s+name=["'][\w-]+["']\s*>([\s\S]*?)<\/tool>/i;
const FINAL_BLOCK_RE = /<final>[\s\S]*?<\/final>/i;

/** 도구 인자 JSON 이 실제로 완성됐는지 (설명 중 예시를 보고 멈추는 것 방지) */
function argsComplete(raw) {
  const cleaned = String(raw || '')
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/, '')
    .trim();
  if (!cleaned) return true;
  try {
    JSON.parse(cleaned);
    return true;
  } catch { /* 아래에서 부분 추출 재시도 */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { JSON.parse(cleaned.slice(start, end + 1)); return true; } catch { /* ignore */ }
  }
  return false;
}

/**
 * 스트림 감시자. feed(chunk) 가 중단 사유('tool' | 'final' | null)를 돌려준다.
 * 한 번 중단되면 이후 chunk 는 무시한다.
 */
export function createStopGate({ maxBuffer = 96 * 1024 } = {}) {
  let buf = '';
  let reason = null;
  return {
    feed(chunk) {
      if (reason) return reason;
      buf += String(chunk ?? '');
      if (buf.length > maxBuffer) buf = buf.slice(-Math.floor(maxBuffer / 2));
      const final = FINAL_BLOCK_RE.exec(buf);
      if (final) { reason = 'final'; return reason; }
      const tool = TOOL_BLOCK_RE.exec(buf);
      if (tool && argsComplete(tool[1])) { reason = 'tool'; return reason; }
      return null;
    },
    get reason() { return reason; },
    get text() { return buf; },
    reset() { buf = ''; reason = null; },
  };
}

/**
 * 도구 결과를 예산에 맞춰 자른다.
 * keepTail: 로그/테스트 출력은 끝부분(성공/실패 요약)이 중요하므로 비율을 높인다.
 */
export function compactResult(output, { maxChars = 6000, keepTail = 0.3 } = {}) {
  const text = String(output ?? '');
  const limit = Math.max(200, Math.floor(Number(maxChars) || 6000));
  if (text.length <= limit) return text;
  const tailShare = Math.min(0.8, Math.max(0, Number(keepTail) || 0));
  const marker = 80;
  const tailLen = Math.max(0, Math.floor(limit * tailShare) - marker);
  const headLen = Math.max(0, limit - tailLen - marker);
  const head = text.slice(0, headLen);
  const tail = tailLen > 0 ? text.slice(-tailLen) : '';
  const omitted = text.length - head.length - tail.length;
  return `${head}\n… [${omitted.toLocaleString('ko-KR')}자 생략 · 예산 ${limit.toLocaleString('ko-KR')}자] …${tail ? `\n${tail}` : ''}`;
}

/** 대략 토큰 수: 코드/영문 ~3.6자, 한글 ~1.6자 → 보수적으로 3.0 */
export function estimateTokens(chars) {
  const n = Math.max(0, Number(chars) || 0);
  return Math.round(n / 3);
}

/** 초당 토큰 (생성 구간 기준). 0 나눗셈 방지 */
export function tokensPerSecond(tokens, ms) {
  const t = Number(tokens) || 0;
  if (t <= 0) return 0;
  const s = Math.max(1, Number(ms) || 0) / 1000;
  return Math.round((t / s) * 10) / 10;
}

/** 사용자 중단 + 단계 중단 신호를 하나로 */
export function mergeSignals(...signals) {
  const list = signals.filter(Boolean);
  if (list.length === 0) return undefined;
  if (list.length === 1) return list[0];
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    try { return AbortSignal.any(list); } catch { /* fallthrough */ }
  }
  const ctl = new AbortController();
  const onAbort = () => { ctl.abort(); cleanup(); };
  const cleanup = () => { for (const s of list) s.removeEventListener?.('abort', onAbort); };
  for (const s of list) {
    if (s.aborted) { ctl.abort(); break; }
    s.addEventListener?.('abort', onAbort, { once: true });
  }
  return ctl.signal;
}
