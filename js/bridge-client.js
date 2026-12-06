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
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return true;
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return await this._waitForOpen(this.ws, 3000);
    }
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      return await this._waitForOpen(ws, 3000);
    } catch (err) {
      this.onStatus(false, err.message || String(err));
      return false;
    }
  }

  _waitForOpen(ws, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          try { ws.close(); } catch { /* ignore */ }
        }
        finish(false);
      }, timeoutMs);

      ws.onopen = () => {
        this.connected = true;
        this.onStatus(true, '');
        this._send({ jsonrpc: '2.0', method: 'extension/register', params: { client: 'zeus-sidepanel', version: '1.2.0' } });
        finish(true);
      };
      ws.onmessage = (ev) => this._handle(ev.data);
      ws.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        this._rejectPending('Bridge disconnected');
        if (this.ws === ws) this.ws = null;
        this.onStatus(false, wasConnected ? 'Disconnected' : 'Connection failed');
        finish(false);
        if (!this.intentional) this._scheduleReconnect();
      };
      ws.onerror = () => { /* close will handle status */ };

      // If the socket already transitioned before handlers attached.
      if (ws.readyState === WebSocket.OPEN) {
        ws.onopen?.();
      } else if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        finish(false);
      }
    });
  }

  _scheduleReconnect() {
    if (this.reconnectTimer || this.intentional) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => {});
    }, 3000);
  }

  _rejectPending(message) {
    for (const { reject } of this.pending.values()) {
      try { reject(new Error(message)); } catch { /* ignore */ }
    }
    this.pending.clear();
  }

  disconnect() {
    this.intentional = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this._rejectPending('Bridge disconnected');
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
    }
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
        const { callTool, resultToToolContent } = await import('./tools.js');
        const result = await callTool(name, args || {});
        this._send({ jsonrpc: '2.0', id: msg.id, result: { content: resultToToolContent(result), isError: false } });
      } catch (err) {
        this._send({
          jsonrpc: '2.0', id: msg.id,
          result: { content: [{ type: 'text', text: err?.message || String(err) }], isError: true }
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
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('Bridge not connected');
    const id = ++this.seq;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('Bridge timeout'));
        }
      }, 20000);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      if (!this._send({ jsonrpc: '2.0', id, method, params })) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error('Bridge send failed'));
      }
    });
  }
}
