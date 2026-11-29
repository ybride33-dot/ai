// Touch controls for phones / tablets.
// Left thumb: virtual stick (move). Right thumb: drag anywhere to look.
// Buttons: fire (hold), ADS (toggle), reload, jump, crouch (toggle), swap, pause.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class TouchControls {
  static supported() {
    try {
      return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
        || (navigator.maxTouchPoints || 0) > 0;
    } catch {
      return false;
    }
  }

  constructor({ getPlayer, onPause } = {}) {
    this.getPlayer = getPlayer || (() => null);
    this.onPause = onPause || (() => {});
    this.root = null;
    this.active = false;
    this.stickId = null;
    this.lookId = null;
    this.stickCenter = { x: 0, y: 0 };
    this.stickRadius = 62;
    this.lookLast = { x: 0, y: 0 };
    this.adsOn = false;
    this.crouchOn = false;

    this._onStickDown = this._onStickDown.bind(this);
    this._onStickMove = this._onStickMove.bind(this);
    this._onStickUp = this._onStickUp.bind(this);
    this._onLookDown = this._onLookDown.bind(this);
    this._onLookMove = this._onLookMove.bind(this);
    this._onLookUp = this._onLookUp.bind(this);
  }

  /* ---------------------------------------------------------------- mount */
  mount() {
    if (this.root) return this.root;
    const prev = document.getElementById('touch-ui');
    if (prev) prev.remove();

    const root = document.createElement('div');
    root.id = 'touch-ui';
    root.className = 'tc-hidden';
    root.innerHTML = `
      <div class="tc-look" data-role="look"></div>
      <div class="tc-stick" data-role="stick"><i class="tc-knob"></i></div>
      <div class="tc-cluster">
        <button class="tc-btn tc-small" data-act="swap">무기</button>
        <button class="tc-btn tc-small" data-act="reload">재장전</button>
        <button class="tc-btn tc-small" data-act="crouch">앉기</button>
        <button class="tc-btn tc-small" data-act="jump">점프</button>
        <button class="tc-btn tc-mid" data-act="ads">조준</button>
        <button class="tc-btn tc-fire" data-act="fire">발사</button>
      </div>
      <button class="tc-btn tc-pause" data-act="pause">❚❚</button>
      <div class="tc-rotate">가로로 돌려 주세요</div>
    `;
    document.body.appendChild(root);
    this.root = root;

    const stick = root.querySelector('[data-role="stick"]');
    stick.addEventListener('pointerdown', this._onStickDown);
    stick.addEventListener('pointermove', this._onStickMove);
    stick.addEventListener('pointerup', this._onStickUp);
    stick.addEventListener('pointercancel', this._onStickUp);

    const look = root.querySelector('[data-role="look"]');
    look.addEventListener('pointerdown', this._onLookDown);
    look.addEventListener('pointermove', this._onLookMove);
    look.addEventListener('pointerup', this._onLookUp);
    look.addEventListener('pointercancel', this._onLookUp);

    root.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._press(btn.dataset.act, true, btn);
      });
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._press(btn.dataset.act, false, btn);
      });
      btn.addEventListener('pointercancel', () => this._press(btn.dataset.act, false, btn));
      btn.addEventListener('pointerleave', () => this._press(btn.dataset.act, false, btn));
    });

    document.body.classList.add('touch-mode');
    return root;
  }

  /* -------------------------------------------------------------- public */
  setActive(on) {
    if (!this.root) this.mount();
    this.active = !!on;
    this.root.classList.toggle('tc-hidden', !this.active);
    document.body.classList.toggle('touch-playing', this.active);
    if (!this.active) this.releaseAll();
  }

  releaseAll() {
    const p = this.getPlayer();
    if (p) {
      p.setTouchMove(0, 0);
      p.setTouchSprint(false);
      p.setFire(false);
      p.setAds(false);
    }
    this.adsOn = false;
    this.crouchOn = false;
    this.stickId = null;
    this.lookId = null;
    const stick = this.root?.querySelector('[data-role="stick"]');
    const knob = this.root?.querySelector('.tc-knob');
    if (stick) stick.classList.remove('tc-engaged');
    if (knob) knob.style.transform = 'translate(-50%, -50%)';
    this.root?.querySelectorAll('.tc-btn').forEach((b) => b.classList.remove('tc-on'));
  }

  async requestFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch { /* user gesture refused — fine */ }
    try {
      const so = screen.orientation;
      if (so && so.lock) await so.lock('landscape');
    } catch { /* iOS & desktop ignore this */ }
  }

  /* --------------------------------------------------------------- stick */
  _onStickDown(e) {
    if (!this.active) return;
    e.preventDefault();
    this.stickId = e.pointerId;
    this.root.querySelector('[data-role="stick"]').setPointerCapture(e.pointerId);
    this.root.querySelector('[data-role="stick"]').classList.add('tc-engaged');
    const r = this.root.querySelector('[data-role="stick"]').getBoundingClientRect();
    this.stickCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    this.stickRadius = r.width * 0.44;
    this._applyStick(e.clientX, e.clientY);
  }

  _onStickMove(e) {
    if (!this.active || e.pointerId !== this.stickId) return;
    e.preventDefault();
    this._applyStick(e.clientX, e.clientY);
  }

  _onStickUp(e) {
    if (e.pointerId !== this.stickId) return;
    this.stickId = null;
    const p = this.getPlayer();
    p?.setTouchMove(0, 0);
    p?.setTouchSprint(false);
    const stick = this.root?.querySelector('[data-role="stick"]');
    const knob = this.root?.querySelector('.tc-knob');
    stick?.classList.remove('tc-engaged');
    if (knob) knob.style.transform = 'translate(-50%, -50%)';
  }

  _applyStick(cx, cy) {
    const dx = cx - this.stickCenter.x;
    const dy = cy - this.stickCenter.y;
    const len = Math.hypot(dx, dy) || 1;
    const max = this.stickRadius;
    const k = Math.min(1, len / max);
    const nx = (dx / len) * k;
    const ny = (dy / len) * k;
    const knob = this.root?.querySelector('.tc-knob');
    if (knob) knob.style.transform = `translate(calc(-50% + ${(dx / len) * Math.min(len, max)}px), calc(-50% + ${(dy / len) * Math.min(len, max)}px))`;
    const p = this.getPlayer();
    if (!p) return;
    const dead = 0.14;
    const fwd = k < dead ? 0 : -ny;
    const str = k < dead ? 0 : nx;
    p.setTouchMove(fwd, str);
    p.setTouchSprint(fwd > 0.72);
  }

  /* ---------------------------------------------------------------- look */
  _onLookDown(e) {
    if (!this.active) return;
    e.preventDefault();
    this.lookId = e.pointerId;
    this.lookLast = { x: e.clientX, y: e.clientY };
    try { this.root.querySelector('[data-role="look"]').setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  _onLookMove(e) {
    if (!this.active || e.pointerId !== this.lookId) return;
    const dx = e.clientX - this.lookLast.x;
    const dy = e.clientY - this.lookLast.y;
    this.lookLast = { x: e.clientX, y: e.clientY };
    if (Math.abs(dx) > 90 || Math.abs(dy) > 90) return; // ignore teleports
    this.getPlayer()?.lookBy(dx, dy);
  }

  _onLookUp(e) {
    if (e.pointerId === this.lookId) this.lookId = null;
  }

  /* ------------------------------------------------------------- buttons */
  _press(act, down, btn) {
    const p = this.getPlayer();
    if (act !== 'pause' && (!this.active || !p)) return;
    switch (act) {
      case 'fire':
        p.setFire(down);
        btn?.classList.toggle('tc-on', down);
        break;
      case 'ads':
        if (!down) {
          this.adsOn = !this.adsOn;
          p.setAds(this.adsOn);
          btn?.classList.toggle('tc-on', this.adsOn);
          if (this.adsOn) p.setFire(false);
        }
        break;
      case 'reload':
        if (!down) { p.onReload?.(); btn?.classList.add('tc-flash'); setTimeout(() => btn?.classList.remove('tc-flash'), 180); }
        break;
      case 'jump':
        if (!down) { if (p.enabled && p.grounded) p.wantJump = true; }
        break;
      case 'crouch':
        if (!down) {
          this.crouchOn = !this.crouchOn;
          p.setCrouch(this.crouchOn);
          btn?.classList.toggle('tc-on', this.crouchOn);
        }
        break;
      case 'swap':
        if (!down) { p.onSwitch?.(p.currentSlot === 1 ? 2 : 1); }
        break;
      case 'pause':
        if (!down) this.onPause();
        break;
      default:
        break;
    }
  }
}

export const touchSupported = () => TouchControls.supported();
export const clampStick = clamp;
