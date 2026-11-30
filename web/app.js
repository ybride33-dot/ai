// FORGE — 웹 UI (프레임워크 없음)
const $ = (id) => document.getElementById(id);
const log = $('log');
const input = $('input');
const btnSend = $('btn-send');
const btnStop = $('btn-stop');

const chatId = 'main';
let streaming = false;
let currentAssistant = null;
let currentText = '';
let abortCtrl = null;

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

function addMessage(role, text = '') {
  const wrap = el('div', `msg ${role}`);
  wrap.appendChild(el('div', 'who', role === 'user' ? '나' : 'FORGE'));
  const body = el('div', 'body');
  body.textContent = text;
  wrap.appendChild(body);
  log.appendChild(wrap);
  scrollDown();
  return body;
}

function addToolCard(name, args) {
  const card = el('div', 'tool running');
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
  log.appendChild(card);
  scrollDown();
  return { card, out, ms };
}

// ---------------------------------------------------------------- markdown-lite
function renderRich(node, text) {
  const esc = text;
  const parts = esc.split(/```/);
  node.textContent = '';
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const pre = el('pre', 'code');
      pre.textContent = part.replace(/^[a-zA-Z0-9]+\n/, '');
      node.appendChild(pre);
    } else if (part) {
      const p = el('div', 'text');
      p.textContent = part;
      node.appendChild(p);
    }
  });
  scrollDown();
}

// ---------------------------------------------------------------- SSE
async function send(text) {
  if (streaming) return;
  streaming = true;
  btnSend.hidden = true;
  btnStop.hidden = false;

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
        if (!raw.startsWith('data:')) continue;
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
    input.focus();
  }
}

function handleEvent(evt, ref) {
  switch (evt.type) {
    case 'delta':
      currentText += evt.text;
      renderRich(currentAssistant, currentText);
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
      c.ms.textContent = `${evt.ms} ms`;
      c.out.textContent = evt.output || '(출력 없음)';
      scrollDown();
      break;
    }
    case 'final':
      currentText = evt.text;
      renderRich(currentAssistant, evt.text);
      loadMemory();
      loadTree();
      break;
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
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
});
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(200, input.scrollHeight) + 'px';
});

function submit() {
  const text = input.value.trim();
  if (!text || streaming) return;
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

$('btn-tree').addEventListener('click', () => { loadTree(); loadMemory(); });

loadState();
loadTree();
loadMemory();
setInterval(loadState, 8000);
input.focus();
