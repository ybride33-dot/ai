// First-person weapon models, recoil, spread, reload & switch animations.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPONS, SECONDARY, weaponForSlot } from '../shared/config.js';
import { audio } from './audio.js';
import { TEX } from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const MAT = {
  metal: new THREE.MeshStandardMaterial({ color: 0x5d6975, metalness: 0.72, roughness: 0.44 }),
  metalDark: new THREE.MeshStandardMaterial({ color: 0x2f3841, metalness: 0.7, roughness: 0.5 }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x39434d, metalness: 0.22, roughness: 0.66 }),
  polymerTan: new THREE.MeshStandardMaterial({ color: 0x5f5544, metalness: 0.15, roughness: 0.78 }),
  accent: new THREE.MeshStandardMaterial({
    color: 0xff7a2e, emissive: 0xff5a10, emissiveIntensity: 0.55, metalness: 0.6, roughness: 0.35,
  }),
  accentCyan: new THREE.MeshStandardMaterial({
    color: 0x36d8ff, emissive: 0x1aa8cc, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.3,
  }),
  glove: new THREE.MeshStandardMaterial({ color: 0x3a424b, metalness: 0.15, roughness: 0.82 }),
  glovePad: new THREE.MeshStandardMaterial({ color: 0x3b4249, metalness: 0.25, roughness: 0.6 }),
  lens: new THREE.MeshBasicMaterial({ color: 0x8fe6ff, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }),
};

function rbox(w, h, d, mat, r = 0.008) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

function cyl(r1, r2, len, mat, seg = 12) {
  return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), mat);
}

function makeHand(side, mat = MAT.glove) {
  const g = new THREE.Group();
  const palm = rbox(0.075, 0.075, 0.1, mat, 0.022);
  g.add(palm);
  // fingers wrapped
  for (let i = 0; i < 4; i++) {
    const f = rbox(0.016, 0.055, 0.026, mat, 0.008);
    f.position.set(-0.026 + i * 0.017, 0.022, -0.048);
    f.rotation.x = 0.9;
    g.add(f);
  }
  const thumb = rbox(0.02, 0.05, 0.028, mat, 0.008);
  thumb.position.set(side * 0.042, 0.008, -0.02);
  thumb.rotation.z = side * -0.6;
  g.add(thumb);
  const pad = rbox(0.05, 0.022, 0.06, MAT.glovePad, 0.008);
  pad.position.set(0, 0.036, 0.01);
  g.add(pad);
  return g;
}

function glove(x, y, z) {
  const g = new THREE.Group();
  const palm = rbox(0.05, 0.055, 0.09, MAT.glove, 0.02);
  g.add(palm);
  const thumb = cyl(0.011, 0.009, 0.055, MAT.glove, 8);
  thumb.rotation.z = 1.1;
  thumb.position.set(0.028, 0.018, -0.012);
  g.add(thumb);
  const cuff = rbox(0.055, 0.06, 0.03, MAT.polymerDark ?? MAT.polymer, 0.012);
  cuff.position.set(0, -0.004, 0.062);
  g.add(cuff);
  g.position.set(x, y, z);
  return g;
}

function scope(height = 0.105, color = 0xff7a2e) {
  const g = new THREE.Group();
  const base = rbox(0.036, 0.03, 0.085, MAT.metalDark, 0.004);
  base.position.y = height - 0.012;
  g.add(base);
  const tube = cyl(0.03, 0.03, 0.09, MAT.metalDark, 18);
  tube.rotation.x = Math.PI / 2;
  tube.position.y = height;
  g.add(tube);
  const ringMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.024, 0.0035, 8, 20),
    new THREE.MeshBasicMaterial({ color: 0x4ff0ff, toneMapped: false }),
  );
  ringMesh.position.set(0, height, 0.046);
  g.add(ringMesh);
  const lensF = new THREE.Mesh(new THREE.CircleGeometry(0.022, 18), MAT.lens);
  lensF.position.set(0, height, -0.0405);
  lensF.rotation.y = Math.PI;
  g.add(lensF);
  const lensB = new THREE.Mesh(new THREE.CircleGeometry(0.02, 18), MAT.lens);
  lensB.position.set(0, height, 0.0405);
  g.add(lensB);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 10), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  dot.position.set(0, height, -0.012);
  g.add(dot);
  g.userData.sightY = height;
  return g;
}

