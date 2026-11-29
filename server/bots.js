// Bot soldiers. They path across the arena, take angles, strafe, burst-fire,
// reload and react to gunfire around them.

import { WEAPONS, PLAYER, MATCH } from '../shared/config.js';
import { eyeHeight } from '../shared/combat.js';
import { NAV, nearestNode, findPath, randomNode, surfaceHeightAt } from '../shared/nav.js';
import { moveActor } from '../shared/physics.js';

const SKILLS = [
  { key: 'rookie', label: '신입', reaction: 620, aimSpeed: 2.1, aimError: 0.135, spread: 0.075, headBias: 0.05, speed: 3.6, fov: 1.00 },
  { key: 'veteran', label: '베테랑', reaction: 470, aimSpeed: 3.0, aimError: 0.095, spread: 0.058, headBias: 0.11, speed: 3.95, fov: 1.08 },
  { key: 'elite', label: '정예', reaction: 360, aimSpeed: 4.0, aimError: 0.068, spread: 0.045, headBias: 0.17, speed: 4.2, fov: 1.15 },
];

let seedCounter = 1;

export function createBrain(level = 1) {
  const skill = SKILLS[Math.min(SKILLS.length - 1, Math.max(0, level))];
  return {
    skill,
    seed: seedCounter++ * 12.9898,
    target: null,
    visible: false,
    reactAt: 0,
    acquiredAt: 0,
    burstCount: 0,
    lastSeen: -Infinity,
    lastSeenPos: null,
    nextShotAt: 0,
    burstLeft: 0,
    burstPauseUntil: 0,
    strafeDir: Math.random() < 0.5 ? 1 : -1,
    strafeUntil: 0,
    crouch: false,
    crouchUntil: 0,
    path: [],
    pathIdx: 0,
    goalNode: -1,
    repathAt: 0,
    patrolNode: -1,
    stuckCheck: null,
    jumpAt: 0,
    alertUntil: 0,
  };
}

export function botRespawn(brain) {
  brain.target = null;
  brain.visible = false;
  brain.reactAt = 0;
  brain.acquiredAt = 0;
  brain.burstCount = 0;
  brain.lastSeen = -Infinity;
  brain.lastSeenPos = null;
  brain.burstLeft = 0;
  brain.path = [];
  brain.pathIdx = 0;
  brain.goalNode = -1;
  brain.patrolNode = -1;
  brain.stuckCheck = null;
  brain.crouch = false;
  brain.crouchUntil = 0;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function yawPitchTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len) };
}

