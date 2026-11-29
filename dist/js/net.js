// Socket.IO wrapper: events, latency measurement, input/shoot plumbing.
import { io } from '../vendor/socketio/socket.io.esm.min.js';

export class Net {
  constructor() {
    this.socket = null;
    this.handlers = new Map();
    this.ping = 42;
    this.joined = false;
    this.selfId = null;
    this.roomId = null;
    this.pingTimer = null;
    this.connected = false;
    this.serverTimeOffset = 0;
  }

  connect() {
    if (this.socket) return this.socket;
    this.socket = io('/', {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 700,
      reconnectionDelayMax: 3000,
      timeout: 12000,
    });
    this.socket.on('connect', () => {
      this.connected = true;
      this.emitLocal('connected');
      this.startPing();
    });
    this.socket.on('disconnect', (reason) => {
      this.connected = false;
      this.emitLocal('disconnected', reason);
    });
    this.socket.on('connect_error', (err) => {
      this.emitLocal('connect_error', err?.message || 'network');
    });
    this.socket.onAny((event, payload) => {
      const list = this.handlers.get(event);
      if (list) for (const fn of list) fn(payload);
    });
    return this.socket;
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

  startPing() {
    clearInterval(this.pingTimer);
    const measure = () => {
      if (!this.socket?.connected) return;
      const started = performance.now();
      this.socket.emit('ping', { t: started }, () => {
        const rtt = performance.now() - started;
        this.pingSamples = (this.pingSamples || []).concat(rtt).slice(-5);
        this.ping = Math.min(...this.pingSamples);
      });
    };
    measure();
    this.pingTimer = setInterval(measure, 2000);
  }

  join({ name, primary }) {
    return new Promise((resolve, reject) => {
      if (!this.socket) reject(new Error('not connected'));
      const timer = setTimeout(() => reject(new Error('join timeout')), 12000);
      this.socket.emit('join', { name, primary }, (res) => {
        clearTimeout(timer);
        if (res?.ok) {
          this.joined = true;
          this.selfId = res.selfId;
          this.roomId = res.roomId;
          resolve(res);
        } else {
          reject(new Error(res?.error || 'join failed'));
        }
      });
    });
  }

  input(data) {
    if (!this.socket) return;
    this.socket.volatile.emit('input', data);
  }

  shoot(data) {
    this.socket?.emit('shoot', data);
  }

  reload() { this.socket?.emit('reload'); }
  switchSlot(slot) { this.socket?.emit('switch', { slot }); }
  chat(text) { this.socket?.emit('chat', { text }); }
  leave() {
    this.socket?.emit('leave');
    this.joined = false;
    this.roomId = null;
  }

  disconnect() {
    clearInterval(this.pingTimer);
    this.socket?.disconnect();
    this.socket = null;
  }
}