// ---------------------------------------------------------------------------
// Weapon models
// ---------------------------------------------------------------------------
function buildRifle() {
  const root = new THREE.Group();
  const body = rbox(0.07, 0.095, 0.34, MAT.metal, 0.012);
  body.position.set(0, 0.0, -0.06);
  root.add(body);
  const upper = rbox(0.062, 0.05, 0.3, MAT.metalDark, 0.01);
  upper.position.set(0, 0.065, -0.09);
  root.add(upper);
  // handguard with vents
  const hg = rbox(0.066, 0.075, 0.28, MAT.polymer, 0.014);
  hg.position.set(0, 0.005, -0.32);
  root.add(hg);
  for (let i = 0; i < 4; i++) {
    const vent = rbox(0.07, 0.008, 0.03, MAT.metalDark, 0.002);
    vent.position.set(0, 0.026, -0.24 - i * 0.052);
    root.add(vent);
  }
  const accentStrip = rbox(0.006, 0.012, 0.16, MAT.accent, 0.002);
  accentStrip.position.set(0.036, 0.01, -0.3);
  root.add(accentStrip);
  // barrel + brake
  const barrel = cyl(0.0115, 0.0115, 0.2, MAT.metalDark, 10);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, -0.54);
  root.add(barrel);
  const brake = cyl(0.019, 0.017, 0.055, MAT.metal, 10);
  brake.rotation.x = Math.PI / 2;
  brake.position.set(0, 0.012, -0.635);
  root.add(brake);
  for (let i = 0; i < 3; i++) {
    const slot = rbox(0.03, 0.006, 0.012, MAT.metalDark, 0.001);
    slot.position.set(0, 0.028, -0.63 - i * 0.012);
    root.add(slot);
  }
  // magazine
  const mag = rbox(0.055, 0.16, 0.085, MAT.polymer, 0.01);
  mag.position.set(0, -0.115, -0.02);
  mag.rotation.x = -0.16;
  root.add(mag);
  root.userData.mag = mag;
  // grip
  const grip = rbox(0.05, 0.12, 0.06, MAT.polymer, 0.012);
  grip.position.set(0, -0.085, 0.1);
  grip.rotation.x = 0.35;
  root.add(grip);
  // stock (hidden when aiming down sights)
  const stockGrp = new THREE.Group();
  const stock = rbox(0.045, 0.08, 0.2, MAT.polymer, 0.012);
  stock.position.set(0, 0.005, 0.24);
  stockGrp.add(stock);
  const cheek = rbox(0.035, 0.028, 0.12, MAT.polymerTan, 0.008);
  cheek.position.set(0, 0.052, 0.22);
  stockGrp.add(cheek);
  const butt = rbox(0.05, 0.09, 0.02, MAT.metalDark, 0.006);
  butt.position.set(0, 0.002, 0.335);
  stockGrp.add(butt);
  const tube = cyl(0.016, 0.016, 0.1, MAT.metalDark, 10);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.012, 0.16);
  stockGrp.add(tube);
  root.add(stockGrp);
  root.userData.stock = stockGrp;
  // rear charging handle
  const ch = rbox(0.05, 0.014, 0.045, MAT.metal, 0.005);
  ch.position.set(0, 0.052, 0.115);
  root.add(ch);
  // optic
  const sc = scope(0.11);
  sc.position.set(0, 0.0, -0.10);
  root.add(sc);
  root.userData.sightY = 0.11;
  // trigger guard
  const guard = rbox(0.02, 0.012, 0.06, MAT.metalDark, 0.004);
  guard.position.set(0, -0.062, 0.1);
  root.add(guard);

  // hands
  const right = makeHand(1);
  right.position.set(0, -0.075, 0.115);
  right.rotation.set(0.3, 0, -0.15);
  root.add(right);
  const left = makeHand(-1);
  left.position.set(0, -0.035, -0.31);
  left.rotation.set(0.35, Math.PI * 0.95, 0.1);
  root.add(left);
  return root;
}

