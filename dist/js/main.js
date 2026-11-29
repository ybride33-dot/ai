// IRONVEIL — client bootstrap, session flow and render loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MAP } from '../shared/map.js';
import { WEAPONS, PLAYER, MATCH, NET, weaponForSlot } from '../shared/config.js';
import { raycastWorld, raycastPlayers } from '../shared/combat.js';
import { World } from './world.js';
import { Effects, normalFromBoxHit } from './effects.js';
import { RemoteManager } from './remote.js';
import { LocalPlayer } from './player.js';
import { Weapons } from './weapons.js';
import { HUD } from './hud.js';
import { makeNet } from './netfactory.js';
import { audio } from './audio.js';
import { TEX } from './textures.js';
import { TouchControls } from './touch.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const CROSSHAIR_COLORS = {
  cyan: '#4ff0ff', green: '#79ff9d', amber: '#ffd166', magenta: '#ff6ad5',
};

const DEFAULT_SETTINGS = {
  name: '',
  primary: 'vx9',
  sens: 1.0,
  fov: 78,
  volume: 75,
  quality: 'high',
  crosshair: 'cyan',
  bloom: true,
  shadows: true,
  showFps: true,
};

function loadSettings() {
  const touchDefaults = TouchControls.supported()
    ? { quality: 'low', bloom: false, shadows: false }
    : {};
  try {
    const raw = localStorage.getItem('ironveil.settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...touchDefaults, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS, ...touchDefaults };
}

function saveSettings() {
  try { localStorage.setItem('ironveil.settings', JSON.stringify(settings)); } catch { /* ignore */ }
}

const IS_TOUCH = TouchControls.supported();
const settings = loadSettings();
let touch = null;
let state = 'loading';
let sessionActive = false;
let selfInit = false;
let lastTime = performance.now();
let menuTime = 0;
let fpsSmooth = 60;
let inputTimer = 0;
let paused = false;
let roster = new Map();
let lastScoreboard = null;
let killStreak = 0;
let matchEndAt = 0;
let deathAt = 0;
let respawnInMs = MATCH.respawnMs;
let selfStats = { kills: 0, deaths: 0, headshots: 0, score: 0 };
let pointerLockWanted = false;
let locklessLook = false;
const inputLive = () => !!document.pointerLockElement || locklessLook || IS_TOUCH;
let suppressAutoPause = false;
let toastAt = 0;

// ---------------------------------------------------------------------------
// Renderer & scene
// ---------------------------------------------------------------------------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: false, powerPreference: 'high-performance', stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.05, 320);
camera.rotation.order = 'YXZ';
scene.add(camera);

let composer, bloomPass, world, effects, remotes, player, weapons, hud, net;

const hudRef = { hud: null };
let netRef = null;

// Composer with MSAA target for crisp post-processed image
function buildComposer() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x || 1, size.y || 1, {
    type: THREE.HalfFloatType,
    samples: settings.quality === 'low' ? 0 : 4,
  });
  composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);

  const mainPass = new RenderPass(scene, camera);
  composer.addPass(mainPass);
  const weaponPass = new RenderPass(weapons.scene, weapons.camera);
  weaponPass.clear = false;
  weaponPass.clearDepth = true;
  composer.addPass(weaponPass);

  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    settings.quality === 'ultra' ? 0.44 : 0.32,
    0.58,
    0.86,
  );
  bloomPass.enabled = settings.bloom && settings.quality !== 'low';
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
const LOAD_TIPS = [
  'TIP · 헤드샷은 피해량 2배. 정조준 사격으로 한 번에 제압하세요.',
  'TIP · SHIFT 달리기는 소음과 명중률 손실을 동반합니다.',
  'TIP · TAB을 누르면 실시간 전적을 확인할 수 있습니다.',
  'TIP · 30킬에 먼저 도달하면 라운드를 승리합니다.',
  'TIP · 로비 인원이 부족하면 전술 봇이 자동으로 충원됩니다.',
  'TIP · 중앙 플랫폼과 동측 통로는 고지대 사격에 유리합니다.',
  'TIP · 조준 중에는 이동 속도와 탄퍼짐이 감소합니다.',
];

