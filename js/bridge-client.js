import { callTool, resultToMcpContent } from './tools.js';

export class BridgeClient {
  constructor(url, onStatus = () => {}) {
    // Accept both the bare host and the explicit /extension path from older settings.
    this.url = /\/extension\/?$/.test(url) ? url : url.replace(/\/+$/, '') + '/extension';
    this.onStatus = onStatus;
    this.ws = null;
    this.connected = false;
    this.reconnectTimer = null;
    this.intentional = false;
    this.pending = new Map();
    this.seq = 0;
  }

  async connect() {
    this.intentional = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return true;
    try {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = () => {
        this.connected = true;
        this.onStatus(true, '');
        this._send({ jsonrpc: '2.0', method: 'extension/register', params: { client: 'kakadu-sidepanel', version: '1.0.0' } });
      };
      this.ws.onmessage = (ev) => this._handle(ev.data);
      this.ws.onclose = () => {
        this.connected = false;
        this.onStatus(false, 'Мост отключён');
        if (!this.intentional) this._scheduleReconnect();
      };
      this.ws.onerror = () => { /* close will handle status */ };
      return await new Promise((resolve) => {
        const check = () => {
          if (this.ws.readyState === WebSocket.OPEN) return resolve(true);
          if (this.ws.readyState === WebSocket.CLOSED) return resolve(false);
          setTimeout(check, 100);
        };
        const timer = setTimeout(() => resolve(false), 3000);
        const orig = this.ws.onopen;
        this.ws.onopen = (e) => { clearTimeout(timer); orig?.call(this.ws, e); };
        check();
      });
    } catch (err) {
      this.onStatus(false, err.message);
      return false;
    }
  }

  _scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 3000);
  }

  disconnect() {
    this.intentional = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.ws) this.ws.close();
    this.ws = null;
    this.connected = false;
    this.onStatus(false, '');
  }

  _send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  async _handle(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.method === 'tools/call') {
      const { name, arguments: args } = msg.params || {};
      try {
        const result = await callTool(name, args || {});
        this._send({ jsonrpc: '2.0', id: msg.id, result: { content: resultToMcpContent(result), isError: false } });
      } catch (err) {
        this._send({
          jsonrpc: '2.0', id: msg.id,
          result: { content: [{ type: 'text', text: err.message || String(err) }], isError: true }
        });
      }
      return;
    }
    if (msg.method === 'ping') {
      this._send({ jsonrpc: '2.0', id: msg.id, result: {} });
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      resolve(msg.result ?? msg.error);
    }
  }

  async request(method, params = {}) {
    if (!this.connected) throw new Error('Bridge not connected');
    const id = ++this.seq;
    return await new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (!this._send({ jsonrpc: '2.0', id, method, params })) {
        this.pending.delete(id);
        reject(new Error('Bridge send failed'));
      }
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('Bridge timeout'));
        }
      }, 20000);
    });
  }
}