function buildSmg() {
  const root = new THREE.Group();
  const body = rbox(0.068, 0.095, 0.26, MAT.metalDark, 0.012);
  body.position.set(0, 0, -0.02);
  root.add(body);
  const upper = rbox(0.05, 0.035, 0.22, MAT.metal, 0.008);
  upper.position.set(0, 0.063, -0.04);
  root.add(upper);
  const hg = rbox(0.06, 0.06, 0.16, MAT.polymer, 0.012);
  hg.position.set(0, -0.005, -0.21);
  root.add(hg);
  const accent = rbox(0.006, 0.03, 0.1, MAT.accentCyan, 0.002);
  accent.position.set(0.035, 0.0, -0.2);
  root.add(accent);
  const barrel = cyl(0.01, 0.01, 0.12, MAT.metalDark, 10);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, -0.32);
  root.add(barrel);
  const brake = cyl(0.017, 0.015, 0.04, MAT.metal, 8);
  brake.rotation.x = Math.PI / 2;
  brake.position.set(0, 0.012, -0.39);
  root.add(brake);
  const mag = rbox(0.045, 0.19, 0.07, MAT.polymer, 0.008);
  mag.position.set(0, -0.13, -0.06);
  mag.rotation.x = -0.05;
  root.add(mag);
  root.userData.mag = mag;
  const grip = rbox(0.048, 0.11, 0.055, MAT.polymer, 0.012);
  grip.position.set(0, -0.085, 0.07);
  grip.rotation.x = 0.28;
  root.add(grip);
  const stock = rbox(0.04, 0.055, 0.14, MAT.metalDark, 0.01);
  stock.position.set(0, 0.01, 0.17);
  root.add(stock);
  const sc = scope(0.098, 0x36d8ff);
  sc.position.set(0, 0, -0.03);
  root.add(sc);
  root.userData.sightY = 0.098;

  const right = makeHand(1);
  right.position.set(0, -0.07, 0.085);
  right.rotation.set(0.25, 0, -0.12);
  root.add(right);
  const left = makeHand(-1);
  left.position.set(0, -0.03, -0.2);
  left.rotation.set(0.3, Math.PI * 0.95, 0.08);
  root.add(left);
  return root;
}

function buildShotgun() {
  const root = new THREE.Group();
  const body = rbox(0.072, 0.1, 0.3, MAT.metalDark, 0.012);
  body.position.set(0, 0, 0.02);
  root.add(body);
  const barrel = cyl(0.021, 0.021, 0.5, MAT.metal, 12);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.035, -0.4);
  root.add(barrel);
  const tube = cyl(0.017, 0.017, 0.44, MAT.metalDark, 10);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, -0.02, -0.37);
  root.add(tube);
  const pump = rbox(0.062, 0.055, 0.16, MAT.polymerTan, 0.012);
  pump.position.set(0, -0.022, -0.31);
  root.add(pump);
  root.userData.pump = pump;
  // heat shield ribs
  for (let i = 0; i < 6; i++) {
    const rib = rbox(0.05, 0.006, 0.012, MAT.metalDark, 0.001);
    rib.position.set(0, 0.056, -0.24 - i * 0.05);
    root.add(rib);
  }
  const accent = rbox(0.006, 0.016, 0.18, MAT.accent, 0.002);
  accent.position.set(0.038, 0.0, -0.12);
  root.add(accent);
  const stock = rbox(0.05, 0.09, 0.22, MAT.polymerTan, 0.014);
  stock.position.set(0, -0.01, 0.28);
  root.add(stock);
  const grip = rbox(0.048, 0.1, 0.06, MAT.polymerTan, 0.012);
  grip.position.set(0, -0.08, 0.14);
  grip.rotation.x = 0.3;
  root.add(grip);
  // bead sight
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), MAT.accent);
  bead.position.set(0, 0.058, -0.64);
  root.add(bead);
  root.userData.sightY = 0.052;

  const right = makeHand(1);
  right.position.set(0, -0.075, 0.14);
  right.rotation.set(0.3, 0, -0.12);
  root.add(right);
  const left = makeHand(-1);
  left.position.set(0, -0.055, -0.31);
  left.rotation.set(0.35, Math.PI * 0.96, 0.06);
  root.add(left);
  return root;
}