function setLoad(pct, text) {
  const bar = $('load-bar');
  if (bar) bar.style.width = `${Math.round(pct)}%`;
  const p = $('load-pct');
  if (p) p.textContent = `${Math.round(pct)}%`;
  if (text) $('load-text').textContent = text;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function boot() {
  const tip = LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)];
  $('load-tip').textContent = tip;
  setLoad(6, '렌더러 초기화…');
  await nextFrame();

  audio.setVolume(settings.volume / 100);
  hud = new HUD();
  hud.setCrosshairColor(CROSSHAIR_COLORS[settings.crosshair] || CROSSHAIR_COLORS.cyan);
  hudRef.hud = hud;

  setLoad(18, '텍스처 생성…');
  await nextFrame();
  TEX.floor();

  setLoad(34, 'DEPOT 07 건설 중…');
  await nextFrame();
  world = new World(scene, renderer);

  setLoad(56, '전투 이펙트 초기화…');
  await nextFrame();
  effects = new Effects(scene, camera);
  remotes = new RemoteManager(scene, camera);
  player = new LocalPlayer(camera, MAP.colliders);
  player.sensitivity = 0.0018 * settings.sens;
  player.baseFov = settings.fov;
  player.fov = settings.fov;
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();

  setLoad(72, '무기 시스템 로드…');
  await nextFrame();
  weapons = new Weapons(renderer, camera);
  weapons.scene.environment = scene.environment;
  weapons.scene.environmentIntensity = 0.7;
  weapons.reset(settings.primary, 1);

  setLoad(86, '후처리 파이프라인…');
  await nextFrame();
  buildComposer();

  setLoad(94, '메뉴 연결…');
  await nextFrame();
  wireUI();
  wireGameplay();

  if (IS_TOUCH) {
    touch = new TouchControls({ getPlayer: () => player, onPause: () => pauseGame() });
    touch.mount();
    document.body.classList.add('touch-mode');
  }
  applySettings();
  startMenu();

  setLoad(100, '준비 완료');
  await nextFrame();
  setTimeout(() => {
    $('loading').classList.add('hidden');
    $('menu').classList.remove('hidden');
  }, 320);

  netRef = await makeNet();
  net = netRef;
  net.on('status', (s) => {
    $('menu-online').textContent = NET.maxPlayers;
    $('menu-lobbies').textContent = s.lobbies;
  });
  net.on('connected', () => {
    if (sessionActive) rejoin();
  });
  net.on('disconnected', () => {
    if (sessionActive) toast('연결이 끊겼습니다 · 재접속 중…', 4000);
  });
  net.on('connect_error', (msg) => {
    if (state === 'menu') $('deploy-error').textContent = '서버 연결 실패: ' + msg;
    if (sessionActive) toast('서버 연결 실패 · 재시도 중', 4000);
  });
  wireNet();
  net.connect();

  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------------------
// Menu camera
// ---------------------------------------------------------------------------
function startMenu() {
  state = 'menu';
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
  player.enabled = false;
  weapons.enabled = false;
  player.pos.set(0, 0, -20);
  menuTime = 0;
  renderer.domElement.style.cursor = 'default';
}

