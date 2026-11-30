// FORGE — 웹 UI (프레임워크 없음)
// 폰 최적화 포인트:
//   - 토큰 스트리밍을 requestAnimationFrame 으로 묶어 렌더 (초당 수백 번 DOM 갱신 방지)
//   - 도구 카드는 폰에서 접힌 상태로 시작 (긴 로그 스크롤 부담 제거)
//   - 로그 노드 수 상한 (오래된 카드 제거) → 세션이 길어져도 느려지지 않음
//   - 사이드바는 드로어, 입력창은 16px (iOS 자동 확대 방지), safe-area 대응
const $ = (id) => document.getElementById(id);
const log = $('log');
const input = $('input');
const btnSend = $('btn-send');
const btnStop = $('btn-stop');
const sidebar = $('sidebar');
const scrim = $('scrim');
const perfChip = $('perf');

const chatId = 'main';
const MAX_LOG_NODES = 60;
const phone = window.matchMedia('(max-width: 820px)').matches;

let streaming = false;
let currentAssistant = null;
let currentText = '';
let abortCtrl = null;
let renderQueued = false;

// ---------------------------------------------------------------- helpers
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function scrollDown() {
  log.scrollTop = log.scrollHeight;
}

/** 오래된 카드 제거 — 스트리밍 중인 노드는 건드리지 않는다 */
function trimLog() {
  while (log.childElementCount > MAX_LOG_NODES) {
    const first = log.firstElementChild;
    if (!first || first === currentAssistant?.closest?.('.msg')) break;
    first.remove();
  }
}

function addMessage(role, text = '') {
  const wrap = el('div', `msg ${role}`);
  wrap.appendChild(el('div', 'who', role === 'user' ? '나' : 'FORGE'));
  const body = el('div', 'body');
  body.textContent = text;
  wrap.appendChild(body);
  log.appendChild(wrap);
  trimLog();
  scrollDown();
  return body;
}

function addToolCard(name, args) {
  const card = el('div', `tool running${phone ? ' folded' : ''}`);
  const head = el('div', 'tool-head');
  head.appendChild(el('span', 'dot'));
  head.appendChild(el('b', 'name', name));
  const argsText = args && Object.keys(args).length
    ? Object.entries(args).map(([k, v]) => `${k}=${String(v).length > 60 ? String(v).slice(0, 60) + '…' : v}`).join(' ')
    : '';
  head.appendChild(el('span', 'args', argsText));
  const ms = el('span', 'ms', '');
  head.appendChild(ms);
  card.appendChild(head);
  const out = el('pre', 'tool-out', '');
  card.appendChild(out);
  if (phone) head.addEventListener('click', () => card.classList.toggle('folded'));
  log.appendChild(card);
  trimLog();
  scrollDown();
  return { card, out, ms };
}

