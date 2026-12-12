// WebSocket Multiplayer Client with exponential backoff reconnect and event dispatching

export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.selfId = null;
    this.connected = false;
    this.handlers = new Map();
    this.reconnectDelay = 1000;
    this.pendingProfile = null;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type).add(fn);
  }

  emitLocal(type, payload) {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  connect() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}`;
    this.ws = new WebSocket(url);

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.reconnectDelay = 1000;
      if (this.pendingProfile) {
        this.send('join', this.pendingProfile);
      }
      this.emitLocal('connected', {});
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.selfId = msg.selfId;
      }
      this.emitLocal(msg.type, msg);
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.emitLocal('disconnected', {});
      setTimeout(() => this.connect(), this.reconnectDelay);
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 6000);
    });
  }

  send(type, payload = {}) {
    if (type === 'join') {
      this.pendingProfile = { ...payload };
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...payload }));
    }
  }
}
