// Remote fighters: procedural soldiers, interpolation, walk/aim/death animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { nameplateTexture, TEX } from './textures.js';

const ACCENTS = [0x35d8ff, 0xff7a2e, 0x8cff9a, 0xffcf3f, 0xc07dff, 0xff5c8a];

const SUIT = new THREE.MeshStandardMaterial({ color: 0x232a32, roughness: 0.78, metalness: 0.22 });
const VEST = new THREE.MeshStandardMaterial({ color: 0x2e3742, roughness: 0.62, metalness: 0.3 });
const GEAR = new THREE.MeshStandardMaterial({ color: 0x161b21, roughness: 0.5, metalness: 0.55 });
const METAL = new THREE.MeshStandardMaterial({ color: 0x4a5560, roughness: 0.34, metalness: 0.95 });
const VISOR = new THREE.MeshStandardMaterial({
  color: 0x0a1418, emissive: 0x35d8ff, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.9,
});
const GLOW = new THREE.MeshBasicMaterial({ color: 0x35d8ff, toneMapped: false });

function capsule(radius, length, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 10), mat);
  m.castShadow = true;
  return m;
}

function box(w, h, d, mat, r = 0.03) {
  const g = new RoundedBoxGeometry(w, h, d, 3, r);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

class FighterModel {
  constructor(accent = 0x35d8ff) {
    this.group = new THREE.Group();
    this.accentColor = accent;
    this.accentMat = new THREE.MeshStandardMaterial({
      color: accent, emissive: accent, emissiveIntensity: 0.45, roughness: 0.45, metalness: 0.4,
    });
    this.suit = SUIT.clone();
    this.vest = VEST.clone();
    this.visor = VISOR.clone();
    this.visor.emissive = new THREE.Color(accent);
    this.visor.emissiveIntensity = 1.4;
    this.build();
    this.walkPhase = 0;
    this.deathT = 0;
    this.hitT = 0;
  }

  build() {
    const g = this.group;

    // hips
    this.hips = new THREE.Group();
    this.hips.position.y = 0.94;
    g.add(this.hips);

    // torso
    this.torso = new THREE.Group();
    this.hips.add(this.torso);
    const chest = box(0.46, 0.56, 0.28, this.suit, 0.06);
    chest.position.y = 0.28;
    this.torso.add(chest);
    const plate = box(0.4, 0.36, 0.12, this.vest, 0.04);
    plate.position.set(0, 0.3, -0.16);
    this.torso.add(plate);
    const belt = box(0.44, 0.1, 0.3, GEAR, 0.02);
    belt.position.y = 0.03;
    this.torso.add(belt);
    // accent stripe
    const stripe = box(0.09, 0.24, 0.03, this.accentMat, 0.01);
    stripe.position.set(-0.13, 0.32, -0.225);
    this.torso.add(stripe);
    // backpack
    const pack = box(0.32, 0.34, 0.16, GEAR, 0.03);
    pack.position.set(0, 0.3, 0.2);
    this.torso.add(pack);
    const packLamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), GLOW);
    packLamp.position.set(0.1, 0.4, 0.285);
    packLamp.material = new THREE.MeshBasicMaterial({ color: this.accentColor, toneMapped: false });
    this.torso.add(packLamp);

    // neck + head
    this.head = new THREE.Group();
    this.head.position.set(0, 0.62, 0);
    this.torso.add(this.head);
    const neck = capsule(0.055, 0.06, GEAR);
    neck.position.y = -0.03;
    this.head.add(neck);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), this.suit);
    skull.scale.set(1, 1.12, 1.05);
    skull.castShadow = true;
    this.head.add(skull);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), this.vest);
    helmet.position.y = 0.02;
    helmet.castShadow = true;
    this.head.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 8, -0.9, 1.8, 1.05, 0.55), this.visor);
    visor.position.set(0, 0.0, -0.03);
    this.head.add(visor);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4), METAL);
    antenna.position.set(0.09, 0.14, 0.02);
    antenna.rotation.z = -0.28;
    this.head.add(antenna);

    // shoulders + arms in an aiming pose
    this.armR = this.makeArm(1);
    this.armL = this.makeArm(-1);
    this.torso.add(this.armR, this.armL);

    // legs
    this.legR = this.makeLeg(1);
    this.legL = this.makeLeg(-1);
    this.hips.add(this.legR, this.legL);

    // weapon prop
    this.gun = this.makeGun();
    this.torso.add(this.gun);

    // nameplate
    this.tagCanvas = document.createElement('canvas');
    this.tagCanvas.width = 512;
    this.tagCanvas.height = 128;
    this.tagTex = new THREE.CanvasTexture(this.tagCanvas);
    this.tagTex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tagTex, transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
    }));
    this.tag.scale.set(1.5, 0.375, 1);
    this.tag.position.y = 2.24;
    g.add(this.tag);

    // spawn shield
    this.shield = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.45, 1.0, 6, 16),
      new THREE.MeshBasicMaterial({
        color: 0x35d8ff, transparent: true, opacity: 0.13,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    this.shield.position.y = 0.95;
    this.shield.visible = false;
    g.add(this.shield);

    // gun muzzle flash glow
    this.muzzle = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.flash(), color: 0xffd08a, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, opacity: 0, toneMapped: false,
    }));
    this.muzzle.scale.setScalar(0.45);
    this.muzzle.position.set(0.16, 1.28, -0.55);
    this.torso.add(this.muzzle);
    this.muzzleLife = 0;
    this.torso.add(this.muzzle);
  }

  makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.29, 0.5, 0);
    const upper = capsule(0.062, 0.2, this.suit);
    upper.position.y = -0.11;
    pivot.add(upper);
    const fore = new THREE.Group();
    fore.position.y = -0.26;
    pivot.add(fore);
    const forearm = capsule(0.058, 0.2, this.suit);
    forearm.position.y = -0.1;
    fore.add(forearm);
    const glove = box(0.075, 0.11, 0.09, GEAR, 0.02);
    glove.position.y = -0.24;
    fore.add(glove);
    const pad = box(0.085, 0.1, 0.07, this.accentMat, 0.02);
    pad.position.set(side * 0.055, -0.05, 0);
    fore.add(pad);
    if (side > 0) {
      pivot.rotation.set(-1.15, 0, -0.18);
      fore.rotation.x = -1.05;
    } else {
      pivot.rotation.set(-1.35, 0.3, 0.42);
      fore.rotation.x = -1.15;
    }
    return pivot;
  }

  makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.13, 0.02, 0);
    const thigh = capsule(0.085, 0.3, this.suit);
    thigh.position.y = -0.17;
    pivot.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.36;
    pivot.add(knee);
    const shin = capsule(0.075, 0.3, this.suit);
    shin.position.y = -0.16;
    knee.add(shin);
    const kneepad = box(0.14, 0.12, 0.1, GEAR, 0.025);
    kneepad.position.set(0, 0.02, -0.07);
    knee.add(kneepad);
    const boot = box(0.13, 0.1, 0.25, GEAR, 0.025);
    boot.position.set(0, -0.35, -0.04);
    knee.add(boot);
    const stripe = box(0.02, 0.14, 0.02, this.accentMat, 0.005);
    stripe.position.set(side * 0.09, -0.15, 0);
    pivot.add(stripe);
    return pivot;
  }

  makeGun() {
    const g = new THREE.Group();
    g.position.set(0.16, 0.28, -0.3);
    g.rotation.y = 0.06;
    const body = box(0.06, 0.075, 0.5, METAL, 0.012);
    g.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.24, 6), GEAR);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.012, -0.35);
    g.add(barrel);
    const mag = box(0.045, 0.13, 0.08, GEAR, 0.01);
    mag.position.set(0, -0.1, -0.03);
    mag.rotation.x = 0.12;
    g.add(mag);
    const stock = box(0.05, 0.07, 0.14, GEAR, 0.01);
    stock.position.set(0, 0.005, 0.3);
    g.add(stock);
    const sight = box(0.03, 0.04, 0.09, GEAR, 0.008);
    sight.position.set(0, 0.07, -0.02);
    g.add(sight);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), this.accentMat);
    dot.position.set(0, 0.085, -0.06);
    g.add(dot);
    return g;
  }

  setName(name) {
    this.name = name;
    const ctx = this.tagCanvas.getContext('2d');
    this.ctx = ctx;
    this.drawTag(100);
  }

  drawTag(hp) {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.tagCanvas.width, h = this.tagCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.font = 'bold 42px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.95)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffb3a0';
    ctx.fillText((this.name || '').slice(0, 12), w / 2, 48);
    ctx.shadowBlur = 0;
    // hp bar
    const bw = 220, bh = 10;
    const bx = (w - bw) / 2, by = 66;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    const k = Math.max(0, Math.min(1, hp / 100));
    const col = k > 0.55 ? '#68e6a0' : k > 0.28 ? '#ffce55' : '#ff5b4a';
    ctx.fillStyle = col;
    ctx.fillRect(bx, by, bw * k, bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    this.tagTex.needsUpdate = true;
    this.lastHp = hp;
  }

  flashHit() {
    this.hitT = 0.12;
    this.suit.emissive = new THREE.Color(0xff3b2a);
    this.suit.emissiveIntensity = 0.9;
  }

  flashMuzzle() {
    this.muzzleLife = 0.055;
    this.muzzle.material.opacity = 1;
    this.muzzle.material.rotation = Math.random() * Math.PI;
    this.muzzle.scale.setScalar(0.35 + Math.random() * 0.3);
  }

  update(dt, st, cameraPos) {
    // death / alive
    if (!st.alive) {
      this.deathT = Math.min(1, this.deathT + dt * 3.4);
      const k = this.deathT;
      this.hips.rotation.x = -k * Math.PI * 0.48;
      this.hips.position.y = 0.94 - k * 0.55;
      this.tag.visible = false;
      this.shield.visible = false;
      return;
    } else if (this.deathT > 0) {
      this.deathT = Math.max(0, this.deathT - dt * 6);
      this.hips.rotation.x = -this.deathT * Math.PI * 0.48;
      this.hips.position.y = 0.94 - this.deathT * 0.55;
    }

    this.group.position.set(st.x, st.y, st.z);
    this.group.rotation.y = st.yaw; // model authored facing -Z (same convention as aim yaw)
    this.hips.rotation.y = 0;

    // aim pitch tilts the torso a little and the head more
    const pitch = Math.max(-0.9, Math.min(0.9, st.pitch));
    this.torso.rotation.x = pitch * 0.35;
    this.head.rotation.x = pitch * 0.55;

    // crouch
    const crouch = st.crouch ? 1 : 0;
    this.crouchK = (this.crouchK ?? 0) + (crouch - (this.crouchK ?? 0)) * Math.min(1, dt * 12);
    this.hips.position.y = 0.94 - this.crouchK * 0.34 - (this.deathT > 0 ? this.deathT * 0.55 : 0);
    this.legR.rotation.x = this.crouchK * 0.75;
    this.legL.rotation.x = this.crouchK * 0.75;
    this.legR.position.z = this.crouchK * 0.04;
    this.legL.position.z = this.crouchK * 0.04;

    // walking
    const speed = st.speed ?? (st.moving ? 4 : 0);
    this.walkPhase += dt * (2 + speed * 1.5);
    const swing = st.moving ? Math.min(0.75, 0.22 + speed * 0.09) : 0;
    if (this.crouchK < 0.5) {
      this.legR.rotation.x = Math.sin(this.walkPhase) * swing;
      this.legL.rotation.x = -Math.sin(this.walkPhase) * swing;
      this.legR.userData = null;
    }
    // arms sway with movement
    this.armR.rotation.z = -0.18 + Math.sin(this.walkPhase * 0.5) * 0.03;
    this.armL.rotation.z = 0.42 + Math.sin(this.walkPhase * 0.5 + 1) * 0.03;

    // muzzle flash decay
    if (this.muzzleLife > 0) {
      this.muzzleLife -= dt;
      this.muzzle.material.opacity = Math.max(0, this.muzzleLife / 0.055);
    }

    // hit flash
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) {
        this.suit.emissive = new THREE.Color(0x000000);
        this.suit.emissiveIntensity = 0;
      }
    }

    // shield
    this.shield.visible = !!st.spawnProtect;
    if (this.shield.visible) {
      const t = performance.now() * 0.003;
      this.shield.material.opacity = 0.1 + Math.sin(t) * 0.05;
      this.shield.rotation.y = t * 0.3;
    }

    // tag distance/scale
    const dist = cameraPos ? this.group.position.distanceTo(cameraPos) : 10;
    this.tag.visible = dist < 46;
    if (this.tag.visible) {
      this.tag.material.opacity = Math.max(0.15, Math.min(1, (46 - dist) / 22));
      const s = 0.85 + dist * 0.028;
      this.tag.scale.set(s, s * 0.25, 1);
    }
    if (st.hp !== this.lastHp) this.drawTag(st.hp);
  }
}