// ---------------------------------------------------------------- markdown-lite
function renderRich(node, text) {
  if (!node || node.dataset.src === text) return;
  node.dataset.src = text;
  const parts = String(text).split(/```/);
  const frag = document.createDocumentFragment();
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const pre = el('pre', 'code');
      pre.textContent = part.replace(/^[a-zA-Z0-9+#-]+\n/, '');
      frag.appendChild(pre);
    } else if (part) {
      const p = el('div', 'text');
      p.textContent = part;
      frag.appendChild(p);
    }
  });
  node.textContent = '';
  node.appendChild(frag);
}

/** 스트리밍 중에는 프레임당 1회만 그린다 (폰 발열/버벅임 감소) */
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderRich(currentAssistant, currentText);
    scrollDown();
  });
}

function showPerf(evt) {
  if (!perfChip) return;
  const tps = Number(evt.tps) || 0;
  const ttft = Number(evt.ttftMs) || 0;
  perfChip.hidden = false;
  perfChip.textContent = `${tps.toFixed(1)} tok/s · ${(ttft / 1000).toFixed(1)}s`;
  perfChip.title = `이번 단계: ${evt.ms}ms · ${evt.tokens}토큰 · ${evt.chars}자 · 종료: ${evt.stop}`;
}

// ---------------------------------------------------------------- drawer
function setSidebar(open) {
  sidebar.classList.toggle('open', open);
  scrim.hidden = !open;
  $('btn-tree').setAttribute('aria-expanded', String(open));
}
$('btn-tree').addEventListener('click', () => {
  if (phone) {
    const open = !sidebar.classList.contains('open');
    setSidebar(open);
    if (open) { loadTree(); loadMemory(); }
  } else {
    loadTree();
    loadMemory();
  }
});
$('btn-close-side').addEventListener('click', () => setSidebar(false));
scrim.addEventListener('click', () => setSidebar(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setSidebar(false); });

// ---------------------------------------------------------------- SSE
async function send(text) {
  if (streaming) return;
  streaming = true;
  btnSend.hidden = true;
  btnStop.hidden = false;
  if (phone) setSidebar(false);

  addMessage('user', text);
  currentText = '';
  currentAssistant = addMessage('assistant', '');
  let toolCard = null;

  abortCtrl = new AbortController();
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId, text }),
      signal: abortCtrl.signal,
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      currentAssistant.textContent = `오류: ${err.error || res.status}`;
      return;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 2);
        if (!raw.startsWith('data:')) continue; // ': ping' 하트비트
        let evt;
        try { evt = JSON.parse(raw.slice(5).trim()); } catch { continue; }
        handleEvent(evt, { toolCardRef: () => toolCard, setToolCard: (c) => { toolCard = c; } });
      }
    }
    if (currentText) renderRich(currentAssistant, currentText);
  } catch (err) {
    if (err.name === 'AbortError') currentAssistant.textContent = (currentText || '') + '\n\n(중단됨)';
    else currentAssistant.textContent = `연결 오류: ${err.message}`;
  } finally {
    streaming = false;
    btnSend.hidden = false;
    btnStop.hidden = true;
    abortCtrl = null;
    if (!phone) input.focus();
  }
}

function handleEvent(evt, ref) {
  switch (evt.type) {
    case 'delta':
      currentText += evt.text;
      queueRender();
      break;
    case 'tool': {
      const c = addToolCard(evt.name, evt.args);
      ref.setToolCard(c);
      break;
    }
    case 'tool_result': {
      const c = ref.toolCardRef();
      if (!c) break;
      c.card.classList.remove('running');
      c.card.classList.toggle('failed', !evt.ok);
      c.ms.textContent = evt.ms < 1 ? '<1 ms' : `${evt.ms} ms`;
      c.out.textContent = evt.output || '(출력 없음)';
      // 폰에서는 아주 긴 출력은 접어 둔다 (탭하면 펼침)
      if (phone && (evt.output || '').length > 900) c.card.classList.add('folded');
      scrollDown();
      break;
    }
    case 'ttft':
    case 'stats':
      if (evt.type === 'stats') showPerf(evt);
      break;
    case 'final': {
      currentText = evt.text;
      // 요약은 도구 카드들 "뒤"에 오는 게 읽기 좋다 (스트리밍 중에는 위에 있다가 마지막에 내려간다)
      const wrap = currentAssistant.closest('.msg');
      if (wrap && wrap.nextElementSibling) log.appendChild(wrap);
      renderRich(currentAssistant, evt.text);
      scrollDown();
      loadMemory();
      loadTree();
      trimLog();
      break;
    }
    case 'error':
      currentAssistant.classList.add('err');
      currentAssistant.textContent = `오류: ${evt.message}`;
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------- wire
btnSend.addEventListener('click', submit);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
});
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(200, input.scrollHeight) + 'px';
});

function submit() {
  const text = input.value.trim();
  if (!text || streaming) return;
  document.querySelector('.hello')?.remove();
  input.value = '';
  input.style.height = 'auto';
  send(text);
}

btnStop.addEventListener('click', async () => {
  try { await fetch('/api/abort', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chatId }) }); } catch { /* ignore */ }
  abortCtrl?.abort();
});

$('btn-reset').addEventListener('click', async () => {
  await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chatId }) });
  log.innerHTML = '';
  currentText = '';
});

async function loadState() {
  try {
    const s = await (await fetch('/api/state')).json();
    $('ws-chip').textContent = s.workspace;
    $('ws-chip').title = s.workspace;
    const kind = { llama: '로컬 모델', mock: '목업(테스트)', pending: '모델 없음' }[s.engineKind] || s.engineKind;
    $('engine-chip').textContent = `${kind} · ${s.model?.contextSize || 0} ctx`;
    $('engine-chip').classList.toggle('warn', s.engineKind !== 'llama');
    if (s.device?.label) $('engine-chip').title = s.device.summary || s.device.label;
  } catch { /* ignore */ }
}

async function loadTree() {
  try {
    const r = await (await fetch('/api/tree?path=.')).json();
    $('tree').textContent = r.output || '(비어 있음)';
  } catch { $('tree').textContent = '불러오기 실패'; }
}

async function loadMemory() {
  try {
    const r = await (await fetch('/api/memory')).json();
    const text = (r.memory || '').replace(/^# FORGE 메모리\s*/m, '').trim();
    $('memory').textContent = text || '아직 배운 것이 없습니다';
    $('mem-count').textContent = text ? `${text.split('\n').filter(Boolean).length}` : '';
  } catch { $('memory').textContent = '불러오기 실패'; }
}

// 폰 키보드가 올라올 때 입력창이 가려지지 않게
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    if (streaming) scrollDown();
  });
}

if (phone) input.placeholder = '무엇을 만들까요?';

loadState();
loadTree();
loadMemory();
setInterval(loadState, 8000);
if (!phone) input.focus();