function updateMenuCamera(dt) {
  menuTime += dt;
  const t = menuTime * 0.075;
  const radius = 15.5 + Math.sin(menuTime * 0.11) * 1.7;
  const height = 8.4 + Math.sin(menuTime * 0.16) * 0.7;
  camera.position.set(Math.sin(t) * radius, height, Math.cos(t) * radius);
  camera.lookAt(
    Math.sin(menuTime * 0.07) * 1.6,
    2.2 + Math.sin(menuTime * 0.19) * 0.5,
    Math.cos(menuTime * 0.05) * 1.6,
  );
  camera.fov = 62;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// Settings & UI
// ---------------------------------------------------------------------------
function applySettings() {
  if (player) {
    player.sensitivity = 0.0018 * settings.sens;
    player.baseFov = settings.fov;
    player.fov = settings.fov;
  }
  if (camera && state === 'menu') camera.fov = 62;
  else if (camera) {
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
  }
  audio.setVolume(settings.volume / 100);
  if (hud) hud.setCrosshairColor(CROSSHAIR_COLORS[settings.crosshair] || CROSSHAIR_COLORS.cyan);
  if (world && world.moon) {
    world.moon.castShadow = settings.shadows && settings.quality !== 'low';
    const size = settings.quality === 'ultra' ? 2048 : settings.quality === 'high' ? 2048 : 1024;
    if (world.moon.shadow.mapSize.x !== size) {
      world.moon.shadow.mapSize.set(size, size);
      if (world.moon.shadow.map) { world.moon.shadow.map.dispose(); world.moon.shadow.map = null; }
    }
  }
  if (bloomPass) bloomPass.enabled = settings.bloom && settings.quality !== 'low';
  if (renderer) {
    let ratio = 1;
    if (settings.quality === 'medium') ratio = Math.min(window.devicePixelRatio, 1.25);
    else if (settings.quality === 'high') ratio = Math.min(window.devicePixelRatio, 1.5);
    else if (settings.quality === 'ultra') ratio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (composer) {
      composer.setPixelRatio(ratio);
      composer.setSize(window.innerWidth, window.innerHeight);
    }
    if (bloomPass) bloomPass.strength = settings.quality === 'ultra' ? 0.44 : 0.32;
  }
  const fpsEl = document.querySelector('.net-row');
  if (fpsEl) fpsEl.style.display = settings.showFps ? '' : 'none';
  // settings UI sync
  const sync = (id, valId, v, suffix = '') => {
    const el = $(id);
    if (el) el.value = v;
    const lab = $(valId);
    if (lab) lab.textContent = v + suffix;
  };
  sync('set-sens', 'val-sens', settings.sens, '');
  sync('set-fov', 'val-fov', settings.fov, '');
  sync('set-vol', 'val-vol', settings.volume, '');
  const q = document.querySelectorAll('#set-quality button');
  q.forEach((b) => b.classList.toggle('active', b.dataset.q === settings.quality));
  const ch = document.querySelectorAll('#set-crosshair button');
  ch.forEach((b) => b.classList.toggle('active', b.dataset.c === settings.crosshair));
  if ($('set-bloom')) $('set-bloom').checked = settings.bloom;
  if ($('set-shadows')) $('set-shadows').checked = settings.shadows;
  if ($('set-fps')) $('set-fps').checked = settings.showFps;
  saveSettings();
}

function wireUI() {
  const nameInput = $('operator-name');
  nameInput.value = settings.name || '';
  nameInput.addEventListener('input', () => {
    settings.name = nameInput.value.slice(0, 14);
    saveSettings();
  });
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('deploy-btn').click();
    e.stopPropagation();
  });

  document.querySelectorAll('.wcard').forEach((card) => {
    card.classList.toggle('active', card.dataset.weapon === settings.primary);
    card.addEventListener('click', () => {
      settings.primary = card.dataset.weapon;
      document.querySelectorAll('.wcard').forEach((c) => c.classList.toggle('active', c === card));
      if (weapons) weapons.setPrimary(settings.primary);
      audio.uiClick();
      saveSettings();
    });
    card.addEventListener('pointerenter', () => audio.uiHover());
  });

  $('deploy-btn').addEventListener('click', () => {
    audio.init();
    audio.uiClick();
    if (IS_TOUCH) touch?.requestFullscreen();
    deploy();
  });

  $('open-settings').addEventListener('click', () => openSettings());
  $('settings-close').addEventListener('click', () => closeSettings());
  $('settings-apply').addEventListener('click', () => { applySettings(); closeSettings(); });
  $('settings-reset').addEventListener('click', () => {
    Object.assign(settings, DEFAULT_SETTINGS, { name: settings.name, primary: settings.primary });
    applySettings();
  });
  $('pause-settings-btn').addEventListener('click', () => openSettings());
  $('end-settings').addEventListener('click', () => openSettings());

  const sens = $('set-sens');
  sens.addEventListener('input', () => {
    settings.sens = parseFloat(sens.value);
    $('val-sens').textContent = settings.sens.toFixed(2);
    if (player) player.sensitivity = 0.0018 * settings.sens;
  });
  const fov = $('set-fov');
  fov.addEventListener('input', () => {
    settings.fov = parseInt(fov.value, 10);
    $('val-fov').textContent = settings.fov;
    if (player) { player.baseFov = settings.fov; }
  });
  const vol = $('set-vol');
  vol.addEventListener('input', () => {
    settings.volume = parseInt(vol.value, 10);
    $('val-vol').textContent = settings.volume;
    audio.setVolume(settings.volume / 100);
  });
  document.querySelectorAll('#set-quality button').forEach((b) => {
    b.addEventListener('click', () => {
      settings.quality = b.dataset.q;
      document.querySelectorAll('#set-quality button').forEach((x) => x.classList.toggle('active', x === b));
      applySettings();
      audio.uiClick();
    });
  });
  document.querySelectorAll('#set-crosshair button').forEach((b) => {
    b.addEventListener('click', () => {
      settings.crosshair = b.dataset.c;
      document.querySelectorAll('#set-crosshair button').forEach((x) => x.classList.toggle('active', x === b));
      hud.setCrosshairColor(CROSSHAIR_COLORS[settings.crosshair]);
      audio.uiClick();
    });
  });
  $('set-bloom').addEventListener('change', (e) => { settings.bloom = e.target.checked; applySettings(); });
  $('set-shadows').addEventListener('change', (e) => { settings.shadows = e.target.checked; applySettings(); });
  $('set-fps').addEventListener('change', (e) => { settings.showFps = e.target.checked; applySettings(); });

  $('resume-btn').addEventListener('click', () => resume());
  $('leave-btn').addEventListener('click', () => leaveMatch());
  $('end-leave').addEventListener('click', () => leaveMatch());
  $('rematch-btn')?.addEventListener('click', () => { resume(); });

  window.addEventListener('resize', onResize);
  canvas.addEventListener('click', () => {
    if (IS_TOUCH) return;
    if (state === 'playing' && !document.pointerLockElement) requestLock();
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', () => {
    if (state !== 'playing') {
      $('pointer-hint').classList.remove('hidden');
      return;
    }
    // Embedded / sandboxed frames can refuse pointer lock: keep the match playable
    // and fall back to cursor-relative look instead of bouncing back to the pause screen.
    locklessLook = true;
    if (player) {
      player.locklessLook = true;
      player.enabled = true;
    }
    if (weapons) weapons.enabled = true;
    $('pointer-hint').classList.add('hidden');
    toast('마우스 잠금이 차단되었습니다 · 새 탭에서 열면 정상 작동합니다', 6000);
  });
  window.addEventListener('pointerdown', () => audio.init(), { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') pauseGame();
  });
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (weapons) {
    weapons.camera.aspect = camera.aspect;
    weapons.camera.updateProjectionMatrix();
  }
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  if (bloomPass) bloomPass.resolution.set(window.innerWidth, window.innerHeight);
}

