// Fully synthesized audio: gunfire, impacts, reloads, footsteps, ambience.
// No external sound files — every sound is generated with WebAudio.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volume = 0.75;
    this.muted = false;
    this.listenerPos = { x: 0, y: 0, z: 0 };
    this.listenerYaw = 0;
    this.noise = null;
    this.noiseShort = null;
    this.ambientStarted = false;
    this.lastStep = 0;
    this.profile = AudioEngine.profiles;
  }

  static profiles = {
    vx9: { body: 132, dur: 0.30, crack: 3400, punch: 0.9, tail: 0.55, gain: 0.85 },
    k7: { body: 168, dur: 0.22, crack: 4200, punch: 0.6, tail: 0.4, gain: 0.7 },
    sg12: { body: 88, dur: 0.5, crack: 2400, punch: 1.35, tail: 0.95, gain: 1.05 },
    p19: { body: 152, dur: 0.26, crack: 3800, punch: 0.8, tail: 0.45, gain: 0.8 },
  };

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 22;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.22;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    // reverb bus
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(1.5, 2.6);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.34;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    // sfx bus
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.85;
    this.sfx.connect(this.master);
    this.sfx.connect(this.reverb);

    // ambient bus
    this.amb = ctx.createGain();
    this.amb.gain.value = 0.32;
    this.amb.connect(this.master);

    this.noise = this.makeNoise(2.0);
    this.noiseShort = this.makeNoise(0.4);
    this.ready = true;
    this.startAmbience();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = this.muted ? 0 : v;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  setListener(pos, yaw) {
    this.listenerPos = pos;
    this.listenerYaw = yaw;
  }

  // -------------------------------------------------------------------------
  makeImpulse(duration = 1.4, decay = 2.4) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * 0.7;
      }
    }
    return buf;
  }

  makeNoise(duration = 1) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  spatial(pos, maxDist = 60) {
    if (!pos) return { gain: 1, pan: 0, dist: 0 };
    const dx = pos.x - this.listenerPos.x;
    const dy = pos.y - this.listenerPos.y;
    const dz = pos.z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const rightX = Math.cos(this.listenerYaw);
    const rightZ = -Math.sin(this.listenerYaw);
    const pan = dist > 0.5 ? Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / dist)) : 0;
    const gain = 1 / (1 + Math.pow(dist / 9, 1.35));
    return { gain: Math.max(0.02, gain), pan: pan * 0.85, dist, atten: Math.max(0.2, Math.min(1, 1 - dist / maxDist)) };
  }

  nodeChain(gainValue = 1, pan = 0, useReverb = true) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = gainValue;
    let out = g;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      out = p;
    }
    out.connect(this.sfx);
    if (useReverb && this.reverbSend) out.connect(this.reverbSend);
    return g;
  }

  env(param, t0, attack, hold, release, peak = 1) {
    param.setValueAtTime(0.0001, t0);
    param.exponentialRampToValueAtTime(Math.max(0.0001, peak), t0 + attack);
    param.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.7), t0 + attack + hold);
    param.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  noiseSource(duration, rate = 1, offset = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(this.ctx.currentTime + offset, Math.random() * 1.2, duration + 0.05);
    return src;
  }

  // -------------------------------------------------------------------------
  gunshot(weaponId = 'vx9', pos = null, local = false) {
    if (!this.ready) return;
    const p = this.profile[weaponId] || this.profile.vx9;
    const sp = this.spatial(pos, 70);
    const t0 = this.ctx.currentTime + 0.001;
    const vol = (local ? 0.9 : 0.75) * p.gain * (local ? 1 : sp.gain);

    const out = this.nodeChain(vol, sp.pan, true);
    // lowpass by distance for far shots
    const distLP = this.ctx.createBiquadFilter();
    distLP.type = 'lowpass';
    distLP.frequency.value = local ? 12000 : Math.max(700, 9000 - sp.dist * 110);
    out.disconnect();
    out.connect(distLP);
    distLP.connect(this.sfx);
    distLP.connect(this.reverb);

    // 1. noise crack
    const crack = this.ctx.createBiquadFilter();
    crack.type = 'bandpass';
    crack.frequency.value = p.crack;
    crack.Q.value = 0.9;
    const crackGain = this.ctx.createGain();
    this.env(crackGain.gain, t0, 0.002, 0.01, p.dur * 0.5, 0.85);
    const n1 = this.noiseSource(p.dur, 0.8 + Math.random() * 0.4);
    n1.connect(crack);
    crack.connect(crackGain);
    crackGain.connect(out);

    // 2. body thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(p.body, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(28, p.body * 0.28), t0 + p.dur * 0.8);
    const bodyGain = this.ctx.createGain();
    this.env(bodyGain.gain, t0, 0.004, 0.02, p.dur * 0.85, 0.9 * p.punch);
    osc.connect(bodyGain);
    bodyGain.connect(out);
    osc.start(t0);
    osc.stop(t0 + p.dur + 0.1);

    // 3. bright snap
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1700;
    const snapGain = this.ctx.createGain();
    this.env(snapGain.gain, t0, 0.001, 0.004, 0.06, 0.5);
    const n2 = this.noiseSource(0.1, 1.1);
    n2.connect(hp);
    hp.connect(snapGain);
    snapGain.connect(out);

    // 4. tail / room
    const tailLP = this.ctx.createBiquadFilter();
    tailLP.type = 'lowpass';
    tailLP.frequency.setValueAtTime(1800, t0);
    tailLP.frequency.exponentialRampToValueAtTime(380, t0 + p.dur * 2.2);
    const tailGain = this.ctx.createGain();
    this.env(tailGain.gain, t0 + 0.01, 0.02, 0.05, p.dur * 1.6, 0.5 * p.tail);
    const n3 = this.noiseSource(p.dur * 2, 0.6);
    n3.connect(tailLP);
    tailLP.connect(tailGain);
    tailGain.connect(out);

    if (local) this.addClick(t0, 0.02, 0.18);
  }

  addClick(t0, dur = 0.02, gain = 0.2, freq = 2600) {
    if (!this.ready) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g.gain, t0, 0.001, 0.002, dur, gain);
    osc.connect(g);
    g.connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  hitmarker() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.addClick(t, 0.018, 0.35, 1750);
    this.addClick(t + 0.028, 0.014, 0.22, 2400);
  }

  headshot() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (const [i, f] of [1040, 1560, 2080].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      this.env(g.gain, t + i * 0.045, 0.004, 0.02, 0.18, 0.22);
      osc.connect(g);
      g.connect(this.sfx);
      g.connect(this.reverb);
      osc.start(t + i * 0.045);
      osc.stop(t + i * 0.045 + 0.3);
    }
  }

  killConfirm() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.005, 0.03, 0.3, 0.5);
    osc.connect(g);
    g.connect(this.sfx);
    g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + 0.4);
    this.addClick(t + 0.02, 0.05, 0.18, 900);
  }

  dryFire() {
    this.addClick(this.ctx.currentTime, 0.03, 0.25, 1100);
  }

  reload(kind = 'start') {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (kind === 'start') {
      this.addClick(t, 0.02, 0.18, 1800);
      this.addClick(t + 0.12, 0.02, 0.12, 900);
    } else if (kind === 'magout') {
      this.addClick(t, 0.03, 0.22, 620);
      this.noiseTick(t, 0.05, 0.12, 1400);
    } else if (kind === 'magin') {
      this.addClick(t, 0.04, 0.3, 480);
      this.noiseTick(t + 0.02, 0.06, 0.14, 900);
    } else if (kind === 'end') {
      this.addClick(t, 0.025, 0.3, 2200);
      this.addClick(t + 0.06, 0.02, 0.2, 1500);
    }
  }

  noiseTick(t, dur, gain, freq) {
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.002, 0.005, dur, gain);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseShort;
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random() * 0.2, dur + 0.05);
  }

  weaponSwitch() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.addClick(t, 0.015, 0.12, 2400);
    this.addClick(t + 0.08, 0.02, 0.1, 1400);
  }

  footstep(local = true, sprint = false) {
    if (!this.ready) return;
    const now = performance.now();
    if (local && now - this.lastStep < 220) return;
    this.lastStep = now;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    const vol = local ? (sprint ? 0.22 : 0.14) : 0.09;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620 + Math.random() * 300;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseShort;
    n.playbackRate.value = 0.7 + Math.random() * 0.4;
    this.env(g.gain, t, 0.004, 0.01, 0.085, vol);
    n.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random() * 0.2, 0.12);
    // gear rattle
    if (Math.random() < 0.5) this.noiseTick(t + 0.02, 0.03, 0.035, 2600);
  }

  land(local = true) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(50, t + 0.12);
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.003, 0.02, 0.14, local ? 0.32 : 0.12);
    osc.connect(g);
    g.connect(this.sfx);
    osc.start(t);
    osc.stop(t + 0.25);
    this.noiseTick(t, 0.08, local ? 0.16 : 0.06, 500);
  }

  whiz(pos, local = false) {
    if (!this.ready) return;
    const sp = local ? { gain: 1, pan: 0 } : this.spatial(pos, 30);
    const t = this.ctx.currentTime;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.5;
    bp.frequency.setValueAtTime(3600, t);
    bp.frequency.exponentialRampToValueAtTime(600, t + 0.24);
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.005, 0.03, 0.2, (local ? 0.32 : 0.45) * sp.gain);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseShort;
    n.loop = true;
    n.connect(bp);
    bp.connect(g);
    let out = g;
    if (sp.pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = sp.pan;
      g.connect(p);
      out = p;
    }
    out.connect(this.sfx);
    n.start(t, Math.random() * 0.2, 0.3);
  }

  impact(kind = 'concrete', pos = null) {
    if (!this.ready) return;
    const sp = this.spatial(pos, 40);
    if (sp.gain < 0.08) return;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const metal = kind === 'metal' || String(kind).startsWith('container') || kind === 'barrier';
    bp.type = 'bandpass';
    bp.frequency.value = metal ? 2800 + Math.random() * 1400 : 900 + Math.random() * 500;
    bp.Q.value = metal ? 4 : 1;
    this.env(g.gain, t, 0.001, 0.005, metal ? 0.13 : 0.09, (metal ? 0.21 : 0.16) * sp.gain);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseShort;
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random() * 0.2, 0.2);
    if (metal) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 1400 + Math.random() * 900;
      const og = this.ctx.createGain();
      this.env(og.gain, t, 0.001, 0.005, 0.18, 0.06 * sp.gain);
      osc.connect(og);
      og.connect(this.sfx);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  flesh(pos = null) {
    if (!this.ready) return;
    const sp = this.spatial(pos, 30);
    const t = this.ctx.currentTime;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.001, 0.01, 0.1, 0.35 * Math.max(0.2, sp.gain));
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseShort;
    n.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random() * 0.2, 0.15);
  }

  hurt(head = false) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(head ? 90 : 130, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.22);
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.002, 0.03, 0.25, head ? 0.65 : 0.4);
    osc.connect(g);
    g.connect(this.sfx);
    osc.start(t);
    osc.stop(t + 0.4);
    this.noiseTick(t, 0.12, head ? 0.2 : 0.12, 700);
    if (head) this.addClick(t + 0.05, 0.25, 0.12, 320);
  }

  died() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 1.2);
    const g = this.ctx.createGain();
    this.env(g.gain, t, 0.01, 0.2, 1.1, 0.55);
    osc.connect(g);
    g.connect(this.sfx);
    g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + 1.5);
  }

  spawn() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(330 + i * 220, t);
      osc.frequency.exponentialRampToValueAtTime(700 + i * 300, t + 0.35);
      const g = this.ctx.createGain();
      this.env(g.gain, t + i * 0.05, 0.02, 0.08, 0.3, 0.1);
      osc.connect(g);
      g.connect(this.sfx);
      osc.start(t + i * 0.05);
      osc.stop(t + i * 0.05 + 0.5);
    }
  }

  uiClick() {
    if (!this.ready) return;
    this.addClick(this.ctx.currentTime, 0.015, 0.09, 1900);
  }

  uiHover() {
    if (!this.ready) return;
    this.addClick(this.ctx.currentTime, 0.008, 0.035, 3000);
  }

  roundStart() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [0, 0.18, 0.36].forEach((d, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = [440, 660, 880][i];
      const g = this.ctx.createGain();
      this.env(g.gain, t + d, 0.005, 0.05, 0.22, 0.18);
      osc.connect(g);
      g.connect(this.sfx);
      g.connect(this.reverb);
      osc.start(t + d);
      osc.stop(t + d + 0.35);
    });
  }

  startAmbience() {
    if (!this.ready || this.ambientStarted) return;
    this.ambientStarted = true;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    // low industrial hum
    const humGain = ctx.createGain();
    humGain.gain.value = 0.04;
    humGain.connect(this.amb);
    for (const f of [48, 55, 96]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      o.connect(lp);
      lp.connect(humGain);
      o.start(t);
    }

    // wind
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    bp.Q.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 0.03;
    wind.connect(bp);
    bp.connect(wg);
    wg.connect(this.amb);
    wind.start(t);

    // slow LFO on wind
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain);
    lfoGain.connect(wg.gain);
    lfo.start(t);

    // occasional distant metal clang / drip
    const schedule = () => {
      if (!this.ready) return;
      const delay = 4000 + Math.random() * 9000;
      setTimeout(() => {
        if (!this.ready) return;
        const now = ctx.currentTime;
        if (Math.random() < 0.55) {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.value = 600 + Math.random() * 900;
          const g = ctx.createGain();
          this.env(g.gain, now, 0.005, 0.02, 0.7, 0.035);
          osc.connect(g);
          g.connect(this.amb);
          g.connect(this.reverb);
          osc.start(now);
          osc.stop(now + 1);
        } else {
          const n = ctx.createBufferSource();
          n.buffer = this.noiseShort;
          const bpf = ctx.createBiquadFilter();
          bpf.type = 'bandpass';
          bpf.frequency.value = 1500;
          const g = ctx.createGain();
          this.env(g.gain, now, 0.002, 0.01, 0.2, 0.05);
          n.connect(bpf);
          bpf.connect(g);
          g.connect(this.amb);
          n.start(now, Math.random() * 0.2, 0.3);
        }
        schedule();
      }, delay);
    };
    schedule();
  }
}

export const audio = new AudioEngine();
