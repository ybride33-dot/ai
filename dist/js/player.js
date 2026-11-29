// Local first-person controller: movement, camera, bob, recoil, shake.
import * as THREE from 'three';
import { PLAYER } from '../shared/config.js';
import { aimVector, eyeHeight } from '../shared/combat.js';
import { moveActor } from '../shared/physics.js';
import { audio } from './audio.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class LocalPlayer {
  constructor(camera, colliders) {
    this.camera = camera;
    this.colliders = colliders;
    this.pos = new THREE.Vector3(0, 0, -15);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.roll = 0;
    this.crouch = false;
    this.crouchK = 0;
    this.sprint = false;
    this.ads = false;
    this.adsK = 0;
    this.grounded = true;
    this.wantJump = false;
    this.alive = true;
    this.enabled = false;
    this.sensitivity = 0.0022;
    this.baseFov = 78;
    this.fov = 78;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.landPunch = 0;
    this.shakeTrauma = 0;
    this.shakeTime = 0;
    this.footAccum = 0;
    this.stepDistance = 2.0;
    this.eyeSmooth = PLAYER.eyeHeight;
    this.keys = new Set();
    this.mouseDown = false;
    this.touchWish = { forward: 0, strafe: 0 };
    this.touchSprint = false;
    this.touchCrouch = false;
    this.onShoot = null;
    this.onReload = null;
    this.onSwitch = null;
    this.onKillfeed = null;
    this.moving = false;
    this.lastGroundY = 0;
    this.spawnTime = 0;
    this.deathTime = 0;
    this.adsZoom = 1;
    this.currentSlot = 1;
    this.health = 100;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { if (this.enabled) e.preventDefault(); }
      if (!this.enabled) return;
      if (e.code === 'Space') this.wantJump = true;
      if (e.code === 'KeyR') this.onReload?.();
      if (e.code === 'Digit1') this.onSwitch?.(1);
      if (e.code === 'Digit2') this.onSwitch?.(2);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement == null && !this.locklessLook) return;
      const zoomSens = this.ads ? 1 / (1 + (this.adsZoom - 1) * this.adsK * 0.85) : 1;
      const sens = this.sensitivity * zoomSens;
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens;
      this.pitch = clamp(this.pitch, -1.5, 1.5);
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 0) { this.mouseDown = true; this.onShoot?.(true); }
      if (e.button === 2) this.ads = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouseDown = false; this.onShoot?.(false); }
      if (e.button === 2) this.ads = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.onSwitch?.(this.currentSlot === 1 ? 2 : 1);
    }, { passive: true });
  }

  reset(pos, yaw = 0) {
    this.pos.set(pos.x, pos.y, pos.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.alive = true;
    this.health = 100;
    this.crouch = false;
    this.grounded = true;
    this.landPunch = 0;
    this.deathTime = 0;
    this.spawnTime = performance.now();
  }

  setAlive(alive) {
    this.alive = alive;
    this.enabled = alive;
    if (!alive) {
      this.deathTime = performance.now();
      this.keys.clear();
      this.mouseDown = false;
      this.ads = false;
      this.touchWish.forward = 0;
      this.touchWish.strafe = 0;
      this.touchSprint = false;
    }
  }

  // --- touch controls -------------------------------------------------------
  setTouchMove(forward, strafe) {
    this.touchWish.forward = Math.max(-1, Math.min(1, forward));
    this.touchWish.strafe = Math.max(-1, Math.min(1, strafe));
  }

  lookBy(dx, dy) {
    if (!this.enabled) return;
    const zoomSens = this.ads ? 1 / (1 + (this.adsZoom - 1) * this.adsK * 0.85) : 1;
    const sens = this.sensitivity * zoomSens * 2.6;
    this.yaw -= dx * sens;
    this.pitch = clamp(this.pitch - dy * sens, -1.5, 1.5);
  }

  setFire(down) {
    if (!this.enabled) return;
    if (down === this.mouseDown) return;
    this.mouseDown = down;
    this.onShoot?.(down);
  }

  setAds(down) {
    if (!this.enabled) return;
    this.ads = !!down;
  }

  setCrouch(on) {
    this.touchCrouch = !!on;
  }

  setTouchSprint(on) {
    this.touchSprint = !!on;
  }

  addRecoil(vertical, horizontal) {
    this.recoilPitch += vertical;
    this.recoilYaw += (Math.random() - 0.5) * horizontal + (horizontal * (Math.random() < 0.5 ? -0.5 : 0.5));
    this.recoilPitch = clamp(this.recoilPitch, -0.2, 0.55);
    this.recoilYaw = clamp(this.recoilYaw, -0.35, 0.35);
  }

  addShake(amount) {
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount);
  }

  getEye() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eyeSmooth, this.pos.z);
  }

  getAim(out = new THREE.Vector3()) {
    return out.set(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    ).normalize();
  }

  handleInput(dt) {
    const k = this.keys;
    const wish = new THREE.Vector3();
    if (k.has('KeyW') || k.has('ArrowUp')) wish.z -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) wish.z += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) wish.x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) wish.x += 1;
    if (this.touchWish.forward) wish.z -= this.touchWish.forward;
    if (this.touchWish.strafe) wish.x += this.touchWish.strafe;
    if (wish.lengthSq() > 0) wish.normalize();

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const desired = new THREE.Vector3()
      .addScaledVector(right, wish.x)
      .addScaledVector(forward, -wish.z);

    this.crouch = this.touchCrouch || k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyC');
    const wantAds = this.ads;
    const canSprint = !this.crouch && !wantAds && !this.mouseDown;
    const sprintKey = k.has('ShiftLeft') || k.has('ShiftRight') || this.touchSprint;
    this.sprint = sprintKey && canSprint && wish.z < 0.1 && desired.lengthSq() > 0.1;
    if (wantAds) this.sprint = false;

    let maxSpeed = this.crouch ? PLAYER.crouchSpeed : this.sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    if (wantAds) maxSpeed = Math.min(maxSpeed, PLAYER.adsSpeed);
    const accel = this.grounded ? PLAYER.accel : PLAYER.airAccel;

    const targetVx = desired.x * maxSpeed;
    const targetVz = desired.z * maxSpeed;
    const rate = Math.min(1, accel * dt / Math.max(2, maxSpeed));
    this.vel.x += (targetVx - this.vel.x) * rate;
    this.vel.z += (targetVz - this.vel.z) * rate;
    if (desired.lengthSq() < 0.001 && this.grounded) {
      const f = Math.max(0, 1 - PLAYER.friction * dt);
      this.vel.x *= f;
      this.vel.z *= f;
    }
    this.moving = Math.hypot(this.vel.x, this.vel.z) > 0.6;

    const wasGrounded = this.grounded;
    const height = this.crouch ? PLAYER.crouchHeight : PLAYER.height;
    const beforeY = this.pos.y;
    const res = moveActor(this.pos, this.vel, dt, this.colliders, {
      radius: PLAYER.radius,
      height,
      stepHeight: PLAYER.stepHeight,
      gravity: PLAYER.gravity,
      grounded: this.grounded,
      jump: this.wantJump && this.grounded,
      jumpVelocity: PLAYER.jumpVelocity,
    });
    this.grounded = res.grounded;
    this.wantJump = false;

    if (!wasGrounded && this.grounded) {
      const fall = Math.abs(beforeY - this.pos.y);
      this.landPunch = Math.min(0.14, 0.02 + fall * 0.035);
      audio.land(true);
      this.addShake(Math.min(0.25, fall * 0.05));
    }

    // crouch / ads smoothing
    this.crouchK += ((this.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 12);
    this.adsK += ((wantAds ? 1 : 0) - this.adsK) * Math.min(1, dt * 14);
    const targetEye = eyeHeight(this.crouch);
    this.eyeSmooth += (targetEye - this.eyeSmooth) * Math.min(1, dt * 14);
    this.landPunch *= Math.max(0, 1 - dt * 9);

    // footsteps
    const horizontal = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && horizontal > 0.6) {
      this.footAccum += horizontal * dt;
      const stride = this.sprint ? 1.9 : this.crouch ? 2.6 : 2.2;
      if (this.footAccum > stride) {
        this.footAccum = 0;
        audio.footstep(true, this.sprint);
      }
    }

    // bob
    this.bobPhase += horizontal * dt * (this.sprint ? 2.4 : 2.0);
    this.bobAmp += ((this.grounded && horizontal > 0.5 ? (this.sprint ? 1 : 0.6) : 0) - this.bobAmp) * Math.min(1, dt * 8);
  }

  updateCamera(dt, t) {
    // recoil recovery
    const rec = Math.exp(-8.5 * dt);
    this.recoilPitch *= rec;
    this.recoilYaw *= rec;

    // shake
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.5);
    this.shakeTime += dt * 26;
    const sh = this.shakeTrauma * this.shakeTrauma;

    const bobY = Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.022 * this.bobAmp;
    const rollTarget = -this.vel.x * 0.0016 + (this.keys.has('KeyD') ? -0.006 : 0) + (this.keys.has('KeyA') ? 0.006 : 0);
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 8);

    const eye = this.pos.y + this.eyeSmooth + (this.alive ? bobY - this.landPunch : 0) - (this.alive ? 0 : Math.min(1.4, (performance.now() - this.deathTime) / 500));
    this.camera.position.set(
      this.pos.x + bobX * 0.4 + Math.sin(this.shakeTime * 1.7) * sh * 0.05,
      eye + Math.sin(this.shakeTime * 2.1) * sh * 0.035,
      this.pos.z + Math.cos(this.shakeTime * 1.3) * sh * 0.03,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(
      this.pitch + this.recoilPitch + Math.sin(this.shakeTime) * sh * 0.02,
      this.yaw + this.recoilYaw + Math.cos(this.shakeTime * 1.2) * sh * 0.015,
      this.roll + Math.sin(this.shakeTime * 0.8) * sh * 0.03 + (this.alive ? 0 : -0.2 * Math.min(1, (performance.now() - this.deathTime) / 700)),
    );

    // fov
    const adsFov = this.adsFovTarget ?? 60;
    const targetFov = this.ads ? adsFov : this.baseFov + (this.sprint ? 4 : 0);
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 12);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.adsZoom = this.baseFov / Math.max(30, this.fov);
  }

  update(dt) {
    if (!this.enabled) {
      this.updateCamera(dt);
      return;
    }
    this.handleInput(dt);
    this.updateCamera(dt);
  }

  // Network payload
  netState() {
    return {
      pos: [+this.pos.x.toFixed(2), +this.pos.y.toFixed(2), +this.pos.z.toFixed(2)],
      vel: [+this.vel.x.toFixed(2), +this.vel.y.toFixed(2), +this.vel.z.toFixed(2)],
      yaw: +this.yaw.toFixed(3),
      pitch: +this.pitch.toFixed(3),
      c: this.crouch,
      m: this.moving,
    };
  }
}
