// Shared capsule-vs-AABB movement so the browser and server agree on where a
// body can go. Positions are FEET positions (y = ground contact height).

import { PLAYER } from './config.js';

function overlapsXZ(c, x, z, r) {
  return x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;
}

export function supportHeightAt(colliders, x, z, radius, maxTop) {
  let best = 0;
  for (const c of colliders) {
    if (!c.solid) continue;
    if (c.maxY > maxTop) continue;
    if (!overlapsXZ(c, x, z, radius * 0.85)) continue;
    if (c.maxY > best) best = c.maxY;
  }
  return best;
}

export function blockedAt(colliders, x, y, z, radius, height) {
  for (const c of colliders) {
    if (!c.solid) continue;
    if (!overlapsXZ(c, x, z, radius)) continue;
    if (c.minY < y + height - 0.02 && c.maxY > y + 0.02) return true;
  }
  return false;
}

/**
 * Move an actor for one frame.
 * pos  {x,y,z} feet position (mutated)
 * vel  {x,y,z} velocity (mutated)
 * opts { radius, height, stepHeight, gravity, grounded, jump }
 */
export function moveActor(pos, vel, dt, colliders, opts = {}) {
  const radius = opts.radius ?? PLAYER.radius;
  const height = opts.height ?? PLAYER.height;
  const step = opts.stepHeight ?? PLAYER.stepHeight;
  const gravity = opts.gravity ?? PLAYER.gravity;
  let grounded = !!opts.grounded;

  // ---- horizontal, sub-stepped ----
  let moveX = vel.x * dt;
  let moveZ = vel.z * dt;
  const dist = Math.hypot(moveX, moveZ);
  const sub = Math.max(1, Math.ceil(dist / 0.18));
  moveX /= sub; moveZ /= sub;

  for (let s = 0; s < sub; s++) {
    // X axis
    if (moveX !== 0) {
      const nx = pos.x + moveX;
      if (!sweepBlocked(colliders, nx, pos.y, pos.z, radius, height, step)) pos.x = nx;
      else vel.x = 0;
    }
    // Z axis
    if (moveZ !== 0) {
      const nz = pos.z + moveZ;
      if (!sweepBlocked(colliders, pos.x, pos.y, nz, radius, height, step)) pos.z = nz;
      else vel.z = 0;
    }
  }

  // ---- vertical ----
  if (opts.jump && grounded) {
    vel.y = opts.jumpVelocity ?? PLAYER.jumpVelocity;
    grounded = false;
  }
  vel.y -= gravity * dt;
  let ny = pos.y + vel.y * dt;

  const ceiling = opts.ceiling ?? 200;
  // head bump against boxes above
  const headY = pos.y + height;
  if (vel.y > 0) {
    for (const c of colliders) {
      if (!c.solid) continue;
      if (!overlapsXZ(c, pos.x, pos.z, radius)) continue;
      if (c.minY >= headY - 0.02 && c.minY <= ny + height) {
        ny = c.minY - height - 0.02;
        vel.y = 0;
        break;
      }
    }
  }

  const support = supportHeightAt(colliders, pos.x, pos.z, radius, pos.y + (grounded ? step + 0.02 : 0.06));
  if (ny <= support) {
    ny = support;
    vel.y = 0;
    grounded = true;
  } else if (grounded && ny - support < 0.12) {
    // stick to stairs when running down them
    ny = support;
    vel.y = 0;
    grounded = true;
  } else {
    grounded = false;
  }

  pos.y = ny;
  // world bounds
  const limit = 22.6;
  pos.x = Math.max(-limit, Math.min(limit, pos.x));
  pos.z = Math.max(-limit, Math.min(limit, pos.z));
  if (pos.y < 0) { pos.y = 0; vel.y = 0; grounded = true; }
  if (pos.y > ceiling) { pos.y = ceiling; vel.y = Math.min(0, vel.y); }

  return { grounded, support };
}

function sweepBlocked(colliders, x, y, z, radius, height, step) {
  for (const c of colliders) {
    if (!c.solid) continue;
    if (!overlapsXZ(c, x, z, radius)) continue;
    // Low obstacles can be walked over (step up) unless we are airborne above them already.
    if (c.maxY <= y + step) continue;
    if (c.minY >= y + height - 0.02) continue;
    return true;
  }
  return false;
}

// Simple ground query used for spawning/loot placement.
export function groundHeight(colliders, x, z) {
  return supportHeightAt(colliders, x, z, 0.1, 5);
}
