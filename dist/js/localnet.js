// Offline match host: runs the authoritative Room simulation inside the page.
// Used by the static (GitHub Pages) build, where no Socket.IO server exists.
// The API mirrors Net in ./net.js so the rest of the client is unchanged.

import { Room } from '../sim/room.js';

const SELF_ID = 'local-player';

export class LocalNet {
  constructor() {
    this.handlers = new Map();
    this.ping = 1;
    this.joined = false;
    this.selfId = null;
    this.roomId = null;
    this.connected = false;
    this.room = null;
    this.serverTimeOffset = 0;
    this.host = true;
    this.socket = {
      id: SELF_ID,
      connected: true,
      volatile: { emit: (event, data) => this.command(event, data) },
      emit: (event, data, ack) => {
        this.command(event, data);
        if (typeof ack === 'function') ack({ ok: true, t: data?.t ?? 0, s: Date.now() });
      },
      disconnect: () => {},
    };
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
    return this;
  }

  emitLocal(event, payload) {
    const list = this.handlers.get(event);
    if (list) for (const fn of list) fn(payload);
  }

  connect() {
    if (this.connected) return this.socket;
    setTimeout(() => {
      this.connected = true;
      this.emitLocal('connected');
      this.emitLocal('status', { online: 1, lobbies: 1, capacity: 5, target: 30 });
    }, 60);
    return this.socket;
  }

  join({ name, primary }) {
    return new Promise((resolve, reject) => {
      try {
        this.disposeRoom();
        const io = {
          to: () => ({ emit: (event, payload) => this.emitLocal(event, payload) }),
        };
        const manager = { pendingEmpty: new Set(), createRoom: () => this.room };
        const room = new Room(io, manager);
        this.room = room;
        const sock = { id: SELF_ID, data: {}, connected: true, join() {}, leave() {} };
        room.addHuman(sock, String(name || 'RECRUIT').slice(0, 14), primary);
        this.selfId = SELF_ID;
        this.roomId = room.id;
        this.joined = true;
        resolve({ ok: true, roomId: room.id, selfId: SELF_ID });
      } catch (err) {
        reject(err);
      }
    });
  }

  command(event, data) {
    switch (event) {
      case 'input': this.input(data); break;
      case 'shoot': this.shoot(data); break;
      case 'reload': this.reload(); break;
      case 'switch': this.switchSlot(data?.slot); break;
      case 'chat': this.chat(data?.text); break;
      case 'leave': this.leave(); break;
      default: break;
    }
  }

  self() {
    return this.room ? this.room.players.get(SELF_ID) : null;
  }

  input(msg) {
    const room = this.room;
    if (room) room.onInput(room.players.get(SELF_ID), msg);
  }

  shoot(msg) {
    const room = this.room;
    if (room) room.onShoot(room.players.get(SELF_ID), msg);
  }

  reload() {
    const room = this.room;
    if (room) room.onReload(room.players.get(SELF_ID));
  }

  switchSlot(slot) {
    const room = this.room;
    if (room && slot) room.onSwitch(room.players.get(SELF_ID), { slot });
  }

  chat(text) {
    const room = this.room;
    const p = this.self();
    const clean = String(text || '').slice(0, 120);
    if (room && p && clean.trim()) room.broadcastChat(p, clean, 'chat');
  }

  leave() {
    const room = this.room;
    if (room) {
      room.removeHuman(SELF_ID);
      room.dispose();
    }
    this.room = null;
    this.joined = false;
    this.roomId = null;
  }

  disconnect() {
    this.leave();
    this.connected = false;
  }

  disposeRoom() {
    if (this.room) {
      this.room.dispose();
      this.room = null;
    }
  }
}
