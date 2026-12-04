const DOM_TOOLS = new Set([
  'read_page', 'get_page_info', 'dom_snapshot', 'click', 'click_at', 'fill', 'press_key',
  'select_option', 'scroll', 'get_links', 'extract', 'hover', 'highlight', 'render_html'
]);

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab) return tab;
  const [any] = await chrome.tabs.query({ active: true });
  return any;
}

async function sendToContent(tabId, name, args) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: 'DOM_TOOL', name, args });
  } catch (err) {
    // Content script may be missing (new tab, chrome:// page). Try injecting it once.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['js/content.js'] });
      return await chrome.tabs.sendMessage(tabId, { type: 'DOM_TOOL', name, args });
    } catch (err2) {
      throw new Error('Cannot access this tab: ' + (err2.message || err.message));
    }
  }
}

async function runTool(name, args = {}) {
  const tab = await activeTab();

  if (name === 'list_tabs') {
    const tabs = await chrome.tabs.query({});
    return { tabs: tabs.map(t => ({ id: t.id, title: t.title, url: t.url, active: t.active, windowId: t.windowId })) };
  }
  if (name === 'switch_tab') {
    const tabs = await chrome.tabs.query({});
    let target = args.tabId ? tabs.find(t => t.id === Number(args.tabId)) : null;
    if (!target && args.url) target = tabs.find(t => (t.url || '').includes(args.url));
    if (!target && args.title) target = tabs.find(t => (t.title || '').toLowerCase().includes(String(args.title).toLowerCase()));
    if (!target) throw new Error('Tab not found');
    await chrome.tabs.update(target.id, { active: true });
    if (target.windowId !== undefined) await chrome.windows.update(target.windowId, { focused: true });
    return { switched: target.id, url: target.url };
  }
  if (name === 'close_tab') {
    const id = Number(args.tabId);
    const target = await chrome.tabs.get(id).catch(() => null);
    if (!target) throw new Error('Tab not found');
    const siblings = await chrome.tabs.query({ windowId: target.windowId });
    if (siblings.length <= 1) throw new Error('Cannot close the last tab in a window');
    await chrome.tabs.remove(id);
    return { closed: id };
  }
  if (name === 'navigate') {
    let url = String(args.url || '').trim();
    if (!/^https?:\/\//i.test(url) && !/^file:\/\//i.test(url) && !/^chrome:\/\//i.test(url)) url = 'https://' + url;
    if (args.newTab) {
      const created = await chrome.tabs.create({ url, active: true });
      return { opened: created.id, url };
    }
    if (!tab) throw new Error('No active tab');
    await chrome.tabs.update(tab.id, { url });
    return { navigated: url };
  }
  if (name === 'screenshot') {
    const target = tab;
    if (!target?.windowId) throw new Error('No active window for screenshot');
    const dataUrl = await chrome.tabs.captureVisibleTab(target.windowId, { format: 'png' });
    return { dataUrl, title: target.title || '', url: target.url || '' };
  }
  if (name === 'wait') {
    const ms = Math.min(10000, Math.max(0, Number(args.ms) || 800));
    await new Promise(r => setTimeout(r, ms));
    return { waited: ms };
  }
  if (name === 'run_js') {
    const settings = (await chrome.storage.local.get('settings')).settings || {};
    if (!settings.allowJs) throw new Error('Arbitrary JS is disabled in settings');
    if (!tab?.id) throw new Error('No active tab');
    const code = String(args.code || '').slice(0, 20000);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: (src) => {
        try {
          // eslint-disable-next-line no-eval
          return (0, eval)(src);
        } catch (e) {
          return { __error: String(e && e.message || e) };
        }
      },
      args: [code]
    });
    const result = res ? res.result : null;
    if (result && typeof result === 'object' && result.__error) throw new Error(result.__error);
    return { result };
  }
  if (DOM_TOOLS.has(name)) {
    if (!tab?.id) throw new Error('No active tab');
    return await sendToContent(tab.id, name, args);
  }
  throw new Error('Unknown tool: ' + name);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'TOOL') return false;
  runTool(msg.name, msg.args)
    .then(result => sendResponse({ ok: true, result }))
    .catch(err => sendResponse({ ok: false, error: err.message || String(err) }));
  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'ask-zeus',
      title: 'Ask Zeus about this page',
      contexts: ['page', 'selection']
    });
  });
});

