// Impact feedback: sparks, tracers, decals, blood, damage numbers, casings.
import * as THREE from 'three';
import { TEX } from './textures.js';

const MAX_PARTICLES = 2200;

const PARTICLE_VS = /* glsl */`
  attribute vec3 aColor;
  attribute float size;
  attribute float alpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = alpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * (420.0 / max(0.001, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;
const PARTICLE_FS = /* glsl */`
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float a = smoothstep(0.5, 0.05, d);
    if (a <= 0.001) discard;
    gl_FragColor = vec4(vColor, a * vAlpha);
  }
`;

class Particles {
  constructor(scene) {
    const n = MAX_PARTICLES;
    this.n = n;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.baseSize = new Float32Array(n);
    this.cur = 0;

    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.geo = geo;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, color, size, life, gravity = 9, drag = 1.6) {
    const i = this.cur;
    this.cur = (this.cur + 1) % this.n;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color.r; this.col[i3 + 1] = color.g; this.col[i3 + 2] = color.b;
    this.size[i] = size;
    this.baseSize[i] = size;
    this.alpha[i] = 1;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = gravity;
    this.drag[i] = drag;
    return i;
  }

  update(dt) {
    const pos = this.pos, vel = this.vel;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const d = Math.max(0, 1 - this.drag[i] * dt);
      const i3 = i * 3;
      vel[i3] *= d;
      vel[i3 + 2] *= d;
      vel[i3 + 1] = vel[i3 + 1] * d - this.grav[i] * dt;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      if (pos[i3 + 1] < 0.02) {
        pos[i3 + 1] = 0.02;
        vel[i3 + 1] *= -0.28;
        vel[i3] *= 0.6; vel[i3 + 2] *= 0.6;
      }
      this.alpha[i] = k;
      this.size[i] = this.baseSize[i] * (0.35 + k * 0.75);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
}

class TracerPool {
  constructor(scene) {
    this.items = [];
    const geo = new THREE.CylinderGeometry(0.012, 0.004, 1, 5, 1, true);
    geo.translate(0, 0.5, 0);
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe0a0, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.items.push({ mesh, life: 0, maxLife: 0.1 });
    }
    this.cur = 0;
    this.up = new THREE.Vector3(0, 1, 0);
  }

  fire(from, to, color = 0xffd9a0, speed = 620) {
    const item = this.items[this.cur];
    this.cur = (this.cur + 1) % this.items.length;
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.1) return;
    dir.normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(this.up, dir);
    item.mesh.quaternion.copy(quat);
    item.mesh.position.copy(from);
    item.mesh.scale.set(1, len, 1);
    item.mesh.material.color.set(color);
    item.mesh.material.opacity = 0.9;
    item.mesh.visible = true;
    item.life = 0.065;
    item.maxLife = item.life;
    item.dir = dir;
    item.len = len;
  }

  update(dt) {
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      const k = Math.max(0, it.life / it.maxLife);
      it.mesh.material.opacity = k * 0.85;
      if (it.life <= 0) it.mesh.visible = false;
    }
  }
}

class DecalPool {
  constructor(scene, max = 120) {
    this.items = [];
    this.cur = 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: TEX.hole(), transparent: true, opacity: 0.92,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.items.push(mesh);
    }
  }

  add(point, normal, scale = 0.16) {
    const mesh = this.items[this.cur];
    this.cur = (this.cur + 1) % this.items.length;
    const p = new THREE.Vector3(point.x, point.y, point.z);
    mesh.position.copy(p).addScaledVector(normal, 0.012);
    mesh.lookAt(p.clone().add(normal));
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(scale * (0.7 + Math.random() * 0.6));
    mesh.visible = true;
    mesh.material.opacity = 0.95;
  }

  fade(dt) {
    for (const m of this.items) {
      if (!m.visible) continue;
      m.material.opacity = Math.max(0, m.material.opacity - dt * 0.004);
      if (m.material.opacity <= 0.02) { m.visible = false; m.material.opacity = 0.95; }
    }
  }
}

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.particles = new Particles(scene);
    this.tracers = new TracerPool(scene);
    this.decals = new DecalPool(scene);
    this.damageNumbers = [];
    this.damageTexCache = new Map();
    this.rings = [];
    this.flashes = [];
    this.casings = [];
    this.shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a45c, metalness: 1, roughness: 0.35 });
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 9, 2);
    this.scene.add(this.muzzleLight);
    this.muzzleLightLife = 0;
    this.impactLight = new THREE.PointLight(0xffc080, 0, 5, 2);
    this.scene.add(this.impactLight);
    this.impactLightLife = 0;

    // impact flash sprite pool
    this.flashSprites = [];
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: TEX.glow('255,200,140'), color: 0xffd9a0, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, toneMapped: false,
      }));
      sp.visible = false;
      scene.add(sp);
      this.flashSprites.push({ sprite: sp, life: 0, max: 0.07, growth: 1 });
    }
    this.flashCur = 0;
  }

  // -------------------------------------------------------------------------
  impact(point, normal, kind = 'concrete', incomingDir = null) {
    const n = normal;
    const metal = kind === 'metal' || kind === 'container_orange' || kind === 'container_teal' || kind === 'container_rust' || kind === 'barrier' || kind === 'panel' || kind === 'metalFloor';
    const count = metal ? 14 : 18;
    for (let i = 0; i < count; i++) {
      const spread = 2.4;
      const vx = n.x * (1.4 + Math.random() * 3.2) + (Math.random() - 0.5) * spread;
      const vy = n.y * (1.4 + Math.random() * 2.6) + (Math.random() - 0.2) * spread;
      const vz = n.z * (1.4 + Math.random() * 3.2) + (Math.random() - 0.5) * spread;
      const col = metal
        ? { r: 1.0, g: 0.82 + Math.random() * 0.15, b: 0.45 + Math.random() * 0.2 }
        : { r: 1.0, g: 0.72 + Math.random() * 0.15, b: 0.4 };
      this.particles.spawn(
        point.x + n.x * 0.03, point.y + n.y * 0.03, point.z + n.z * 0.03,
        vx, vy, vz, col, 0.05 + Math.random() * 0.05,
        0.25 + Math.random() * 0.45, 11, 2.2,
      );
    }
    // dust puff + spark flash sprite
    this.spawnFlash(point, metal ? 0xffd9a0 : 0xd9c2a0, 0.3 + Math.random() * 0.16);
    for (let i = 0; i < 4; i++) {
      this.particles.spawn(
        point.x + n.x * 0.05 + (Math.random() - 0.5) * 0.12,
        point.y + n.y * 0.05 + (Math.random() - 0.5) * 0.12,
        point.z + n.z * 0.05 + (Math.random() - 0.5) * 0.12,
        n.x * 0.5 + (Math.random() - 0.5) * 0.6,
        n.y * 0.5 + 0.4 + Math.random() * 0.5,
        n.z * 0.5 + (Math.random() - 0.5) * 0.6,
        metal ? { r: 0.55, g: 0.6, b: 0.68 } : { r: 0.6, g: 0.57, b: 0.52 },
        0.22, 0.55, -0.3, 1.2,
      );
    }
    // wall decal when we have a surface normal
    if (n && (Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z)) > 0.5) {
      let nn = n.clone();
      // mirror decals onto recessed surfaces slightly
      this.decals.add(point, nn, 0.13 + Math.random() * 0.06);
    }
    this.impactLight.position.copy(point);
    this.impactLight.color.set(metal ? 0xfff0c0 : 0xffcb95);
    this.impactLight.intensity = 6;
    this.impactLightLife = 0.06;
  }

  spawnFlash(point, color, scale) {
    const f = this.flashSprites[this.flashCur];
    this.flashCur = (this.flashCur + 1) % this.flashSprites.length;
    f.sprite.position.copy(point);
    f.sprite.material.color.set(color);
    f.sprite.material.opacity = 0.65;
    f.sprite.scale.setScalar(scale);
    f.sprite.visible = true;
    f.life = 0.07;
    f.max = 0.07;
    f.growth = 1.6;
  }

  bloodHit(point, dir, big = false) {
    const n = big ? 22 : 12;
    for (let i = 0; i < n; i++) {
      const sx = dir.x * (0.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.6;
      const sy = dir.y * 0.6 + (Math.random() - 0.2) * 1.4;
      const sz = dir.z * (0.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.6;
      this.particles.spawn(
        point.x, point.y, point.z, sx, sy, sz,
        { r: 0.55 + Math.random() * 0.2, g: 0.045, b: 0.05 },
        0.05 + Math.random() * 0.06, 0.35 + Math.random() * 0.4, 7, 1.4,
      );
    }
    for (let i = 0; i < 5; i++) {
      this.particles.spawn(
        point.x + (Math.random() - 0.5) * 0.1, point.y + (Math.random() - 0.5) * 0.1, point.z + (Math.random() - 0.5) * 0.1,
        (Math.random() - 0.5) * 1.2, 0.3 + Math.random(), (Math.random() - 0.5) * 1.2,
        { r: 0.5, g: 0.06, b: 0.06 }, 0.3, 0.3, -0.4, 2,
      );
    }
    this.spawnFlash(point, 0xff4444, 0.5);
  }

  tracer(from, to, color = 0xffd9a0) {
    this.tracers.fire(from, to, color);
  }

  muzzleFlash(pos, dir) {
    this.spawnFlash(pos, 0xffd08a, 0.85 + Math.random() * 0.4);
    this.muzzleLight.position.copy(pos);
    this.muzzleLight.intensity = 14;
    this.muzzleLightLife = 0.05;
    // smoke wisp
    for (let i = 0; i < 3; i++) {
      this.particles.spawn(
        pos.x, pos.y, pos.z,
        dir.x * 0.9 + (Math.random() - 0.5) * 0.4,
        dir.y * 0.9 + 0.35 + Math.random() * 0.3,
        dir.z * 0.9 + (Math.random() - 0.5) * 0.4,
        { r: 0.45, g: 0.45, b: 0.45 }, 0.16, 0.45, -0.6, 0.9,
      );
    }
  }

  ejectShell(pos, dir) {
    let c = this.casings.find((x) => x.life <= 0);
    if (!c) {
      if (this.casings.length > 18) return;
      const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
      mesh.castShadow = false;
      this.scene.add(mesh);
      c = { mesh, life: 0, vel: new THREE.Vector3() };
      this.casings.push(c);
    }
    c.life = 1.8;
    c.mesh.visible = true;
    c.mesh.position.copy(pos);
    c.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    const right = this.tmpV.set(-dir.z, 0, dir.x).normalize();
    c.vel.copy(right).multiplyScalar(1.6 + Math.random() * 0.9);
    c.vel.y = 1.6 + Math.random() * 1.2;
    c.vel.addScaledVector(dir, 0.7);
    c.spin = new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12);
  }

  damageNumber(point, amount, head = false, blocked = false) {
    const key = (head ? 'h' : blocked ? 'b' : 'n') + amount;
    let tex = this.damageTexCache.get(key);
    if (!tex) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const ctx = c.getContext('2d');
      const color = blocked ? '#8fe8ff' : head ? '#ffcf4d' : '#ffffff';
      ctx.font = 'bold 78px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = color;
      ctx.fillText(String(amount), 128, head ? 58 : 68);
      if (head) {
        ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#fff0b8';
        ctx.fillText('HEADSHOT', 128, 106);
      }
      if (blocked) {
        ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#bdf2ff';
        ctx.fillText('SHIELDED', 128, 106);
      }
      tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.damageTexCache.set(key, tex);
    }
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(point);
    sp.position.y += 0.1;
    sp.scale.set(0.7, 0.35, 1);
    sp.renderOrder = 999;
    this.scene.add(sp);
    this.damageNumbers.push({ sp, life: 1.0, max: 1.0, vy: 0.9, drift: (Math.random() - 0.5) * 0.5 });
  }

  killBurst(point) {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: TEX.ring(), color: 0x7fe9ff, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      }),
    );
    ring.position.copy(point);
    ring.position.y += 0.2;
    ring.lookAt(this.camera.position.x, ring.position.y, this.camera.position.z);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, life: 0.55, max: 0.55 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.particles.spawn(
        point.x, point.y + 0.9, point.z,
        Math.cos(a) * (1.5 + Math.random()), 0.6 + Math.random() * 1.8, Math.sin(a) * (1.5 + Math.random()),
        { r: 0.35, g: 0.85, b: 1.0 }, 0.09, 0.7, 3.5, 1.6,
      );
    }
  }

  spawnBeam(point) {
    for (let i = 0; i < 30; i++) {
      this.particles.spawn(
        point.x + (Math.random() - 0.5) * 0.5,
        point.y + Math.random() * 2,
        point.z + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 0.6,
        1.2 + Math.random() * 2.4,
        (Math.random() - 0.5) * 0.6,
        { r: 0.4, g: 0.95, b: 1.0 }, 0.06, 0.8, 0.5, 0.6,
      );
    }
  }

  update(dt) {
    this.particles.update(dt);
    this.tracers.update(dt);
    this.decals.fade(dt);

    if (this.muzzleLightLife > 0) {
      this.muzzleLightLife -= dt;
      this.muzzleLight.intensity = Math.max(0, 14 * (this.muzzleLightLife / 0.05));
    }
    if (this.impactLightLife > 0) {
      this.impactLightLife -= dt;
      this.impactLight.intensity = Math.max(0, 6 * (this.impactLightLife / 0.06));
    }
    for (const f of this.flashSprites) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      f.sprite.material.opacity = k * 0.9;
      f.sprite.scale.setScalar(f.sprite.scale.x + dt * f.growth * 2.4);
      if (f.life <= 0) f.sprite.visible = false;
    }
    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      const d = this.damageNumbers[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.sp);
        d.sp.material.dispose();
        this.damageNumbers.splice(i, 1);
        continue;
      }
      const k = d.life / d.max;
      d.sp.position.y += d.vy * dt;
      d.sp.position.x += d.drift * dt;
      d.sp.material.opacity = Math.min(1, k * 2.2);
      const scale = 0.72 + (1 - k) * 0.16;
      d.sp.scale.set(scale, scale * 0.5, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.5 + k * 3.2);
      r.mesh.material.opacity = (1 - k) * 0.9;
      r.mesh.lookAt(this.camera.position.x, r.mesh.position.y, this.camera.position.z);
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        r.mesh.geometry.dispose();
        this.rings.splice(i, 1);
      }
    }
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.vel.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (c.mesh.position.y < 0.04) {
        c.mesh.position.y = 0.04;
        c.vel.y *= -0.32;
        c.vel.x *= 0.7;
        c.vel.z *= 0.7;
        c.spin.multiplyScalar(0.7);
      }
      if (c.life <= 0) c.mesh.visible = false;
    }
  }
}

// Compute an outward face normal for an AABB hit.
export function normalFromBoxHit(box, point) {
  const n = new THREE.Vector3();
  const eps = 0.03;
  if (Math.abs(point.x - box.minX) < eps) n.set(-1, 0, 0);
  else if (Math.abs(point.x - box.maxX) < eps) n.set(1, 0, 0);
  else if (Math.abs(point.y - box.minY) < eps) n.set(0, -1, 0);
  else if (Math.abs(point.y - box.maxY) < eps) n.set(0, 1, 0);
  else if (Math.abs(point.z - box.minZ) < eps) n.set(0, 0, -1);
  else if (Math.abs(point.z - box.maxZ) < eps) n.set(0, 0, 1);
  else {
    // choose nearest face
    const dx = Math.min(Math.abs(point.x - box.minX), Math.abs(point.x - box.maxX));
    const dy = Math.min(Math.abs(point.y - box.minY), Math.abs(point.y - box.maxY));
    const dz = Math.min(Math.abs(point.z - box.minZ), Math.abs(point.z - box.maxZ));
    if (dx <= dy && dx <= dz) n.set(point.x < box.x ? -1 : 1, 0, 0);
    else if (dy <= dz) n.set(0, point.y < box.y ? -1 : 1, 0);
    else n.set(0, 0, point.z < box.z ? -1 : 1);
  }
  return n;
}