let settingsReturnTo = null;
function openSettings() {
  if (state === 'paused') settingsReturnTo = 'pause';
  else if (state === 'ended') settingsReturnTo = 'end';
  else settingsReturnTo = state === 'menu' ? 'menu' : null;
  $('settings').classList.remove('hidden');
  if (state === 'playing') pauseGame(true);
}
function closeSettings() {
  $('settings').classList.add('hidden');
  if (settingsReturnTo === 'menu') {
    $('menu').classList.remove('hidden');
  }
}

function toast(text, ms = 2200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastAt);
  toastAt = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------
async function deploy() {
  const btn = $('deploy-btn');
  const err = $('deploy-error');
  err.textContent = '';
  btn.disabled = true;
  try {
    audio.init();
    if (!net) net = netRef;
    if (!net.socket) net.connect();
    const name = settings.name?.trim() || randomName();
    settings.name = name;
    $('operator-name').value = name;
    saveSettings();
    const res = await net.join({ name, primary: settings.primary });
    sessionActive = true;
    selfInit = false;
    hud.setSelf(res.selfId);
    lastScoreboard = null;
    killStreak = 0;
    weaponReady = false;
    $('menu').classList.add('hidden');
    $('loading').classList.add('hidden');
    hud.show();
    hud.toast('배치 중…', 1200);
    state = 'playing';
    renderer.domElement.style.cursor = 'none';
    player.setAlive(true);
    player.enabled = false;
    weapons.enabled = false;
    requestLock();
  } catch (e) {
    err.textContent = '참전 실패: ' + (e?.message || '알 수 없는 오류');
  } finally {
    btn.disabled = false;
  }
}

let weaponReady = false;

function rejoin() {
  if (!sessionActive) return;
  net.join({ name: settings.name, primary: settings.primary }).then((res) => {
    hud.setSelf(res.selfId);
    selfInit = false;
    weaponReady = false;
    remotes.clearAll?.();
    roster.clear();
    $('match-end').classList.add('hidden');
    state = 'playing';
    hud.show();
    hud.toast('재접속 완료', 2000);
  }).catch(() => {
    if (sessionActive) toast('재접속 실패 · 새로고침이 필요합니다', 5000);
  });
}

function requestLock() {
  if (IS_TOUCH) {
    // Touch devices have no pointer lock: unlock-free look, keep input enabled.
    locklessLook = true;
    if (player) { player.locklessLook = true; player.enabled = true; }
    if (weapons) weapons.enabled = true;
    $('pointer-hint').classList.add('hidden');
    return;
  }
  pointerLockWanted = true;
  try { canvas.requestPointerLock(); } catch { /* ignore */ }
  setTimeout(() => { pointerLockWanted = false; }, 600);
}

function exitLockSoft() {
  if (!document.pointerLockElement) return;
  suppressAutoPause = true;
  document.exitPointerLock();
  setTimeout(() => { suppressAutoPause = false; }, 350);
}

function onPointerLockChange() {
  if (document.pointerLockElement === canvas) {
    pointerLockWanted = false;
    $('pointer-hint').classList.add('hidden');
    if (state === 'paused') resume();
    else if (state === 'playing' && player?.alive) {
      player.enabled = true;
      weapons.enabled = true;
    }
  } else {
    if (state === 'playing' && !pointerLockWanted && !suppressAutoPause && !locklessLook) pauseGame();
  }
}

function pauseGame(fromSettings = false) {
  if (state !== 'playing') return;
  state = 'paused';
  player.enabled = false;
  weapons.enabled = false;
  weaponReady = false;
  if (!fromSettings) {
    $('pause').classList.remove('hidden');
    hud.updatePauseStats(selfStats);
  }
  renderer.domElement.style.cursor = 'default';
  if (document.pointerLockElement) document.exitPointerLock();
}

function resume() {
  if (state === 'paused') {
    state = 'playing';
    $('pause').classList.add('hidden');
    $('settings').classList.add('hidden');
    hud.show();
    renderer.domElement.style.cursor = 'none';
    requestLock();
    if (player?.alive) {
      player.enabled = true;
      weapons.enabled = true;
    }
  }
}

function leaveMatch() {
  sessionActive = false;
  paused = false;
  netRef.leave();
  if (document.pointerLockElement) document.exitPointerLock();
  remotes.clearAll?.();
  roster.clear();
  $('pause').classList.add('hidden');
  $('match-end').classList.add('hidden');
  $('settings').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('respawn').classList.remove('show');
  document.querySelectorAll('.dmg-arc').forEach((a) => a.remove());
  hud.hideDeath();
  hud.toggleScoreboard(false);
  renderer.domElement.style.cursor = 'default';
  startMenu();
}