export function updateBot(room, bot, now, dt) {
  if (!bot.alive) return;
  const brain = bot.brain;
  const skill = brain.skill;
  const weapon = room.weaponOf(bot);

  // ---------------- perception ----------------
  let target = null;
  let bestDist = Infinity;
  const tracking = brain.target && now - brain.lastSeen < 2400 ? room.playerById(brain.target) : null;
  for (const other of room.players.values()) {
    if (other.id === bot.id || !other.alive) continue;
    // freshly spawned operators are ignored for a moment so nobody dies on spawn
    if (now < (other.spawnProtectUntil || 0) + 350) continue;
    const d = Math.hypot(other.x - bot.x, other.z - bot.z);
    if (d > 62) continue;
    const dx = other.x - bot.x, dz = other.z - bot.z;
    const len = Math.hypot(dx, dz) || 1;
    const facing = (dx * -Math.sin(bot.yaw) + dz * -Math.cos(bot.yaw)) / len;
    // peripheral vision: narrow cone, wider up close, plus short-term target memory
    const cone = d < 3.2 ? -0.5 : Math.cos(skill.fov);
    const seenBefore = tracking && tracking.id === other.id;
    if (facing < cone && !seenBefore) continue;
    if (!room.canSee(bot, other, 0.35)) continue;
    // slight preference for whoever is closest / already engaged
    const score = d - (other.id === brain.target ? 5 : 0);
    if (score < bestDist) { bestDist = score; target = other; }
  }

  if (target) {
    if (brain.target !== target.id) {
      brain.reactAt = now + skill.reaction * (0.95 + Math.random() * 0.6);
      brain.acquiredAt = now;
      brain.burstCount = 0;
    }
    brain.target = target.id;
    brain.visible = true;
    brain.lastSeen = now;
    brain.lastSeenPos = { x: target.x, y: target.y, z: target.z };
  } else {
    brain.visible = false;
    if (brain.target && (now - brain.lastSeen > 3500 || !room.playerById(brain.target)?.alive)) {
      brain.target = null;
    }
  }

  const enemy = brain.target ? room.playerById(brain.target) : null;
  const enemyAlive = enemy && enemy.alive;

  // ---------------- aiming ----------------
  let desired = null;
  if (enemyAlive && (brain.visible || now - brain.lastSeen < 1200)) {
    const aimHead = Math.random() < 0.5 ? skill.headBias : 0;
    const eye = eyeHeight(bot.crouch);
    const aimY = brain.visible
      ? enemy.y + (enemy.crouch ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight) * (1 - aimHead) + 0.1
      : brain.lastSeenPos.y + eye * 0.9;
    const noiseT = now * 0.001 + brain.seed;
    const dist = Math.hypot(enemy.x - bot.x, enemy.z - bot.z);
    const settle = Math.exp(-(now - (brain.acquiredAt || 0)) / 650);
    const moveErr = 1 + Math.min(1.5, Math.hypot(bot.vel?.x || 0, bot.vel?.z || 0) * 0.28);
    const errScale = skill.aimError * moveErr * (1 + settle * 2.4 + dist * 0.003);
    desired = {
      x: (brain.visible ? enemy.x : brain.lastSeenPos.x) + (Math.sin(noiseT * 2.3) * 0.7 + Math.sin(noiseT * 6.1 + 1.7) * 0.3) * errScale * dist * 0.62,
      y: aimY + (Math.cos(noiseT * 3.4) * 0.75 + Math.cos(noiseT * 7.7) * 0.25) * errScale * dist * 0.4,
      z: (brain.visible ? enemy.z : brain.lastSeenPos.z) + (Math.cos(noiseT * 1.9) * 0.7 + Math.cos(noiseT * 5.3 + 0.6) * 0.3) * errScale * dist * 0.62,
    };
  } else if (now < brain.alertUntil && brain.lastSeenPos) {
    desired = { x: brain.lastSeenPos.x, y: bot.y + 1.4, z: brain.lastSeenPos.z };
  }

  if (desired) {
    const want = yawPitchTo({ x: bot.x, y: bot.y + eyeHeight(bot.crouch), z: bot.z }, desired);
    const turn = skill.aimSpeed * dt;
    const dYaw = wrapAngle(want.yaw - bot.yaw);
    const dPitch = want.pitch - bot.pitch;
    bot.yaw = wrapAngle(bot.yaw + Math.sign(dYaw) * Math.min(Math.abs(dYaw), turn));
    bot.pitch += Math.sign(dPitch) * Math.min(Math.abs(dPitch), turn * 0.75);
    bot.pitch = Math.max(-1.1, Math.min(1.1, bot.pitch));
  }

  // ---------------- shooting ----------------
  const angleOk = desired
    ? Math.abs(wrapAngle(yawPitchTo({ x: bot.x, y: bot.y + eyeHeight(bot.crouch), z: bot.z }, desired).yaw - bot.yaw)) < 0.07
    : false;
  const settled = now - (brain.acquiredAt || 0) > skill.reaction * 0.55;
  const canFire = brain.visible && enemyAlive && angleOk && settled && now >= brain.reactAt &&
    now >= brain.nextShotAt && now >= brain.burstPauseUntil && !bot.reloading &&
    bestDist < 46;
  if (canFire) {
    if (brain.burstLeft <= 0) {
      brain.burstCount++;
      brain.burstLeft = weapon.pellets > 1 ? 1 : 2 + Math.floor(Math.random() * 4);
    }
    const interval = 60 / weapon.rpm;
    brain.nextShotAt = now + interval * 1.08;
    brain.burstLeft--;
    if (brain.burstLeft <= 0) {
      const wild = brain.burstCount % 5 === 0;
      brain.burstPauseUntil = now + (wild ? 900 : 420) + Math.random() * 620;
    }
    room.botFire(bot, skill);
  }

  // ---------------- movement ----------------
  let moveDir = null;   // {x,z}
  let wantCrouch = false;
  let runSpeed = skill.speed;
  const eye = eyeHeight(bot.crouch);

  if (brain.visible && enemyAlive) {
    const d = Math.hypot(enemy.x - bot.x, enemy.z - bot.z);
    const preferred = weapon.cls === 'SG' ? 6 : weapon.cls === 'SMG' ? 9 : 14;
    const dx = (enemy.x - bot.x) / (d || 1);
    const dz = (enemy.z - bot.z) / (d || 1);
    if (now > brain.strafeUntil) {
      brain.strafeDir = Math.random() < 0.5 ? -1 : 1;
      brain.strafeUntil = now + 500 + Math.random() * 900;
    }
    if (d > preferred + 4) moveDir = { x: dx, z: dz };
    else if (d < preferred - 3) moveDir = { x: -dx, z: -dz };
    else moveDir = { x: -dz * brain.strafeDir, z: dx * brain.strafeDir };
    // occasional crouch for accuracy
    if (now > brain.crouchUntil && Math.random() < 0.004) brain.crouchUntil = now + 700 + Math.random() * 700;
    wantCrouch = now < brain.crouchUntil;
    if (wantCrouch) runSpeed *= 0.6;
  } else if (brain.lastSeenPos && now - brain.lastSeen < 6000) {
    moveDir = toward(bot, brain.lastSeenPos);
    runSpeed *= 1.05;
  } else {
    if (brain.patrolNode < 0 || (now > brain.repathAt && near(bot, NAV[brain.patrolNode], 1.2))) {
      const n = randomNode();
      brain.patrolNode = n.id;
      brain.goalNode = -1;
      brain.repathAt = now + 8000;
    }
    moveDir = toward(bot, NAV[brain.patrolNode]);
  }

  // path planning toward the current goal (or patrol target)
  const goalPos = brain.visible && enemyAlive
    ? { x: enemy.x, y: enemy.y, z: enemy.z }
    : (brain.lastSeenPos && now - brain.lastSeen < 6000 ? brain.lastSeenPos : NAV[brain.patrolNode]);
  if (goalPos && now >= brain.repathAt) {
    const goalNodeId = nearestNode({ x: goalPos.x, y: goalPos.y, z: goalPos.z });
    if (goalNodeId >= 0 && (brain.goalNode !== goalNodeId || brain.path.length === 0)) {
      const from = nearestNode({ x: bot.x, y: bot.y, z: bot.z });
      brain.path = findPath(from, goalNodeId);
      brain.pathIdx = 0;
      brain.goalNode = goalNodeId;
    }
    brain.repathAt = now + 900 + Math.random() * 500;
  }

  // follow the path when we have one, unless we're already in a close-range dance
  let steer = moveDir;
  if (brain.path && brain.path.length > 0 && !(brain.visible && enemyAlive && bestDist < 9)) {
    while (brain.pathIdx < brain.path.length && near(bot, brain.path[brain.pathIdx], 0.8)) brain.pathIdx++;
    const wp = brain.path[Math.min(brain.pathIdx, brain.path.length - 1)];
    if (wp) steer = toward(bot, wp);
  }

  const accel = (steer ? 26 : 18) * dt;
  bot.vel.x += ((steer ? steer.x : 0) * runSpeed - bot.vel.x) * Math.min(1, accel);
  bot.vel.z += ((steer ? steer.z : 0) * runSpeed - bot.vel.z) * Math.min(1, accel);
  if (!steer) {
    bot.vel.x *= 0.85;
    bot.vel.z *= 0.85;
  }

  // jump over low cover when stuck
  const speedNow = Math.hypot(bot.vel.x, bot.vel.z);
  if (!brain.stuckCheck) brain.stuckCheck = { x: bot.x, z: bot.z, at: now };
  if (now - brain.stuckCheck.at > 1100) {
    const moved = Math.hypot(bot.x - brain.stuckCheck.x, bot.z - brain.stuckCheck.z);
    if (moved < 0.55 && steer && speedNow > 0.5) {
      if (now > brain.jumpAt) { bot.wantJump = true; brain.jumpAt = now + 700; }
      brain.repathAt = 0;
      if (Math.random() < 0.5) { bot.vel.x += (Math.random() - 0.5) * 2.4; bot.vel.z += (Math.random() - 0.5) * 2.4; }
    }
    brain.stuckCheck = { x: bot.x, z: bot.z, at: now };
  }

  bot.crouch = wantCrouch;
  const height = bot.crouch ? PLAYER.crouchHeight : PLAYER.height;
  const res = moveActor(bot, bot.vel, dt, room.map.colliders, {
    radius: PLAYER.radius,
    height,
    stepHeight: PLAYER.stepHeight,
    gravity: PLAYER.gravity,
    grounded: bot.grounded,
    jump: !!bot.wantJump,
  });
  bot.grounded = res.grounded;
  bot.wantJump = false;
  bot.moving = Math.hypot(bot.vel.x, bot.vel.z) > 0.4;
}

function toward(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  return { x: dx / d, z: dz / d };
}

function near(a, b, r) {
  if (!b) return true;
  return Math.hypot(a.x - b.x, a.z - b.z) < r && Math.abs(a.y - (b.y ?? 0)) < 1.6;
}

export function alertBot(room, bot, from) {
  const brain = bot.brain;
  if (!brain) return;
  if (!brain.visible && from) {
    brain.lastSeenPos = { x: from.x, y: from.y, z: from.z };
    brain.alertUntil = Date.now() + 2600;
    brain.repathAt = 0;
  }
}
