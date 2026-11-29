// Shared hit-detection math. Used by the authoritative server for damage and by
// the client for instant hit prediction / impact effects.

import { PLAYER, HEAD_MULTIPLIER } from './config.js';

const EPS = 1e-6;

export function aimVector(yaw, pitch, out = { x: 0, y: 0, z: 0 }) {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
  return out;
}

// Ray vs axis aligned box (slab method). Returns entry distance or Infinity.
export function rayBox(ox, oy, oz, dx, dy, dz, box, maxT = Infinity) {
  let tmin = 0, tmax = maxT;
  // X
  if (Math.abs(dx) < EPS) {
    if (ox < box.minX || ox > box.maxX) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  // Y
  if (Math.abs(dy) < EPS) {
    if (oy < box.minY || oy > box.maxY) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  // Z
  if (Math.abs(dz) < EPS) {
    if (oz < box.minZ || oz > box.maxZ) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin > 0 ? tmin : (tmax > 0 ? 0 : Infinity);
}

export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return Infinity;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return Infinity;
  return tca - Math.sqrt(r2 - d2);
}

export function raycastWorld(origin, dir, colliders, maxDist = 200) {
  let best = maxDist;
  let hitBox = null;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.solid) continue;
    const t = rayBox(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c, best);
    if (t < best) { best = t; hitBox = c; }
  }
  return { t: best, box: hitBox, point: { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best } };
}

// Vertical sphere-chain hitbox. `feet` is the ground position of the actor.
export function hitSpheres(feet, crouch = false) {
  const s = crouch ? 0.72 : 1;
  const headY = feet.y + (crouch ? 1.22 : 1.63);
  return {
    head: { x: feet.x, y: headY, z: feet.z, r: 0.205 },
    body: [
      { x: feet.x, y: feet.y + 0.42 * s, z: feet.z, r: 0.30 },
      { x: feet.x, y: feet.y + 0.86 * s, z: feet.z, r: 0.335 },
      { x: feet.x, y: feet.y + 1.24 * s, z: feet.z, r: 0.315 },
      { x: feet.x, y: feet.y + 1.49 * s, z: feet.z, r: 0.245 },
    ],
  };
}

export function eyeHeight(crouch = false) {
  return crouch ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight;
}

// Returns nearest player hit, or null. `players`: [{ id, x, y, z, crouch, alive }]
export function raycastPlayers(origin, dir, players, maxDist = 200, excludeId = null) {
  let best = maxDist;
  let bestHead = false;
  let bestId = null;
  let bestPoint = null;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p || p.id === excludeId || p.alive === false) continue;
    const feet = { x: p.x, y: p.y, z: p.z };
    const hb = hitSpheres(feet, !!p.crouch);
    // Broad phase: distance from ray to torso centre
    const tBody = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hb.body[1].x, hb.body[1].y, hb.body[1].z, 1.15);
    const tHead = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hb.head.x, hb.head.y, hb.head.z, hb.head.r);
    if (tBody > best && tHead > best) continue;

    let tHeadHit = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hb.head.x, hb.head.y, hb.head.z, hb.head.r);
    if (tHeadHit < best) {
      best = tHeadHit; bestHead = true; bestId = p.id;
    }
    for (let j = 0; j < hb.body.length; j++) {
      const b = hb.body[j];
      const t = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, b.x, b.y, b.z, b.r);
      if (t < best) { best = t; bestHead = false; bestId = p.id; }
    }
  }
  if (bestId == null) return null;
  bestPoint = { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best };
  return { id: bestId, t: best, head: bestHead, point: bestPoint, dist: best };
}

export function falloff(weapon, dist) {
  if (!weapon.falloffStart || dist <= weapon.falloffStart) return 1;
  const k = Math.min(1, (dist - weapon.falloffStart) / Math.max(1, weapon.falloffEnd - weapon.falloffStart));
  return 1 - (1 - (weapon.falloffMin ?? 0.7)) * k;
}

export function damageFor(weapon, dist, head, random = Math.random) {
  const base = weapon.damage * falloff(weapon, dist);
  const variance = 0.94 + random() * 0.12;
  return base * (head ? (weapon.headMul ?? HEAD_MULTIPLIER) : 1) * variance;
}

// Deterministic RNG (mulberry32) for decorative procedural work.
export function rng(seed = 1337) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