function randomName() {
  const a = ['IRON', 'NOVA', 'DARK', 'ZERO', 'HEX', 'APEX'];
  const b = ['WOLF', 'RAVEN', 'STRIKE', 'VECTOR', 'GHOST', 'FANG'];
  return a[Math.floor(Math.random() * a.length)] + b[Math.floor(Math.random() * b.length)] + Math.floor(Math.random() * 90 + 10);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function onKeyDown(e) {
  if (chatOpen()) {
    if (e.code === 'Enter') {
      const text = $('chat-input').value.trim();
      if (text) net.chat(text);
      closeChat();
    } else if (e.code === 'Escape') closeChat();
    e.stopPropagation();
    return;
  }
  if (e.code === 'Tab' && state === 'playing') {
    e.preventDefault();
    hud.toggleScoreboard(true);
    if (lastScoreboard) hud.updateScoreboard(lastScoreboard, net.selfId, lastMatch);
  }
  if (e.code === 'Enter' && state === 'playing') {
    e.preventDefault();
    openChat();
  }
  if (e.code === 'KeyK' && state === 'playing' && document.pointerLockElement) {
    // quick chat ping marker
    hud.toast('교전 요청 · 핑 전송', 1200);
  }
}

function onKeyUp(e) {
  if (e.code === 'Tab' && state === 'playing') hud.toggleScoreboard(false);
}

function chatOpen() {
  return !$('chat-wrap').classList.contains('hidden');
}

function openChat() {
  hud.showChatInput(true);
  player.enabled = false;
  weapons.enabled = false;
  weapons.setTrigger(false);
  exitLockSoft();
}

function closeChat() {
  hud.showChatInput(false);
  if (state === 'playing' && player.alive) {
    player.enabled = false;
    weapons.enabled = false;
    $('pointer-hint').classList.remove('hidden');
  }
}

// ---------------------------------------------------------------------------
// Networking
// ---------------------------------------------------------------------------
let lastMatch = null;

function wireNet() {
  net.on('welcome', (w) => {
    hud.setSelf(w.selfId);
    remotes.setSelfId(w.selfId);
    remotes.setSelfId(w.selfId);
    hud.setNames(w.name || settings.name, w.roomName);
    hud.setTarget(w.match.target);
    hud.setRound(w.match.round);
    lastMatch = w.match;
    roster.clear();
    for (const p of w.players) roster.set(p.id, p);
    remotes.setInitialPlayers(w.players);
    hud.addChat('', `로비 ${w.roomName} · ${w.players.length}명 참전`, 'system');
  });

  net.on('snap', (snap) => {
    remotes.onSnapshot(snap);
    lastMatch = snap.m;
    hud.updateMatch(snap.m);
    const self = snap.p.find((p) => p.i === net.selfId);
    if (self && !selfInit) {
      selfInit = true;
      if (self.a) {
        player.reset({ x: self.x, y: self.y, z: self.z }, self.yw);
        player.setAlive(true);
        weapons.reset(settings.primary, 1);
        weaponReady = true;
        player.enabled = state === 'playing' && inputLive();
        weapons.enabled = player.enabled;
        hud.hideDeath();
        hud.toast('작전 구역 진입', 1600);
      }
    }
    if (self) {
      if (self.a && !player.alive) {
        // server already respawned us — resync silently
        player.reset({ x: self.x, y: self.y, z: self.z }, self.yw);
        player.setAlive(true);
        weaponReady = true;
        hud.hideDeath();
        if (state === 'playing') { player.enabled = true; weapons.enabled = true; }
      }
      if (self.a && weaponReady) {
        player.health = self.hp;
        player.currentSlot = weapons.slot;
        hud.setVitals(self.hp, selfStats.kills, selfStats.deaths);
        const serverSlot = self.w;
        if (serverSlot && serverSlot !== weapons.slot && weapons.switchT <= 0) {
          weapons.slot = serverSlot;
          weapons.selectModel(weaponForSlot(settings.primary, serverSlot).id);
        }
      }
      hud.setAmmo(weapons);
      hud.updateMatch(snap.m);
    }
    if (snap.s) {
      lastScoreboard = snap.s.map((p) => ({
        id: p.i, name: p.nm, bot: !!p.b, kills: p.k, deaths: p.d,
        headshots: p.hs, score: p.sc, primary: p.w,
        ping: p.i === net.selfId ? Math.round(net.ping) : (p.b ? 12 + (p.i.length * 7) % 30 : 45),
      }));
      const me = lastScoreboard.find((p) => p.id === net.selfId);
      if (me) {
        selfStats = { kills: me.kills, deaths: me.deaths, headshots: me.headshots, score: me.score };
        hud.setVitals(player.alive ? player.health : 0, me.kills, me.deaths);
      }
      const leader = [...lastScoreboard].sort((a, b) => b.kills - a.kills)[0];
      if (leader) hud.setLeader(leader.name, leader.kills);
      if (!hud.el.scoreboard.classList.contains('hidden')) hud.updateScoreboard(lastScoreboard, net.selfId, lastMatch);
    }
    hud.setFps(fpsSmooth, net.ping);
  });

  net.on('playerJoin', (p) => {
    roster.set(p.id, p);
    remotes.ensure(p.id, p);
    if (p.id !== net.selfId && p.bot === false) {
      hud.addChat('', `${p.name} 님이 참전했습니다.`, 'system');
    }
  });

  net.on('playerLeave', (p) => {
    roster.delete(p.id);
    remotes.remove(p.id);
  });

  net.on('hit', (h) => {
    hud.hitmarker(!!h.head, !!h.blocked);
    if (h.blocked) {
      audio.hitmarker();
      effects.damageNumber(new THREE.Vector3(h.p[0], h.p[1], h.p[2]), 0, false, true);
      return;
    }
    if (h.head) {
      audio.headshot();
      audio.hitmarker();
      effects.damageNumber(new THREE.Vector3(h.p[0], h.p[1], h.p[2]), h.dmg, true);
      const f = remotes.fighterAt(h.tid);
      f?.flashHit();
      if (h.p) effects.bloodHit(new THREE.Vector3(h.p[0], h.p[1], h.p[2]), new THREE.Vector3(0, 0.3, 0), true);
    } else {
      audio.hitmarker();
      effects.damageNumber(new THREE.Vector3(h.p[0], h.p[1], h.p[2]), h.dmg, false);
      const f = remotes.fighterAt(h.tid);
      f?.flashHit();
      if (h.p) effects.bloodHit(new THREE.Vector3(h.p[0], h.p[1], h.p[2]), new THREE.Vector3(0, 0.25, 0));
    }
    if (h.p) {
      const f = remotes.states.get(h.tid);
      if (f) hud.addPing(f.x, f.z, 'hit');
    }
  });

  net.on('hurt', (h) => {
    audio.hurt(!!h.head);
    hud.flashHit();
    player.addShake(h.head ? 0.42 : 0.26);
    player.health = h.hp;
    if (h.from) {
      const src = { x: h.from[0], z: h.from[2] };
      const fwdX = -Math.sin(player.yaw), fwdZ = -Math.cos(player.yaw);
      const rightX = Math.cos(player.yaw), rightZ = -Math.sin(player.yaw);
      let dx = src.x - player.pos.x, dz = src.z - player.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const front = dx * fwdX + dz * fwdZ;
      const right = dx * rightX + dz * rightZ;
      const angle = Math.atan2(right, front);
      hud.damageDirection(angle, h.dmg / 40);
      hud.addPing(src.x, src.z, 'hurt');
    }
    hud.setVitals(h.hp, selfStats.kills, selfStats.deaths);
    if (h.hp <= 0) hud.setVitals(0, selfStats.kills, selfStats.deaths);
  });

  net.on('kill', (k) => {
    hud.addKill({
      killer: k.kn, victim: k.vn, head: k.h, selfId: net.selfId,
      weapon: k.w, botKiller: k.kb, botVictim: k.vb,
    });
    if (k.k === net.selfId) {
      killStreak++;
      const headText = k.h ? 'HEADSHOT · 2x DAMAGE' : `+${WEAPONS[k.w]?.killReward || 100} SCORE`;
      hud.banner('ELIMINATED', k.vn, headText, 1800);
      audio.killConfirm();
      if (k.h) audio.headshot();
      effects.killBurst(new THREE.Vector3(player.pos.x, player.pos.y, player.pos.z));
      if (killStreak >= 2) {
        const names = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUADRA KILL', 'RAMPAGE'];
        hud.streak(names[Math.min(killStreak, 5)] || 'RAMPAGE');
      }
      if (k.h) hud.toast('헤드샷 · 2배 피해', 1500);
    }
    if (k.v === net.selfId) {
      killStreak = 0;
    }
    const v = remotes.states.get(k.v);
    if (v) hud.addPing(v.x, v.z, 'kill');
  });

  net.on('died', (d) => {
    player.setAlive(false);
    player.health = 0;
    weapons.enabled = false;
    weapons.setTrigger(false);
    weaponReady = false;
    deathAt = performance.now();
    respawnInMs = d.respawnIn || MATCH.respawnMs;
    hud.showDeath(d.by, d.head);
    hud.setVitals(0, selfStats.kills, selfStats.deaths);
    audio.died();
    player.addShake(0.5);
  });

  net.on('respawned', (r) => {
    deathAt = 0;
    player.reset({ x: r.x, y: r.y, z: r.z }, r.yaw);
    weapons.reset(settings.primary, 1);
    weapons.enabled = state === 'playing' && inputLive();
    player.enabled = state === 'playing' && inputLive();
    weaponReady = true;
    hud.hideDeath();
    hud.setVitals(r.hp ?? 100, selfStats.kills, selfStats.deaths);
    effects.spawnBeam(new THREE.Vector3(r.x, r.y, r.z));
    audio.spawn();
    if (state === 'playing' && !document.pointerLockElement) requestLock();
  });

  net.on('ammo', (a) => {
    if (!weapons) return;
    weapons.applyServerAmmo(a);
    hud.setAmmo(weapons);
  });

  net.on('dryFire', () => audio.dryFire());

  net.on('fxShot', (f) => {
    const weapon = WEAPONS[f.w] || WEAPONS.vx9;
    const origin = new THREE.Vector3(f.o[0], f.o[1], f.o[2]);
    const dir = new THREE.Vector3(f.d[0], f.d[1], f.d[2]).normalize();
    const fighter = remotes.fighterAt(f.i);
    fighter?.flashMuzzle();
    const hit = raycastWorld(origin, dir, MAP.colliders, 130);
    const end = hit.t < 130 ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z) : origin.clone().addScaledVector(dir, 130);
    effects.tracer(origin.clone().addScaledVector(dir, 0.5), end, weapon.color);
    if (hit.box) {
      effects.impact(new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z), normalFromBoxHit(hit.box, hit.point), hit.box.mat, dir);
      audio.impact(hit.box.mat, hit.point);
    }
    audio.gunshot(weapon.id, origin);
    // near miss
    const toCam = camera.position.clone().sub(origin);
    const tProj = toCam.dot(dir);
    if (tProj > 1 && tProj < 90) {
      const closest = origin.clone().addScaledVector(dir, tProj);
      if (closest.distanceTo(camera.position) < 2.2) audio.whiz(origin, true);
    }
    const st = remotes.states.get(f.i);
    if (st) hud.addPing(st.x, st.z, 'shot');
  });

  net.on('chat', (m) => hud.addChat(m.name, m.text, m.kind));

  net.on('matchEnd', (m) => {
    state = 'ended';
    weapons.enabled = false;
    player.enabled = false;
    hud.showMatchEnd(m, net.selfId);
    hud.toggleScoreboard(false);
    matchEndAt = performance.now() + (m.nextIn || 9000);
    if (document.pointerLockElement) document.exitPointerLock();
    audio.roundStart();
  });

  net.on('matchStart', (m) => {
    hud.hideMatchEnd();
    matchEndAt = 0;
    hud.setRound(m.match.round);
    hud.setTarget(m.match.target);
    hud.toast('새 라운드 시작', 2000);
    if (state === 'ended') {
      state = 'playing';
      requestLock();
    }
    killStreak = 0;
  });
}