function buildPistol() {
  const root = new THREE.Group();
  const slide = rbox(0.05, 0.058, 0.23, MAT.metal, 0.01);
  slide.position.set(0, 0.035, -0.05);
  root.add(slide);
  const frame = rbox(0.045, 0.04, 0.18, MAT.polymer, 0.008);
  frame.position.set(0, -0.005, -0.04);
  root.add(frame);
  const grip = rbox(0.045, 0.13, 0.06, MAT.polymer, 0.012);
  grip.position.set(0, -0.08, 0.045);
  grip.rotation.x = 0.18;
  root.add(grip);
  const barrel = cyl(0.013, 0.013, 0.05, MAT.metalDark, 10);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.035, -0.17);
  root.add(barrel);
  const accent = rbox(0.005, 0.01, 0.12, MAT.accentCyan, 0.002);
  accent.position.set(0.026, 0.035, -0.04);
  root.add(accent);
  const sightRear = rbox(0.026, 0.01, 0.012, MAT.metalDark, 0.002);
  sightRear.position.set(0, 0.07, 0.03);
  root.add(sightRear);
  const sightFront = rbox(0.006, 0.012, 0.008, MAT.accentCyan, 0.001);
  sightFront.position.set(0, 0.072, -0.14);
  root.add(sightFront);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffb35c, toneMapped: false }));
  dot.position.set(0, 0.076, -0.14);
  root.add(dot);
  root.userData.sightY = 0.077;
  root.userData.mag = frame;

  const right = makeHand(1);
  right.position.set(0, -0.075, 0.055);
  right.rotation.set(0.1, 0, -0.1);
  root.add(right);
  const left = makeHand(-1);
  left.position.set(-0.045, -0.085, 0.02);
  left.rotation.set(0.15, Math.PI * 0.55, 0.2);
  root.add(left);
  return root;
}

const BUILDERS = {
  vx9: buildRifle,
  k7: buildSmg,
  sg12: buildShotgun,
  p19: buildPistol,
};

// ---------------------------------------------------------------------------
export class Weapons {
  constructor(renderer, camera) {
    this.renderer = renderer;
    this.mainCamera = camera;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.01, 12);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.sway = new THREE.Group();
    this.root.add(this.sway);
    this.gunAnchor = new THREE.Group();
    this.sway.add(this.gunAnchor);