export class RemoteManager {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.fighters = new Map();
    this.states = new Map();
    this.buffer = new Map();
    this.lastSnapT = 0;
    this.lastSnapAt = performance.now();
    this.renderTime = 0;
    this.index = 0;
    this.selfId = null;
  }

  setSelfId(id) {
    this.selfId = id;
    if (id && this.fighters.has(id)) this.remove(id);
  }

  ensure(id, info = {}) {
    if (this.fighters.has(id)) return this.fighters.get(id);
    const accent = ACCENTS[(this.index++) % ACCENTS.length];
    const model = new FighterModel(accent);
    model.setName(info.name || id);
    if (info.bot) model.accentMat.emissiveIntensity = 0.2;
    this.scene.add(model.group);
    this.fighters.set(id, model);
    this.buffer.set(id, []);
    return model;
  }

  get(id) {
    return this.fighters.get(id);
  }

  remove(id) {
    const f = this.fighters.get(id);
    if (!f) return;
    this.scene.remove(f.group);
    f.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.fighters.delete(id);
    this.buffer.delete(id);
    this.states.delete(id);
  }

  setName(id, name) {
    const f = this.fighters.get(id);
    if (f) f.setName(name);
  }

  onSnapshot(snap) {
    this.lastSnapT = snap.t;
    this.lastSnapAt = performance.now();
    const seen = new Set();
    this._lastSeen = this._lastSeen || new Map();
    for (const p of snap.p) {
      if (p.i === this.selfId) continue;
      seen.add(p.i);
      this._lastSeen.set(p.i, performance.now());
      const buf = this.buffer.get(p.i);
      if (!buf) {
        this.ensure(p.i, { name: p.i });
        this.buffer.get(p.i).push({ ...p, t: snap.t });
        continue;
      }
      buf.push({ ...p, t: snap.t });
      if (buf.length > 24) buf.shift();
    }
  }

  setInitialPlayers(list) {
    for (const p of list) {
      if (p.id === this.selfId) continue;
      this.ensure(p.id, p);
    }
  }

  clearAll() {
    for (const id of [...this.fighters.keys()]) this.remove(id);
    this.states.clear();
    this.buffer.clear();
    this._lastSeen = new Map();
  }

  prune(maxAgeMs = 6000) {
    if (!this._lastSeen) return;
    const now = performance.now();
    for (const [id, at] of this._lastSeen) {
      if (now - at > maxAgeMs) {
        this.remove(id);
        this._lastSeen.delete(id);
      }
    }
  }

  update(dt) {
    const now = performance.now();
    this.renderTime = this.lastSnapT + (now - this.lastSnapAt) - 90;
    for (const [id, f] of this.fighters) {
      const buf = this.buffer.get(id);
      if (!buf || buf.length === 0) continue;
      const st = this.sample(buf, this.renderTime, dt);
      if (!st) continue;
      const prev = this.states.get(id);
      if (prev) {
        const dist = Math.hypot(st.x - prev.x, st.z - prev.z);
        st.speed = dist / Math.max(0.001, dt);
      } else {
        st.speed = 0;
      }
      st.yaw = this.lerpAngle(prev?.yaw ?? st.yw, st.yw, 1);
      this.states.set(id, { ...st, yaw: st.yw, x: st.x, z: st.z });
      const state = {
        x: st.x, y: st.y, z: st.z,
        yaw: st.yw, pitch: st.pt,
        crouch: !!st.c, alive: !!st.a,
        hp: st.hp, moving: !!st.m,
        spawnProtect: !!st.sp, speed: st.speed,
      };
      f.update(dt, state, this.camera.position);
    }
  }

  sample(buf, time, dt) {
    if (!buf.length) return null;
    if (buf.length === 1) return { ...buf[0], yw: buf[0].yw, pt: buf[0].pt };
    // find bracketing samples
    let a = buf[0], b = buf[buf.length - 1];
    if (time <= a.t) return { ...a };
    if (time >= b.t) {
      // extrapolate at most 120ms using last two samples
      const p = buf[buf.length - 2];
      const span = Math.max(0.001, b.t - p.t);
      const k = Math.min(0.12, (time - b.t) / 1000);
      const vx = (b.x - p.x) / span * 1000;
      const vz = (b.z - p.z) / span * 1000;
      return { ...b, x: b.x + vx * k, z: b.z + vz * k };
    }
    for (let i = buf.length - 1; i > 0; i--) {
      if (buf[i - 1].t <= time && buf[i].t >= time) { a = buf[i - 1]; b = buf[i]; break; }
    }
    const span = Math.max(1, b.t - a.t);
    const k = Math.max(0, Math.min(1, (time - a.t) / span));
    return {
      ...b,
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k,
      yw: this.lerpAngle(a.yw, b.yw, k),
      pt: a.pt + (b.pt - a.pt) * k,
      c: k > 0.5 ? b.c : a.c,
      a: b.a,
      hp: b.hp,
      m: b.m,
    };
  }

  lerpAngle(a, b, k) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
  }

  // For local hit prediction: current rendered position of a fighter
  positions(excludeId) {
    const out = [];
    for (const [id, st] of this.states) {
      if (id === excludeId || id === this.selfId) continue;
      out.push({ id, x: st.x, y: st.y, z: st.z, crouch: !!st.c, alive: !!st.a });
    }
    return out;
  }

  fighterAt(id) {
    return this.fighters.get(id);
  }
}