// ---------------------------------------------------------------------------
// Shooting
// ---------------------------------------------------------------------------
function randCone(dir, spread) {
  const up = Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up).normalize();
  const realUp = new THREE.Vector3().crossVectors(right, dir).normalize();
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * spread;
  return dir.clone()
    .addScaledVector(right, Math.cos(a) * r)
    .addScaledVector(realUp, Math.sin(a) * r)
    .normalize();
}

function performShot(weapon) {
  const eye = player.getEye();
  const center = new THREE.Vector3();
  camera.getWorldDirection(center);
  center.normalize();
  const targets = remotes.positions(net.selfId);
  const muzzle = weapons.getMuzzleWorldPosition();
  const pellets = weapon.pellets || 1;

  for (let i = 0; i < pellets; i++) {
    const dir = randCone(center, pellets > 1 ? weapon.spreadHip * 0.8 : weapons.spreadNow(player));
    const worldHit = raycastWorld(eye, dir, MAP.colliders, 160);
    const pHit = raycastPlayers(eye, dir, targets, Math.min(worldHit.t, 160), null);
    if (pHit) {
      const point = new THREE.Vector3(pHit.point.x, pHit.point.y, pHit.point.z);
      effects.bloodHit(point, dir, pHit.head);
      const f = remotes.fighterAt(pHit.id);
      f?.flashHit();
      effects.tracer(muzzle, point, weapon.color);
      audio.flesh(pHit.point);
    } else if (worldHit.box) {
      const point = new THREE.Vector3(worldHit.point.x, worldHit.point.y, worldHit.point.z);
      const normal = normalFromBoxHit(worldHit.box, worldHit.point);
      effects.impact(point, normal, worldHit.box.mat, dir);
      audio.impact(worldHit.box.mat, worldHit.point);
      effects.tracer(muzzle, point, weapon.color);
    } else {
      effects.tracer(muzzle, eye.clone().addScaledVector(dir, 120), weapon.color);
    }
  }

  effects.muzzleFlash(muzzle, center);
  effects.ejectShell(muzzle.clone().add(new THREE.Vector3(0.05, -0.02, 0)), center);

  net.shoot({
    o: [+eye.x.toFixed(2), +eye.y.toFixed(2), +eye.z.toFixed(2)],
    d: [+center.x.toFixed(3), +center.y.toFixed(3), +center.z.toFixed(3)],
    slot: weapons.slot,
  });
}

