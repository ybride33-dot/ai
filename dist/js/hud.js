// DOM HUD: vitals, ammo, crosshair, killfeed, scoreboard, radar, overlays.
import { WEAPONS } from '../shared/config.js';
import { MAP } from '../shared/map.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export class HUD {
  constructor() {
    this.root = $('hud');
    this.el = {
      timer: $('match-timer'),
      target: $('hud-target'),
      round: $('hud-round'),
      leader: $('match-leader'),
      fps: $('fps'),
      ping: $('ping'),
      room: $('hud-room'),
      name: $('hud-name'),
      kd: $('hud-kd'),
      hp: $('health-num'),
      hpBar: $('health-bar'),
      ammoMag: $('ammo-mag'),
      ammoRes: $('ammo-reserve'),
      weaponName: $('weapon-name'),
      weaponClass: $('weapon-class'),
      weaponSlot: $('weapon-slot'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      reload: $('reload-indicator'),
      killfeed: $('killfeed'),
      banner: $('kill-banner'),
      bannerMain: $('kb-main'),
      bannerName: $('kb-name'),
      bannerSub: $('kb-sub'),
      streak: $('streak-banner'),
      toast: $('objective-toast'),
      dmgArcs: $('damage-arcs'),
      death: $('respawn'),
      deathBy: $('death-by'),
      deathCount: $('respawn-count'),
      deathHint: $('death-hint'),
      scoreboard: $('scoreboard'),
      sbBody: $('scoreboard-body'),
      sbTimer: $('sb-timer'),
      dashDmg: $('damage-vignette'),
      lowHp: $('low-health'),
      hitFlash: $('hit-flash'),
      chatLog: $('chat-log'),
      chatWrap: $('chat-wrap'),
      chatInput: $('chat-input'),
      radar: $('radar'),
      slots: [...document.querySelectorAll('#weapon-panel .ws')],
      respawn: $('respawn'),
    };
    this.bannerTimer = null;
    this.streakTimer = null;
    this.toastTimer = null;
    this.killEntries = [];
    this.pings = [];
    this.chatLines = [];
    this.scoreboardOn = false;
    this.radarCtx = this.el.radar.getContext('2d');
    this.damageFlash = 0;
    this.selfId = null;
    this.lastHp = 100;
    this.crosshairColor = '#4ff0ff';
    this.radarAngle = 0;
    this.leader = '';
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  setSelf(id) { this.selfId = id; }

  setNames(name, room) {
    this.el.name.textContent = name || 'OPERATOR';
    if (room) this.el.room.textContent = room;
  }

  setTarget(n) { this.el.target.textContent = n; }
  setRound(n) { this.el.round.textContent = n; }

  updateMatch(match) {
    if (!match) return;
    this.el.timer.textContent = fmtTime(match.endsAt - Date.now());
    if (this.el.sbTimer) this.el.sbTimer.textContent = fmtTime(match.endsAt - Date.now());
  }

  setLeader(name, kills) {
    if (!name) return;
    const label = `${name} · ${kills}`;
    if (label !== this.leader) {
      this.leader = label;
      this.el.leader.textContent = label;
    }
  }

  setVitals(hp, kills = 0, deaths = 0) {
    hp = clamp(Math.round(hp), 0, 100);
    this.el.hp.textContent = hp;
    this.el.hpBar.style.width = hp + '%';
    this.el.hpBar.classList.toggle('low', hp <= 35);
    this.el.lowHp.classList.toggle('on', hp <= 35 && hp > 0);
    this.el.hp.style.color = hp <= 25 ? '#ff8f80' : '#f4feff';
    const kd = kills / Math.max(1, deaths);
    this.el.kd.textContent = `${kd.toFixed(1)} K/D`;
    this.lastHp = hp;
  }

  setAmmo(weapons) {
    const w = weapons.weapon;
    const mag = weapons.mag;
    const reserve = weapons.reserve;
    this.el.ammoMag.textContent = mag;
    this.el.ammoMag.classList.toggle('empty', mag === 0);
    this.el.ammoRes.textContent = reserve;
    this.el.weaponName.textContent = `${w.name} ${w.codename}`;
    this.el.weaponClass.textContent = w.cls;
    this.el.weaponSlot.textContent = weapons.slot;
    this.el.slots.forEach((s) => s.classList.toggle('active', Number(s.dataset.slot) === weapons.slot));
    this.el.reload.classList.toggle('show', weapons.reloading);
  }

  reloadProgress(k) {
    this.el.reload.style.setProperty('--rp', `${clamp(k, 0, 1) * 100}%`);
  }

  setCrosshair(spreadPx, ads) {
    const gap = clamp(7 + spreadPx * 0.9, 7, 62);
    this.el.crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
    this.root.classList.toggle('ads', !!ads);
  }

  setCrosshairColor(hex) {
    this.crosshairColor = hex;
    document.documentElement.style.setProperty('--ch', hex);
  }

  hitmarker(head = false, blocked = false) {
    const hm = this.el.hitmarker;
    hm.classList.remove('hit');
    hm.classList.toggle('head', head);
    hm.classList.toggle('blocked', blocked);
    void hm.offsetWidth;
    hm.classList.add('hit');
    if (head) this.el.hitmarker.style.opacity = '1';
  }

  damageDirection(angle, intensity = 1) {
    const arc = document.createElement('div');
    arc.className = 'dmg-arc';
    arc.style.transform = `rotate(${angle}rad)`;
    arc.style.opacity = String(clamp(0.35 + intensity * 0.5, 0.35, 1));
    this.el.dmgArcs.appendChild(arc);
    setTimeout(() => arc.remove(), 1100);
    this.damageFlash = Math.min(1, this.damageFlash + 0.55);
    this.el.dashDmg.style.opacity = String(this.damageFlash);
  }

  tickDamage(dt) {
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
      this.el.dashDmg.style.opacity = String(this.damageFlash * 0.85);
    }
    if (this.hitFlashT > 0) {
      this.hitFlashT -= dt;
      if (this.hitFlashT <= 0) this.el.hitFlash.classList.remove('on');
    }
  }

  flashHit() {
    this.el.hitFlash.classList.add('on');
    this.hitFlashT = 0.12;
  }

  banner(main, name, sub = '', duration = 1700) {
    this.el.bannerMain.textContent = main;
    this.el.bannerName.textContent = name || '';
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.el.banner.classList.remove('show'), duration);
  }

  streak(text) {
    this.el.streak.textContent = text;
    this.el.streak.classList.add('show');
    clearTimeout(this.streakTimer);
    this.streakTimer = setTimeout(() => this.el.streak.classList.remove('show'), 2100);
  }

  toast(text, duration = 2400) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), duration);
  }

  addKill({ killer, victim, head, selfId, weapon, botKiller, botVictim }) {
    const shortWeapon = WEAPONS[weapon]?.name || 'VX-9';
    const div = document.createElement('div');
    div.className = 'kf';
    const selfKill = killer === selfId;
    const selfDeath = victim === selfId;
    if (selfDeath) div.classList.add('out');
    if (selfKill) div.classList.add('self');
    div.innerHTML = `<span class="kf-k" style="color:${selfKill ? '#ffd166' : '#eafcff'}">${escapeHtml(killer)}</span>
      <span class="kf-w">[${escapeHtml(shortWeapon)}]</span>
      <span class="kf-v">${escapeHtml(victim)}</span>
      ${head ? '<span class="kf-h">HS</span>' : ''}`;
    this.el.killfeed.appendChild(div);
    this.killEntries.push(div);
    if (this.killEntries.length > 6) {
      const old = this.killEntries.shift();
      old.remove();
    }
    setTimeout(() => {
      div.style.transition = 'opacity .4s';
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 400);
    }, 5600);
  }

  showDeath(by, head) {
    this.el.deathBy.textContent = by || 'UNKNOWN';
    this.el.death.classList.add('show');
    this.el.deathHint.textContent = head ? 'HEADSHOT · 2x DAMAGE' : 'ELIMINATED · RESPAWNING';
    this.el.deathCount.textContent = '3';
  }

  setRespawnCount(sec) {
    this.el.deathCount.textContent = Math.max(0, Math.ceil(sec));
  }

  hideDeath() {
    this.el.death.classList.remove('show');
  }

  toggleScoreboard(force) {
    this.scoreboardOn = force ?? !this.scoreboardOn;
    this.el.scoreboard.classList.toggle('hidden', !this.scoreboardOn);
  }

  updateScoreboard(players, selfId, match) {
    if (!players) return;
    const sorted = [...players].sort((a, b) => b.kills - a.kills || b.score - a.score || a.deaths - b.deaths);
    let html = '';
    sorted.forEach((p, i) => {
      const self = p.id === selfId;
      html += `<div class="sb-row${self ? ' self' : ''}">
        <span class="rank">${String(i + 1).padStart(2, '0')}</span>
        <span class="op">${escapeHtml(p.name)}${p.bot ? '<span class="bot-tag">BOT</span>' : ''}</span>
        <span class="num" style="color:#eafcff">${p.kills}</span>
        <span class="num">${p.deaths}</span>
        <span class="num" style="color:var(--amber)">${p.headshots}</span>
        <span class="num score">${p.score}</span>
        <span class="num ping">${p.ping ?? (p.bot ? 14 : 42)}ms</span>
      </div>`;
    });
    this.el.sbBody.innerHTML = html;
    if (match) this.el.sbTimer.textContent = fmtTime(match.endsAt - Date.now());
  }

  updatePauseStats(stats) {
    const box = document.getElementById('pause-stats');
    if (!box) return;
    box.innerHTML = `
      <div><span>KILLS</span><b>${stats.kills}</b></div>
      <div><span>DEATHS</span><b>${stats.deaths}</b></div>
      <div><span>HEADSHOTS</span><b>${stats.headshots}</b></div>
      <div><span>SCORE</span><b>${stats.score}</b></div>`;
  }

  setFps(fps, ping) {
    this.el.fps.textContent = Math.round(fps);
    this.el.ping.textContent = Math.round(ping ?? 0);
  }

  addChat(name, text, kind = 'chat') {
    const div = document.createElement('div');
    div.className = 'chat-line' + (kind === 'system' ? ' sys' : '');
    if (kind === 'system') div.textContent = text;
    else div.innerHTML = `<b>${escapeHtml(name)}</b><em>:</em> ${escapeHtml(text)}`;
    this.el.chatLog.appendChild(div);
    this.chatLines.push(div);
    while (this.chatLines.length > 5) this.chatLines.shift().remove();
    setTimeout(() => {
      div.style.transition = 'opacity .6s';
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 600);
    }, 11000);
  }

  showChatInput(on) {
    this.el.chatWrap.classList.toggle('hidden', !on);
    if (on) {
      this.el.chatInput.value = '';
      this.el.chatInput.focus();
    } else {
      this.el.chatInput.blur();
    }
  }

  addPing(x, z, kind = 'shot') {
    this.pings.push({ x, z, at: performance.now(), kind });
    if (this.pings.length > 24) this.pings.shift();
  }

  drawRadar(player, dt) {
    const ctx = this.radarCtx;
    const size = 220;
    const half = size / 2;
    const now = performance.now();
    const scale = (half - 13) / (MAP.half + 2);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = 'rgba(3, 10, 16, 0.92)';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);

    // arena plate
    const plate = MAP.half * scale;
    ctx.fillStyle = 'rgba(20, 52, 66, 0.55)';
    ctx.fillRect(-plate, -plate, plate * 2, plate * 2);

    // grid
    ctx.strokeStyle = 'rgba(96, 206, 234, 0.09)';
    ctx.lineWidth = 1;
    for (let g = -MAP.half + 4; g < MAP.half; g += 8) {
      ctx.beginPath(); ctx.moveTo(g * scale, -plate); ctx.lineTo(g * scale, plate); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-plate, g * scale); ctx.lineTo(plate, g * scale); ctx.stroke();
    }

    // structures, brighter with height
    for (const c of MAP.colliders) {
      const h = c.maxY - c.minY;
      if (h < 0.7) continue;
      const a = 0.07 + Math.min(0.3, h * 0.045);
      ctx.fillStyle = c.maxY > 2.4 ? `rgba(128, 210, 236, ${a})` : `rgba(112, 186, 212, ${a * 0.7})`;
      ctx.fillRect(c.minX * scale, c.minZ * scale, c.w * scale, c.d * scale);
    }

    // damage / gunfire pings
    for (const p of this.pings) {
      const age = (now - p.at) / 1000;
      if (age > 4) continue;
      const a = clamp(1 - age / 4, 0, 1);
      const col = p.kind === 'hit' ? '255, 200, 87' : '255, 106, 70';
      ctx.beginPath();
      ctx.arc(p.x * scale, p.z * scale, 4 + age * 5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col}, ${a * 0.8})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x * scale, p.z * scale, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${col}, ${a})`;
      ctx.fill();
    }

    // player arrow
    if (player) {
      const px = player.pos.x * scale;
      const pz = player.pos.z * scale;
      const dx = -Math.sin(player.yaw);
      const dz = -Math.cos(player.yaw);
      const nx = -dz;
      const nz = dx;
      // facing cone
      const ang = Math.atan2(dz, dx);
      ctx.beginPath();
      ctx.moveTo(px, pz);
      ctx.arc(px, pz, 24, ang - 0.46, ang + 0.46);
      ctx.closePath();
      const cone = ctx.createRadialGradient(px, pz, 2, px, pz, 24);
      cone.addColorStop(0, 'rgba(96, 240, 255, 0.30)');
      cone.addColorStop(1, 'rgba(96, 240, 255, 0)');
      ctx.fillStyle = cone;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px + dx * 8.5, pz + dz * 8.5);
      ctx.lineTo(px - dx * 5 + nx * 5, pz - dz * 5 + nz * 5);
      ctx.lineTo(px - dx * 2.4, pz - dz * 2.4);
      ctx.lineTo(px - dx * 5 - nx * 5, pz - dz * 5 - nz * 5);
      ctx.closePath();
      ctx.fillStyle = '#9ffaff';
      ctx.shadowColor = '#4ff0ff';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    ctx.restore();

    // sweep
    this.radarAngle += dt * 0.85;
    const g = ctx.createConicGradient ? ctx.createConicGradient(this.radarAngle, half, half) : null;
    if (g) {
      g.addColorStop(0, 'rgba(79, 240, 255, 0.10)');
      g.addColorStop(0.13, 'rgba(79, 240, 255, 0.02)');
      g.addColorStop(0.5, 'rgba(79, 240, 255, 0)');
      g.addColorStop(1, 'rgba(79, 240, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
    ctx.restore();

    // outer ring + north markers
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(96, 220, 245, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(150, 230, 245, 0.55)';
    ctx.font = '600 9px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', half, 13);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(half + Math.sin(a) * (half - 2), half - Math.cos(a) * (half - 2), 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    this.pings = this.pings.filter((p) => now - p.at < 4200);
  }

  showMatchEnd(payload, selfId) {
    const { winner, standings, reason } = payload;
    document.getElementById('end-kicker').textContent = reason === 'time' ? 'TIME EXPIRED' : 'KILL TARGET REACHED';
    document.getElementById('end-title').textContent = winner && winner.id === selfId ? '승리' : '작전 종료';
    document.getElementById('end-winner').innerHTML = winner
      ? `최고 성과 <b>${escapeHtml(winner.name)}</b> · ${winner.kills} 킬`
      : '';
    let html = `<div class="end-row head"><span>#</span><span>OPERATOR</span><span>K</span><span>D</span><span>HS</span><span>SCORE</span></div>`;
    standings.forEach((p, i) => {
      html += `<div class="end-row${p.id === selfId ? ' self' : ''}">
        <span class="rank">${String(i + 1).padStart(2, '0')}</span>
        <span>${escapeHtml(p.name)}${p.bot ? ' <span style="opacity:.5;font-size:8px">BOT</span>' : ''}</span>
        <span class="num">${p.kills}</span>
        <span class="num">${p.deaths}</span>
        <span class="num" style="color:var(--amber)">${p.headshots}</span>
        <span class="num" style="color:var(--cyan)">${p.score}</span>
      </div>`;
    });
    document.getElementById('end-table').innerHTML = html;
    document.getElementById('match-end').classList.remove('hidden');
    this.setNextRound(9);
  }

  hideMatchEnd() {
    document.getElementById('match-end').classList.add('hidden');
  }

  setNextRound(sec) {
    const el = document.getElementById('next-round');
    if (el) el.textContent = Math.max(0, Math.ceil(sec));
  }
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