    // lighting for the viewmodel
    const hemi = new THREE.HemisphereLight(0xbcd8f0, 0x201a14, 2.0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xe8f4ff, 3.4);
    key.position.set(-0.7, 1.1, 0.9);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff9a52, 2.2);
    rim.position.set(0.9, 0.2, -0.7);
    this.scene.add(rim);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2.4, 2);
    this.flashLight.position.set(0, 0.1, -0.7);
    this.scene.add(this.flashLight);

    this.muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.flash(), color: 0xffd9a0, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, toneMapped: false,
    }));
    this.muzzleFlash.scale.setScalar(0.24);
    this.muzzleFlash.position.set(0, 0.012, -0.86);
    this.gunAnchor.add(this.muzzleFlash);
    this.flashLife = 0;

    this.models = {};
    this.primaryId = 'vx9';
    this.slot = 1;
    this.weapon = WEAPONS.vx9;
    this.ammo = {
      1: { mag: 30, reserve: 150 },
      2: { mag: 15, reserve: 90 },
    };
    this.reloading = false;
    this.reloadEnd = 0;
    this.reloadStart = 0;
    this.switchT = 0;
    this.switchTo = null;
    this.fireTimer = 0;
    this.bloom = 0;
    this.trigger = false;
    this.triggerLatch = false;
    this.kick = 0;
    this.kickRot = 0;
    this.kickYaw = 0;
    this.adsK = 0;
    this.bobPhase = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.lastYaw = 0;
    this.lastPitch = 0;
    this.onFireRay = null;
    this.onDryFire = null;
    this.lastShotAt = 0;
    this.shotsFired = 0;
    this.reloadStage = '';
    this.enabled = false;
    this.lowered = 0;
  }

  setPrimary(id) {
    this.primaryId = WEAPONS[id] ? id : 'vx9';
    if (this.slot === 1) this.selectModel(this.primaryId);
  }

  selectModel(id) {
    const key = id;
    if (!this.models[key]) {
      const g = BUILDERS[id] ? BUILDERS[id]() : buildRifle();
      g.scale.setScalar(0.52);
      this.models[key] = g;
    }
    for (const [k, m] of Object.entries(this.models)) {
      m.visible = k === key;
    }
    this.gunAnchor.clear();
    this.gunAnchor.add(this.models[key]);
    // re-add flash on top
    this.gunAnchor.add(this.muzzleFlash);
    this.currentModel = this.models[key];
    this.currentModel.position.z = -0.16;
    this.models[key].traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    this.weapon = WEAPONS[id];
    this.adsFov = this.weapon.adsFov;
    const rawSight = this.weapon.id === 'p19' ? 0.077 : (this.currentModel.userData.sightY ?? 0.1);
    this.adsSightY = rawSight * 0.52 + 0.004;
  }

  setSlot(slot) {
    if (slot === this.slot) return;
    this.switchTo = slot;
    this.switchT = 0.36;
    this.reloading = false;
    this.reloadStage = '';
  }

  applySwitch() {
    this.slot = this.switchTo;
    const id = weaponForSlot(this.primaryId, this.slot).id;
    this.selectModel(id);
    this.switchTo = null;
  }

  reset(primary, slot = 1) {
    this.setPrimary(primary);
    this.slot = slot;
    this.selectModel(weaponForSlot(primary, slot).id);
    const w = weaponForSlot(primary, slot);
    const sec = WEAPONS[SECONDARY];
    this.ammo = {
      1: { mag: w.mag, reserve: w.reserve },
      2: { mag: sec.mag, reserve: sec.reserve },
    };
    this.reloading = false;
    this.switchT = 0;
    this.switchTo = null;
    this.bloom = 0;
    this.fireTimer = 0;
    this.kick = 0;
  }

  get mag() { return this.ammo[this.slot]?.mag ?? 0; }
  get reserve() { return this.ammo[this.slot]?.reserve ?? 0; }

  applyServerAmmo(state) {
    if (!state) return;
    if (this.ammo[state.slot]) {
      this.ammo[state.slot].mag = state.mag;
      this.ammo[state.slot].reserve = state.reserve;
    }
    if (state.reloading && !this.reloading) {
      this.reloading = true;
      this.reloadStart = performance.now();
      this.reloadEnd = this.reloadStart + this.weapon.reloadTime * 1000;
    } else if (!state.reloading && this.reloading && state.mag > 0) {
      this.reloading = false;
    }
  }

  startReload(manual = false) {
    const w = this.weapon;
    if (this.reloading || this.switchT > 0) return;
    if (this.mag >= w.mag || this.reserve <= 0) return;
    this.reloading = true;
    this.reloadStart = performance.now();
    this.reloadEnd = this.reloadStart + w.reloadTime * 1000;
    this.reloadStage = 'start';
    audio.reload('start');
  }

  fireAllowed() {
    if (this.reloading || this.switchT > 0) return false;
    if (this.fireTimer > 0) return false;
    if (this.mag <= 0) return false;
    return true;
  }

  tryFire(now) {
    if (!this.enabled) return false;
    const w = this.weapon;
    if (this.reloading) return false;
    if (this.mag <= 0) {
      if (!this.reloading) {
        audio.dryFire();
        this.startReload();
      }
      return false;
    }
    if (this.fireTimer > 0) return false;

    this.fireTimer = 60000 / w.rpm;
    this.ammo[this.slot].mag--;
    this.shotsFired++;
    this.lastShotAt = now;
    this.kick = 1;
    this.kickRot = w.recoilV * (0.8 + Math.random() * 0.4) * 22;
    this.kickYaw = (Math.random() - 0.5) * w.recoilH * 26;
    this.bloom = Math.min(w.spreadMax, this.bloom + w.spreadGrow + 0.002);
    this.flashLife = 0.05;
    this.muzzleFlash.material.opacity = 1;
    this.muzzleFlash.material.rotation = Math.random() * Math.PI * 2;
    this.muzzleFlash.scale.setScalar(0.36 + Math.random() * 0.22);
    this.flashLight.intensity = 8;

    if (this.onFireRay) this.onFireRay(w);
    if (this.onRecoil) this.onRecoil(w);
    audio.gunshot(w.id, null, true);
    if (this.mag === 0) setTimeout(() => this.startReload(), 160);
    return true;
  }

  setTrigger(down) {
    this.trigger = !!down;
    if (!down) this.triggerLatch = false;
    if (down && this.enabled && !this.weapon.auto && this.fireAllowed() && !this.triggerLatch) {
      if (this.tryFire(performance.now())) this.triggerLatch = true;
    }
  }

  spreadNow(player) {
    const w = this.weapon;
    const speed = player ? Math.hypot(player.vel.x, player.vel.z) : 0;
    let spread = w.spreadHip * (1 - this.adsK) + w.spreadAds * this.adsK;
    const moveK = clamp(speed / 7, 0, 1);
    spread += w.spreadMove * moveK * (1 - this.adsK * 0.65);
    if (player && !player.grounded) spread += w.spreadAir * 0.55;
    if (player && player.crouch) spread *= 0.72;
    spread += this.bloom;
    return spread;
  }

  crosshairSpreadPx(camera, player) {
    const spread = this.spreadNow(player);
    const fovRad = (camera.fov * Math.PI) / 180;
    const screenH = window.innerHeight;
    return Math.tan(spread) / Math.tan(fovRad / 2) * (screenH / 2);
  }

  update(dt, player, camera) {
    const now = performance.now();
    this.fireTimer = Math.max(0, this.fireTimer - dt * 1000);
    this.kick = Math.max(0, this.kick - dt * 6.5);
    this.bloom = Math.max(0, this.bloom - dt * 0.22);
    this.adsK += ((player && player.ads && !this.reloading && this.switchT <= 0 ? 1 : 0) - this.adsK) * Math.min(1, dt * 12);
    if (this.currentModel) {
      this.currentModel.position.z = -0.16 + 0.13 * this.adsK;
      if (this.currentModel.userData.stock) this.currentModel.userData.stock.visible = this.adsK < 0.35;
    }

    // switch animation
    if (this.switchT > 0) {
      this.switchT -= dt;
      if (this.switchT <= 0.17 && this.switchTo != null) this.applySwitch();
    }

    // auto / semi-auto fire
    if (this.trigger && this.enabled && this.fireAllowed()) {
      if (this.weapon.auto) {
        this.tryFire(now);
      } else if (!this.triggerLatch) {
        if (this.tryFire(now)) this.triggerLatch = true;
      }
    }
    // reload timeline sounds
    if (this.reloading) {
      const elapsed = now - this.reloadStart;
      const w = this.weapon;
      const total = w.reloadTime * 1000;
      const stage = elapsed / total;
      if (stage > 0.26 && this.reloadStage === 'start') { this.reloadStage = 'out'; audio.reload('magout'); }
      if (stage > 0.62 && this.reloadStage === 'out') { this.reloadStage = 'in'; audio.reload('magin'); }
      if (stage > 0.86 && this.reloadStage === 'in') { this.reloadStage = 'end'; audio.reload('end'); }
      if (now >= this.reloadEnd) {
        const need = w.mag - this.ammo[this.slot].mag;
        const take = Math.min(need, this.ammo[this.slot].reserve);
        this.ammo[this.slot].mag += take;
        this.ammo[this.slot].reserve -= take;
        this.reloading = false;
        this.reloadStage = '';
      }
    }

    // sway based on view rotation delta
    const dYaw = player ? this.angDiff(player.yaw, this.lastYaw) : 0;
    const dPitch = player ? player.pitch - this.lastPitch : 0;
    this.lastYaw = player ? player.yaw : 0;
    this.lastPitch = player ? player.pitch : 0;
    const swayTargetX = clamp(dYaw * 0.9, -0.035, 0.035);
    const swayTargetY = clamp(-dPitch * 0.9, -0.03, 0.03);
    this.swayX += (swayTargetX - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (swayTargetY - this.swayY) * Math.min(1, dt * 10);

    const ads = this.adsK;
    const walk = player ? player.bobAmp : 0;
    this.bobPhase += dt * (player && player.sprint ? 13 : 9) * (player && player.moving ? 1 : 0.2);
    const bobX = Math.cos(this.bobPhase) * 0.0075 * walk;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.009 * walk;
    const swayScale = 1 - ads * 0.72;

    const lerp = (a, b, k) => a + (b - a) * k;
    const baseX = lerp(0.175, 0.0, ads);
    const baseY = lerp(-0.155, -this.adsSightY, ads);
    const baseZ = lerp(-0.42, -0.3, ads);

    const gun = this.sway;
    gun.position.set(
      baseX + this.swayX * swayScale + bobX * (1 - ads * 0.7),
      baseY + this.swayY * swayScale + bobY * (1 - ads * 0.7) - this.kick * 0.008,
      baseZ + this.kick * 0.035 + (this.switchT > 0 ? this.switchT * 0.35 : 0),
    );
    gun.rotation.set(
      this.kick * this.kickRot * 0.014 + this.swayY * 0.8 + (1 - ads) * 0.012,
      this.swayX * 1.3 + this.kick * this.kickYaw * 0.01 + (1 - ads) * 0.13 + ads * 0.07,
      this.swayX * 0.6 + (1 - ads) * 0.02 - ads * 0.03 + (this.switchT > 0 ? -0.9 * this.switchT : 0),
    );

    if (this.debugPose) {
      gun.position.set(this.debugPose.p[0], this.debugPose.p[1], this.debugPose.p[2]);
      gun.rotation.set(this.debugPose.r[0], this.debugPose.r[1], this.debugPose.r[2]);
    }

    // reload animation
    if (this.reloading) {
      const elapsed = now - this.reloadStart;
      const total = this.weapon.reloadTime * 1000;
      const k = clamp(elapsed / total, 0, 1);
      const curve = Math.sin(k * Math.PI);
      gun.position.y -= curve * 0.16;
      gun.position.z += curve * 0.06;
      gun.rotation.z += curve * 0.55;
      gun.rotation.x -= curve * 0.35;
      const mag = this.currentModel?.userData.mag;
      if (mag) {
        const drop = k > 0.25 && k < 0.72 ? Math.sin((k - 0.25) / 0.47 * Math.PI) : 0;
        mag.position.y = (mag.userData.baseY ?? mag.position.y);
        if (mag.userData.baseY === undefined) mag.userData.baseY = mag.position.y;
        mag.position.y = mag.userData.baseY - drop * 0.22;
        mag.visible = drop < 0.85;
      }
    } else if (this.currentModel?.userData.mag) {
      const mag = this.currentModel.userData.mag;
      mag.visible = true;
      if (mag.userData.baseY !== undefined) mag.position.y = mag.userData.baseY;
    }

    // muzzle flash decay
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.muzzleFlash.material.opacity = Math.max(0, this.flashLife / 0.05);
      this.flashLight.intensity = Math.max(0, 8 * (this.flashLife / 0.05));
    }

    // camera aspect
    const aspect = this.mainCamera.aspect;
    if (Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  angDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  muzzleWorld() {
    const v = new THREE.Vector3(0.0, 0.038, -0.78);
    this.gunAnchor.localToWorld(v);
    return this.mainCamera.worldToLocal(v.clone());
  }

  getMuzzleWorldPosition() {
    // approximate the muzzle in main-camera space (weapon is rendered in its own pass)
    const ads = this.adsK || 0;
    const local = new THREE.Vector3(
      0.17 * (1 - ads) + 0.0 * ads,
      0.03 - 0.07 * ads,
      -0.72 - 0.12 * ads,
    );
    this.mainCamera.updateMatrixWorld();
    return this.mainCamera.localToWorld(local);
  }

  render() {
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  }
}
