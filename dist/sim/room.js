// Authoritative game room: 5 fighters max (bots backfill empty slots).

import { MAP, spawnPointFor } from '../shared/map.js';
import {
  PLAYER, MATCH, NET, WEAPONS, BOT_NAMES, CHAT_MAX_LEN,
  weaponForSlot, SECONDARY,
} from '../shared/config.js';
import {
  aimVector, raycastWorld, raycastPlayers, damageFor, eyeHeight, falloff,
} from '../shared/combat.js';
import { updateBot, createBrain, botRespawn, alertBot } from './bots.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

let roomCounter = 1;
let botCounter = 0;

export class Room {
  constructor(io, manager) {
    this.io = io;
    this.manager = manager;
    this.id = 'R' + (roomCounter++).toString().padStart(2, '0') + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    this.name = 'DEPOT 07 #' + roomCounter;
    this.map = MAP;
    this.players = new Map();
    this.createdAt = Date.now();
    this.lastTick = Date.now();
    this.match = this.freshMatch();
    this.tickCount = 0;
    this.chatLog = [];
    this.timer = setInterval(() => this.tick(), 1000 / NET.tickRate);
    this.closed = false;
    this.fillBots();
  }

  freshMatch() {
    const now = Date.now();
    return {
      state: 'live',
      startedAt: now,
      endsAt: now + MATCH.durationMs,
      endAt: 0,
      target: MATCH.targetKills,
      round: (this.match?.round ?? 0) + 1,
    };
  }

  get humans() {
    return [...this.players.values()].filter((p) => !p.bot);
  }

  get isFull() {
    return this.players.size >= NET.maxPlayers;
  }

  // -------------------------------------------------------------------------
  // Players
  // -------------------------------------------------------------------------
  makePlayer({ id, name, bot, primary, socketId, skill }) {
    const sp = spawnPointFor(Math.floor(Math.random() * 1000));
    const w = WEAPONS[primary] ? WEAPONS[primary] : WEAPONS.vx9;
    const sec = WEAPONS[SECONDARY];
    const p = {
      id,
      name,
      bot: !!bot,
      socketId: socketId || null,
      skill: skill ?? null,
      primary: w.id,
      slot: 1,
      x: sp.x, y: sp.y, z: sp.z,
      yaw: (sp.yaw ?? Math.atan2(-(0 - sp.x), -(0 - sp.z))) + (Math.random() - 0.5) * 0.3,
      pitch: 0,
      vel: { x: 0, y: 0, z: 0 },
      crouch: false,
      grounded: true,
      moving: false,
      alive: true,
      hp: PLAYER.maxHealth,
      spawnProtectUntil: Date.now() + MATCH.spawnProtectionMs,
      kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, damage: 0, score: 0,
      streak: 0,
      ammo: {
        1: { mag: w.mag, reserve: w.reserve },
        2: { mag: sec.mag, reserve: sec.reserve },
      },
      reloading: false,
      reloadEnd: 0,
      nextFireAt: 0,
      respawnAt: 0,
      ping: bot ? 8 + Math.floor(Math.random() * 26) : 40,
      history: [],
      brain: bot ? createBrain(skill ?? Math.floor(Math.random() * 3)) : null,
      lastInputAt: Date.now(),
      lastShotAt: 0,
      wantJump: false,
      spawnIndex: Math.floor(Math.random() * 1000),
    };
    return p;
  }

  addHuman(socket, name, primary) {
    if (this.isFull) this.kickOneBot();
    const id = socket.id;
    const p = this.makePlayer({ id, name, primary, socketId: id, bot: false });
    this.players.set(id, p);
    socket.join(this.id);
    socket.data.roomId = this.id;
    this.emit('playerJoin', { id, name, bot: false, primary: p.primary, kills: 0, deaths: 0 });
    this.sendTo(p, 'welcome', this.welcomePayload(p));
    this.broadcastChat(null, `${name} 님이 전장에 합류했습니다.`, 'system');
    return p;
  }

  fillBots() {
    while (this.players.size < NET.maxPlayers) this.addBot();
  }

  addBot() {
    botCounter++;
    const used = new Set([...this.players.values()].map((p) => p.name));
    const free = BOT_NAMES.filter((n) => !used.has(n));
    const name = (free.length ? free[Math.floor(Math.random() * free.length)] : 'BOT' + botCounter);
    const skill = Math.floor(Math.random() * 3);
    const primaries = ['vx9', 'k7', 'sg12'];
    const p = this.makePlayer({
      id: 'bot_' + botCounter,
      name,
      bot: true,
      primary: primaries[Math.floor(Math.random() * primaries.length)],
      skill,
    });
    p.ping = 6 + Math.floor(Math.random() * 30);
    this.players.set(p.id, p);
    this.emit('playerJoin', { id: p.id, name, bot: true, primary: p.primary, skill: p.skill, kills: 0, deaths: 0 });
    return p;
  }