// ---------------------------------------------------------------------------
// Gameplay wiring
// ---------------------------------------------------------------------------
function wireGameplay() {
  weapons.onFireRay = (weapon) => performShot(weapon);
  weapons.onRecoil = (weapon) => {
    player.addRecoil(weapon.recoilV * 0.62, weapon.recoilH * 0.55);
    player.addShake(0.035 + weapon.recoilV * 1.5);
  };
  player.onShoot = (down) => {
    if (state !== 'playing' || !player.enabled) return;
    weapons.setTrigger(down);
  };
  player.onReload = () => {
    if (state !== 'playing') return;
    weapons.startReload(true);
    net.reload();
  };
  player.onSwitch = (slot) => {
    if (state !== 'playing' || !weapons) return;
    if (slot === weapons.slot) return;
    weapons.setSlot(slot);
    net.switchSlot(slot);
    audio.weaponSwitch();
  };
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
  if (touch && touch.active !== (state === 'playing')) touch.setActive(state === 'playing');
  lastTime = now;
  fpsSmooth = fpsSmooth * 0.94 + (1 / Math.max(0.001, dt)) * 0.06;

  if (state === 'menu') {
    updateMenuCamera(dt);
    world.update(dt);
    effects.update(dt);
    if (composer) {
      // hide viewmodel while in menu
      weapons.sway.visible = false;
      composer.render();
    }
    return;
  }

  if (!player || !weapons) return;

  if (state === 'playing' || state === 'paused' || state === 'ended') {
    if (state === 'playing') {
      player.adsFovTarget = weapons.adsFov;
      player.update(dt);
      weapons.enabled = player.enabled && player.alive && !chatOpen();
      weapons.sway.visible = weapons.enabled || state !== 'menu';
      weapons.update(dt, player, camera);
      if (weaponReady) {
        hud.setAmmo(weapons);
        const spreadPx = weapons.crosshairSpreadPx(camera, player);
        hud.setCrosshair(spreadPx, player.adsK > 0.5);
        if (weapons.reloading) {
          const k = (performance.now() - weapons.reloadStart) / (weapons.weapon.reloadTime * 1000);
          hud.reloadProgress(k);
        }
      }
      // net input
      inputTimer += dt;
      if (inputTimer >= 1 / 20) {
        inputTimer = 0;
        if (player.enabled && player.alive) {
          net.input({ ...player.netState(), ping: Math.round(net.ping) });
        } else if (player.alive) {
          net.input({ pos: [+player.pos.x.toFixed(2), +player.pos.y.toFixed(2), +player.pos.z.toFixed(2)], yaw: player.yaw, pitch: player.pitch, c: false, m: false, ping: Math.round(net.ping) });
        }
      }
      if (deathAt > 0) {
        const remain = (respawnInMs - (performance.now() - deathAt)) / 1000;
        hud.setRespawnCount(remain);
      }
      hud.tickDamage(dt);
      hud.drawRadar({ yaw: player.yaw, pos: player.pos }, dt);
      audio.setListener(player.pos, player.yaw);
    } else if (state === 'paused') {
      hud.tickDamage(dt);
      if (composer) composer.render();
      return;
    } else if (state === 'ended') {
      const remain = (matchEndAt - performance.now()) / 1000;
      hud.setNextRound(remain);
    }

    effects.update(dt);
    remotes.update(dt);
    remotes.prune();
    world.update(dt);
    const hint = $('pointer-hint');
    if (state === 'playing' && player.alive && !document.pointerLockElement && !chatOpen()) {
      hint.textContent = '화면을 클릭하여 전투 재개';
      hint.classList.remove('hidden');
    } else if (document.pointerLockElement || state !== 'playing') {
      hint.classList.add('hidden');
    }
    if (state === 'ended' && composer) {
      composer.render();
      return;
    }
    if (composer) composer.render();
    else renderer.render(scene, camera);
    hud.setFps(fpsSmooth, netRef?.ping ?? 0);
  }
}

// ---------------------------------------------------------------------------
// Audio init bell (first gesture anywhere)
// ---------------------------------------------------------------------------
document.addEventListener('pointerdown', () => audio.init(), { once: true });
document.addEventListener('keydown', () => audio.init(), { once: true });

boot().catch((err) => {
  console.error(err);
  $('load-text').textContent = '초기화 실패: ' + err.message;
  $('load-text').style.color = '#ff8f80';
});

// expose for debugging in devtools
window.IRONVEIL = {
  get state() { return state; },
  get player() { return player; },
  get weapons() { return weapons; },
  get hud() { return hud; },
  get remotes() { return remotes; },
  net: netRef, scene, camera, renderer,
  settings,
  get touch() { return touch; },
  get effects() { return effects; },
  get net() { return net; },
  get world() { return world; },
  audio,
  fireTest(n = 1) {
    for (let i = 0; i < n; i++) {
      if (weapons) weapons.tryFire(performance.now());
    }
  },
  enableForTest() {
    if (!player) return;
    player.enabled = true;
    weapons.enabled = true;
  },
};