chrome.action.onClicked.addListener(async tab => {
  await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'ask-zeus') return;
  const prompt = info.selectionText
    ? `Explain this selection: "${info.selectionText.slice(0, 1200)}"`
    : 'What is on this page? Give a short summary and key points.';
  await chrome.storage.local.set({ pendingPrompt: prompt });
  if (tab?.id) await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
});

/* ---------- Always-on bridge connection: browser tools for OpenCode via MCP ---------- */
let bridgeWs = null;
let bridgeUrl = '';
let bridgeConnecting = false;

const BRIDGE_ALARM = 'zeus-bridge-keepalive';

function mcpContent(result) {
  const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  const content = [{ type: 'text', text: text.slice(0, 20000) }];
  if (result && typeof result === 'object' && typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/')) {
    content.push({ type: 'image', data: result.dataUrl.split(',')[1] || '', mimeType: 'image/png' });
  }
  return content;
}

async function ensureBridgeAlarm(enabled) {
  if (enabled) {
    await chrome.alarms.create(BRIDGE_ALARM, { periodInMinutes: 0.5 });
  } else {
    await chrome.alarms.clear(BRIDGE_ALARM);
  }
}

async function connectBridgeFromBackground() {
  const data = await chrome.storage.local.get('settings');
  const settings = data.settings || {};
  // The bridge is only needed in MCP mode. Avoid a failed WS connection (and a
  // Chrome extension error) while the user works with local models.
  if (settings.mode !== 'mcp') {
    await ensureBridgeAlarm(false);
    if (bridgeWs) { try { bridgeWs.close(); } catch { /* ignore */ } bridgeWs = null; }
    bridgeUrl = '';
    bridgeConnecting = false;
    return;
  }

  await ensureBridgeAlarm(true);
  const url = String(settings.bridgeUrl || 'ws://127.0.0.1:8787/extension');
  if (bridgeWs && bridgeWs.readyState === WebSocket.OPEN && bridgeUrl === url) return;
  if (bridgeConnecting) return;
  bridgeConnecting = true;
  bridgeUrl = url;
  if (bridgeWs) { try { bridgeWs.close(); } catch { /* ignore */ } bridgeWs = null; }

  try {
    const ws = new WebSocket(url);
    bridgeWs = ws;
    ws.onmessage = async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.method === 'ping') {
        try { ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} })); } catch { /* ignore */ }
        return;
      }
      if (msg.method !== 'tools/call') return;
      try {
        const result = await runTool(msg.params?.name, msg.params?.arguments || {});
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: mcpContent(result), isError: false } }));
      } catch (err) {
        try {
          ws.send(JSON.stringify({
            jsonrpc: '2.0', id: msg.id,
            result: { content: [{ type: 'text', text: err.message || String(err) }], isError: true }
          }));
        } catch { /* ignore */ }
      }
    };
    ws.onopen = () => {
      bridgeConnecting = false;
      try {
        ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'extension/register', params: { client: 'zeus-background', version: '1.2.0' } }));
      } catch { /* ignore */ }
    };
    ws.onclose = () => {
      if (bridgeWs === ws) bridgeWs = null;
      bridgeConnecting = false;
      // Reconnect is driven by the alarm to survive MV3 service worker sleep.
    };
    ws.onerror = () => { /* close handles reconnect */ };
  } catch {
    bridgeConnecting = false;
    bridgeWs = null;
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === BRIDGE_ALARM) connectBridgeFromBackground();
});

connectBridgeFromBackground();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) connectBridgeFromBackground();
});