  kickOneBot() {
    const bots = [...this.players.values()].filter((p) => p.bot);
    if (!bots.length) return;
    // prefer the lowest scoring bot so the lobby stays competitive
    bots.sort((a, b) => a.score - b.score);
    const victim = bots[0];
    this.players.delete(victim.id);
    this.emit('playerLeave', { id: victim.id, name: victim.name });
  }

  removeHuman(socketId) {
    const p = this.players.get(socketId);
    if (!p) return;
    this.players.delete(socketId);
    this.emit('playerLeave', { id: p.id, name: p.name });
    this.broadcastChat(null, `${p.name} 님이 전장을 떠났습니다.`, 'system');
    if (this.humans.length === 0) {
      this.manager.pendingEmpty.add(this.id);
    } else {
      this.fillBots();
    }
  }

  playerById(id) {
    return this.players.get(id) || null;
  }

  weaponOf(p) {
    return weaponForSlot(p.primary, p.slot);
  }

  // -------------------------------------------------------------------------
  // Networking helpers
  // -------------------------------------------------------------------------
  emit(event, payload) {
    this.io.to(this.id).emit(event, payload);
  }

  sendTo(p, event, payload) {
    if (p && p.socketId) this.io.to(p.socketId).emit(event, payload);
  }

  welcomePayload(self) {
    return {
      selfId: self.id,
      roomId: this.id,
      roomName: this.name,
      mapName: this.map.name,
      match: {
        state: this.match.state,
        endsAt: this.match.endsAt,
        target: this.match.target,
        round: this.match.round,
      },
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, bot: p.bot, skill: p.skill,
        primary: p.primary, kills: p.kills, deaths: p.deaths, score: p.score,
      })),
    };
  }

  broadcastChat(from, text, kind = 'chat') {
    const clean = String(text || '').slice(0, CHAT_MAX_LEN).replace(/[<>]/g, '');
    if (!clean.trim()) return;
    const msg = { kind, name: from ? from.name : '', text: clean, at: Date.now() };
    this.chatLog.push(msg);
    if (this.chatLog.length > 30) this.chatLog.shift();
    this.emit('chat', msg);
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  onInput(p, msg) {
    if (!p || !msg) return;
    p.lastInputAt = Date.now();
    if (typeof msg.ping === 'number') p.ping = clamp(msg.ping, 0, 500);
    if (!p.alive) return;
    p.yaw = Number.isFinite(msg.yaw) ? msg.yaw : p.yaw;
    p.pitch = clamp(Number.isFinite(msg.pitch) ? msg.pitch : p.pitch, -1.55, 1.55);
    p.crouch = !!msg.c;
    p.moving = !!msg.m;
    if (Array.isArray(msg.pos) && msg.pos.length === 3) {
      const nx = clamp(+msg.pos[0], -23, 23);
      const ny = clamp(+msg.pos[1], 0, 12);
      const nz = clamp(+msg.pos[2], -23, 23);
      if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
        // reject teleports (>3.5m between inputs, allow respawn snaps handled separately)
        if (dist3({ x: nx, y: ny, z: nz }, p) < 3.5) {
          p.x = nx; p.y = ny; p.z = nz;
        }
      }
    }
    if (Array.isArray(msg.vel)) {
      p.vel.x = clamp(+msg.vel[0] || 0, -12, 12);
      p.vel.z = clamp(+msg.vel[2] || 0, -12, 12);
    }
  }

  // -------------------------------------------------------------------------
  // Combat
  // -------------------------------------------------------------------------
  eyeOf(p) {
    return { x: p.x, y: p.y + eyeHeight(p.crouch), z: p.z };
  }

  canSee(a, b, tolerance = 0.2) {
    const o = this.eyeOf(a);
    const target = { x: b.x, y: b.y + (b.crouch ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight) * 0.82, z: b.z };
    const dx = target.x - o.x, dy = target.y - o.y, dz = target.z - o.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const dir = { x: dx / d, y: dy / d, z: dz / d };
    const world = raycastWorld(o, dir, this.map.colliders, d + 0.4);
    if (world.t < d - 0.3) return false;
    // field of view
    const fwd = aimVector(a.yaw, a.pitch);
    const dot = fwd.x * dir.x + fwd.y * dir.y + fwd.z * dir.z;
    return dot > -tolerance;
  }

  onShoot(p, msg) {
    if (!p || !p.alive || p.bot) return;
    const now = Date.now();
    const slot = msg?.slot === 2 ? 2 : 1;
    const weapon = weaponForSlot(p.primary, slot);
    const ammo = p.ammo[weapon.slot];
    if (now < p.nextFireAt - 10) return;
    if (p.reloading) return;
    if (ammo.mag <= 0) {
      this.sendTo(p, 'dryFire', { slot: weapon.slot });
      return;
    }
    ammo.mag--;
    p.nextFireAt = now + 60000 / weapon.rpm - 10;
    p.shots++;
    p.lastShotAt = now;

    const serverEye = this.eyeOf(p);
    let origin = serverEye;
    if (Array.isArray(msg.o) && msg.o.length === 3) {
      const o = { x: +msg.o[0], y: +msg.o[1], z: +msg.o[2] };
      if (Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.z) && dist3(o, serverEye) < 2.5) {
        origin = o;
      }
    }
    let dir = aimVector(p.yaw, p.pitch);
    if (Array.isArray(msg.d) && msg.d.length === 3) {
      const d = { x: +msg.d[0], y: +msg.d[1], z: +msg.d[2] };
      const len = Math.hypot(d.x, d.y, d.z);
      if (len > 0.9 && len < 1.1) dir = d;
    }

    if (weapon.pellets > 1) {
      for (let i = 0; i < weapon.pellets; i++) {
        const spreadDir = this.applySpread(dir, weapon.spreadHip * 0.55);
        this.resolveShot(p, weapon, origin, spreadDir, now, i === 0);
      }
    } else {
      this.resolveShot(p, weapon, origin, dir, now, false);
    }

    // muzzle fx to everyone else
    this.emit('fxShot', {
      i: p.id,
      o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)],
      d: [+dir.x.toFixed(3), +dir.y.toFixed(3), +dir.z.toFixed(3)],
      w: weapon.id,
    });
    this.sendTo(p, 'ammo', this.ammoState(p));
    if (p.ammo[weapon.slot].mag <= 0) this.tryAutoReload(p);
  }

  applySpread(dir, spread) {
    if (!spread) return dir;
    // build orthonormal basis
    const up = Math.abs(dir.y) > 0.95 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const right = normalize(cross(dir, up));
    const realUp = cross(right, dir);
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    return normalize({
      x: dir.x + right.x * Math.cos(a) * r + realUp.x * Math.sin(a) * r,
      y: dir.y + right.y * Math.cos(a) * r + realUp.y * Math.sin(a) * r,
      z: dir.z + right.z * Math.cos(a) * r + realUp.z * Math.sin(a) * r,
    });
  }

  rewoundTargets(now, excludeId, rewind) {
    const out = [];
    for (const p of this.players.values()) {
      if (p.id === excludeId) continue;
      const hist = p.history;
      let x = p.x, y = p.y, z = p.z, crouch = p.crouch, alive = p.alive;
      if (hist.length && rewind > 0) {
        const t = now - rewind;
        // find bracketing samples
        let a = null, b = null;
        for (let i = hist.length - 1; i >= 0; i--) {
          if (hist[i].t <= t) { a = hist[i]; b = hist[i + 1] || null; break; }
        }
        if (a && b && b.t > a.t) {
          const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
          x = a.x + (b.x - a.x) * k;
          y = a.y + (b.y - a.y) * k;
          z = a.z + (b.z - a.z) * k;
          crouch = a.crouch;
          alive = a.alive;
        } else if (a) {
          x = a.x; y = a.y; z = a.z; crouch = a.crouch; alive = a.alive;
        }
      }
      out.push({ id: p.id, x, y, z, crouch, alive });
    }
    return out;
  }

  resolveShot(shooter, weapon, origin, dir, now, isFirstPellet) {
    const rewind = clamp(shooter.ping * 0.5 + 20, 0, 220);
    const targets = this.rewoundTargets(now, shooter.id, rewind);
    const world = raycastWorld(origin, dir, this.map.colliders, 220);
    const targetList = targets.map((t) => ({
      ...t,
      // never rewind a target through cover
    }));
    const hit = raycastPlayers(origin, dir, targetList, Math.min(world.t, 220), null);
    if (!hit || hit.t > world.t) {
      return { world };
    }
    const victim = this.players.get(hit.id);
    if (!victim || !victim.alive) return { world };
    const dmg = damageFor(weapon, hit.dist, hit.head);
    this.applyDamage(shooter, victim, dmg, hit.head, weapon, hit.point, now);
    return { victim, point: hit.point, head: hit.head, world };
  }

  applyDamage(attacker, victim, dmg, head, weapon, point, now = Date.now()) {
    if (!victim.alive) return;
    if (now < victim.spawnProtectUntil && attacker.id !== victim.id) {
      // spawn shield still soaks the shot, but show feedback
      this.sendTo(attacker, 'hit', {
        tid: victim.id, dmg: 0, head: false, blocked: true,
        p: [point.x, point.y, point.z],
      });
      return;
    }
    const applied = Math.max(1, Math.round(dmg));
    victim.hp -= applied;
    victim.damage += applied;
    attacker.hits++;
    const from = this.eyeOf(attacker);
    this.sendTo(attacker, 'hit', {
      tid: victim.id, dmg: applied, head: !!head,
      p: [+point.x.toFixed(2), +point.y.toFixed(2), +point.z.toFixed(2)],
      hp: Math.max(0, victim.hp),
      kill: victim.hp <= 0,
    });
    this.sendTo(victim, 'hurt', {
      dmg: applied, hp: Math.max(0, victim.hp), head: !!head,
      by: attacker.name, byId: attacker.id,
      from: [+from.x.toFixed(2), +from.y.toFixed(2), +from.z.toFixed(2)],
      weapon: weapon.id,
    });
    if (victim.brain && victim.brain) {
      alertBot(this, victim, from);
      if (attacker.alive) {
        victim.brain.lastSeenPos = { x: attacker.x, y: attacker.y, z: attacker.z };
        victim.brain.alertUntil = now + 3000;
        victim.brain.repathAt = 0;
      }
    }
    if (victim.hp <= 0) this.onKill(attacker, victim, weapon, head, now);
  }

  onKill(killer, victim, weapon, head, now = Date.now()) {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.streak = 0;
    victim.respawnAt = now + MATCH.respawnMs;
    victim.reloading = false;
    victim.brain = victim.bot ? victim.brain : null;
    if (victim.brain) botRespawn(victim.brain);

    killer.kills++;
    killer.streak++;
    if (head) killer.headshots++;
    killer.score += (weapon.killReward || 100) + (head ? 50 : 0) + Math.min(100, killer.streak * 10);
    killer.score += 0;

    this.emit('kill', {
      k: killer.id, kn: killer.name, v: victim.id, vn: victim.name,
      w: weapon.id, h: !!head, kb: killer.bot, vb: victim.bot,
      streak: killer.streak,
    });
    if (!victim.bot) {
      this.sendTo(victim, 'died', {
        by: killer.name, byId: killer.id, weapon: weapon.id, head: !!head,
        respawnIn: MATCH.respawnMs,
      });
    }
    if (killer.brain) {
      // bots get a short "celebration" pause
      killer.brain.burstPauseUntil = now + 300;
      killer.brain.target = null;
      killer.brain.visible = false;
    }
    if (killer.kills >= this.match.target && this.match.state === 'live') {
      this.endMatch(now, 'kills', killer);
    }
  }

  botFire(bot, skill) {
    const now = Date.now();
    const weapon = this.weaponOf(bot);
    const ammo = bot.ammo[weapon.slot];
    if (ammo.mag <= 0 || bot.reloading) { this.tryAutoReload(bot); return; }
    ammo.mag--;
    bot.nextFireAt = now + 60000 / weapon.rpm;
    bot.shots++;
    bot.lastShotAt = now;
    const origin = this.eyeOf(bot);
    let dir = aimVector(bot.yaw, bot.pitch);
    const wild = skill && skill.key === 'rookie' ? 1.25 : 1;
    const moving = Math.hypot(bot.vel.x, bot.vel.z) > 0.8 ? 1.25 : 1;
    const spread = ((weapon.spreadHip || 0.02) * 0.9 + (skill?.spread || 0.05) * 0.55) * wild * moving;
    if (weapon.pellets > 1) {
      for (let i = 0; i < weapon.pellets; i++) {
        this.resolveShot(bot, weapon, origin, this.applySpread(dir, spread * 0.7), now, i === 0);
      }
    } else {
      this.resolveShot(bot, weapon, origin, this.applySpread(dir, spread), now, false);
    }
    this.emit('fxShot', {
      i: bot.id,
      o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)],
      d: [+dir.x.toFixed(3), +dir.y.toFixed(3), +dir.z.toFixed(3)],
      w: weapon.id,
    });
    if (ammo.mag <= 0) this.tryAutoReload(bot);
    // hearing: enemies near the shot get alerted
    for (const p of this.players.values()) {
      if (!p.brain || !p.alive || p.id === bot.id) continue;
      const d = Math.hypot(p.x - bot.x, p.z - bot.z);
      if (d < 26 && !p.brain.visible) {
        p.brain.lastSeenPos = { x: bot.x, y: bot.y, z: bot.z };
        p.brain.alertUntil = now + 2200;
        p.brain.repathAt = 0;
      }
    }
  }

  ammoState(p) {
    const weapon = this.weaponOf(p);
    const a = p.ammo[weapon.slot];
    return {
      slot: weapon.slot,
      weapon: weapon.id,
      mag: a.mag,
      reserve: a.reserve,
      reloading: p.reloading,
      reloadEnd: p.reloadEnd,
      reloadTime: weapon.reloadTime,
    };
  }

  startReload(p) {
    if (!p || !p.alive || p.reloading) return;
    const weapon = this.weaponOf(p);
    const a = p.ammo[weapon.slot];
    if (a.mag >= weapon.mag || a.reserve <= 0) return;
    p.reloading = true;
    p.reloadEnd = Date.now() + weapon.reloadTime * 1000;
    this.sendTo(p, 'ammo', this.ammoState(p));
    if (p.brain) p.brain.reloadStartedAt = Date.now();
  }

  tryAutoReload(p) {
    const weapon = this.weaponOf(p);
    const a = p.ammo[weapon.slot];
    if (a.mag < weapon.mag && a.reserve > 0 && !p.reloading) this.startReload(p);
  }

  finishReload(p) {
    const weapon = this.weaponOf(p);
    const a = p.ammo[weapon.slot];
    const need = weapon.mag - a.mag;
    const take = Math.min(need, a.reserve);
    a.mag += take;
    a.reserve -= take;
    p.reloading = false;
    p.reloadEnd = 0;
    this.sendTo(p, 'ammo', this.ammoState(p));
  }

  onReload(p) {
    if (!p || !p.alive) return;
    this.startReload(p);
  }

  onSwitch(p, msg) {
    if (!p || !p.alive) return;
    const slot = msg?.slot === 2 ? 2 : 1;
    if (slot === p.slot) return;
    p.slot = slot;
    p.reloading = false;
    p.reloadEnd = 0;
    p.nextFireAt = Date.now() + 300;
    this.sendTo(p, 'ammo', this.ammoState(p));
  }

  // -------------------------------------------------------------------------
  // Spawning
  // -------------------------------------------------------------------------
  pickSpawn(victim) {
    const enemies = [...this.players.values()].filter((p) => p.alive && p.id !== victim.id);
    let best = [], bestScore = -Infinity;
    for (const s of this.map.spawns) {
      let minDist = 999;
      for (const e of enemies) {
        const d = Math.hypot(e.x - s.x, e.z - s.z);
        minDist = Math.min(minDist, d);
      }
      const score = minDist + Math.random() * 2;
      if (score > bestScore) { bestScore = score; best = [s]; }
      else if (score > bestScore - 1.5) best.push(s);
    }
    const pick = best[Math.floor(Math.random() * best.length)] || this.map.spawns[0];
    return pick;
  }

  respawn(p, now = Date.now()) {
    const sp = this.pickSpawn(p);
    p.x = sp.x; p.y = sp.y; p.z = sp.z;
    p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
    p.alive = true;
    p.hp = PLAYER.maxHealth;
    p.crouch = false;
    p.grounded = true;
    p.slot = 1;
    p.reloading = false;
    p.reloadEnd = 0;
    p.nextFireAt = now + 350;
    p.spawnProtectUntil = now + MATCH.spawnProtectionMs;
    p.respawnAt = 0;
    const w = WEAPONS[p.primary] || WEAPONS.vx9;
    p.ammo = {
      1: { mag: w.mag, reserve: w.reserve },
      2: { mag: WEAPONS[SECONDARY].mag, reserve: WEAPONS[SECONDARY].reserve },
    };
    p.yaw = (sp.yaw ?? Math.atan2(-(0 - sp.x), -(0 - sp.z))) + (Math.random() - 0.5) * 0.2;
    p.pitch = 0;
    if (p.brain) botRespawn(p.brain);
    p.history = [];
    if (!p.bot) {
      this.sendTo(p, 'respawned', {
        x: sp.x, y: sp.y, z: sp.z, yaw: p.yaw, hp: p.hp,
        ammo: this.ammoState(p),
      });
    }
  }

  // -------------------------------------------------------------------------
  // Match lifecycle
  // -------------------------------------------------------------------------
  endMatch(now = Date.now(), reason = 'kills', winner = null) {
    if (this.match.state !== 'live') return;
    this.match.state = 'ended';
    this.match.endAt = now + MATCH.endScreenMs;
    const standings = [...this.players.values()]
      .sort((a, b) => b.kills - a.kills || b.score - a.score || a.deaths - b.deaths)
      .map((p) => ({
        id: p.id, name: p.name, bot: p.bot, kills: p.kills, deaths: p.deaths,
        headshots: p.headshots, score: p.score, primary: p.primary,
      }));
    this.emit('matchEnd', {
      reason,
      winner: winner ? { id: winner.id, name: winner.name, bot: winner.bot, kills: winner.kills } : (standings[0] ? { id: standings[0].id, name: standings[0].name, bot: standings[0].bot, kills: standings[0].kills } : null),
      standings,
      nextIn: MATCH.endScreenMs,
    });
    this.broadcastChat(null, '라운드 종료 — 전적을 집계합니다.', 'system');
  }

  resetMatch(now = Date.now()) {
    this.match = this.freshMatch();
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.headshots = 0; p.shots = 0; p.hits = 0;
      p.damage = 0; p.score = 0; p.streak = 0;
      this.respawn(p, now);
    }
    this.emit('matchStart', {
      match: {
        state: this.match.state, endsAt: this.match.endsAt,
        target: this.match.target, round: this.match.round,
      },
    });
    this.broadcastChat(null, `새 라운드 시작 — ${this.match.target}킬 선착.`, 'system');
  }

  // -------------------------------------------------------------------------
  // Tick
  // -------------------------------------------------------------------------
  tick() {
    const now = Date.now();
    const dt = clamp((now - this.lastTick) / 1000, 0.001, 0.12);
    this.lastTick = now;
    this.tickCount++;

    if (this.match.state === 'live' && now >= this.match.endsAt) {
      this.endMatch(now, 'time');
    }
    if (this.match.state === 'ended' && now >= this.match.endAt) {
      this.resetMatch(now);
    }

    for (const p of this.players.values()) {
      if (!p.alive) {
        if (now >= p.respawnAt && p.respawnAt > 0) this.respawn(p, now);
        continue;
      }
      if (p.reloading && now >= p.reloadEnd) this.finishReload(p);
      if (p.brain) {
        updateBot(this, p, now, dt);
        if (p.reloading) { p.moving = false; }
      }
      // push history sample (for lag compensation)
      p.history.push({ t: now, x: p.x, y: p.y, z: p.z, crouch: p.crouch, alive: p.alive });
      if (p.history.length > 32) p.history.shift();
      if (p.bot) {
        if (p.ammo[this.weaponOf(p).slot].mag <= 0 && !p.reloading) this.tryAutoReload(p);
      } else if (now - p.lastInputAt > 15000) {
        // stale client: freeze
        p.moving = false;
        p.vel.x = 0; p.vel.z = 0;
      }
    }

    this.broadcastSnapshot(now);
  }

  broadcastSnapshot(now) {
    const players = [];
    for (const p of this.players.values()) {
      players.push({
        i: p.id,
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2),
        yw: +p.yaw.toFixed(3), pt: +p.pitch.toFixed(3),
        a: p.alive ? 1 : 0,
        c: p.crouch ? 1 : 0,
        m: p.moving ? 1 : 0,
        hp: Math.max(0, Math.round(p.hp)),
        w: p.slot,
        sp: now < p.spawnProtectUntil ? 1 : 0,
        st: p.streak,
      });
    }
    const snap = {
      t: now,
      p: players,
      m: {
        state: this.match.state,
        endsAt: this.match.endsAt,
        target: this.match.target,
        round: this.match.round,
      },
    };
    if (this.tickCount % 5 === 0) {
      snap.s = [...this.players.values()].map((p) => ({
        i: p.id, k: p.kills, d: p.deaths, hs: p.headshots, sc: p.score,
        nm: p.name, b: p.bot ? 1 : 0, w: p.primary,
      }));
    }
    this.emit('snap', snap);
  }

  dispose() {
    this.closed = true;
    clearInterval(this.timer);
  }
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
