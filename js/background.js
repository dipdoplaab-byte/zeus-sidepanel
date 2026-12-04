const DOM_TOOLS = new Set([
  'read_page', 'get_page_info', 'dom_snapshot', 'click', 'click_at', 'fill', 'press_key',
  'select_option', 'scroll', 'get_links', 'extract', 'hover', 'highlight', 'render_html'
]);

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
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
    return { tabs: tabs.map(t => ({ id: t.id, title: t.title, url: t.url, active: t.active })) };
  }
  if (name === 'switch_tab') {
    const tabs = await chrome.tabs.query({});
    let target = args.tabId ? tabs.find(t => t.id === Number(args.tabId)) : null;
    if (!target && args.url) target = tabs.find(t => (t.url || '').includes(args.url));
    if (!target && args.title) target = tabs.find(t => (t.title || '').includes(args.title));
    if (!target) throw new Error('Tab not found');
    await chrome.tabs.update(target.id, { active: true });
    await chrome.windows.update(target.windowId, { focused: true });
    return { switched: target.id, url: target.url };
  }
  if (name === 'close_tab') {
    const id = Number(args.tabId);
    if (tab && tab.id === id) throw new Error('Cannot close the active tab');
    await chrome.tabs.remove(id);
    return { closed: id };
  }
  if (name === 'navigate') {
    let url = String(args.url || '').trim();
    if (!/^https?:\/\//i.test(url) && !/^file:\/\//i.test(url)) url = 'https://' + url;
    if (args.newTab) {
      const created = await chrome.tabs.create({ url, active: true });
      return { opened: created.id, url };
    }
    if (!tab) throw new Error('No active tab');
    await chrome.tabs.update(tab.id, { url });
    return { navigated: url };
  }
  if (name === 'screenshot') {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    return { dataUrl, title: tab ? tab.title : '', url: tab ? tab.url : '' };
  }
  if (name === 'wait') {
    const ms = Math.min(10000, Math.max(0, Number(args.ms) || 800));
    await new Promise(r => setTimeout(r, ms));
    return { waited: ms };
  }
  if (name === 'run_js') {
    const settings = (await chrome.storage.local.get('settings')).settings || {};
    if (!settings.allowJs) throw new Error('Arbitrary JS is disabled in settings');
    if (!tab) throw new Error('No active tab');
    const code = String(args.code || '').slice(0, 20000);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN', code
    });
    return { result: res ? res.result : null };
  }
  if (DOM_TOOLS.has(name)) {
    if (!tab) throw new Error('No active tab');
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
      id: 'ask-kakadu',
      title: 'Спросить Zeus об этой странице',
      contexts: ['page', 'selection']
    });
  });
});

chrome.action.onClicked.addListener(async tab => {
  await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'ask-kakadu') return;
  const prompt = info.selectionText
    ? `Объясни это выделение: «${info.selectionText.slice(0, 1200)}»`
    : 'Что на этой странице? Кратко опиши главное и чем можешь помочь.';
  await chrome.storage.local.set({ pendingPrompt: prompt });
  if (tab) await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
});

/* ---------- Always-on bridge connection: browser tools for OpenCode via MCP ---------- */
let bridgeWs = null;
let bridgeReconnect = null;
let bridgeUrl = '';

function mcpContent(result) {
  const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  const content = [{ type: 'text', text: text.slice(0, 20000) }];
  if (result && typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/')) {
    content.push({ type: 'image', data: result.dataUrl.split(',')[1] || '', mimeType: 'image/png' });
  }
  return content;
}

async function connectBridgeFromBackground() {
  const data = await chrome.storage.local.get('settings');
  const settings = data.settings || {};
  // The bridge is only needed in Plan mode. Avoid a failed WS connection (and a
  // Chrome extension error) while the user works with local models.
  // 'mcp' is a legacy alias for 'plan'.
  if (settings.mode !== 'plan' && settings.mode !== 'mcp') {
    if (bridgeWs) { try { bridgeWs.close(); } catch { /* ignore */ } bridgeWs = null; }
    bridgeUrl = '';
    return;
  }
  const url = settings.bridgeUrl || 'ws://127.0.0.1:8787';
  if (bridgeWs && bridgeWs.readyState === WebSocket.OPEN && bridgeUrl === url) return;
  bridgeUrl = url;
  if (bridgeWs) { try { bridgeWs.close(); } catch { /* ignore */ } }
  try {
    bridgeWs = new WebSocket(url);
    bridgeWs.onmessage = async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.method !== 'tools/call') return;
      try {
        const result = await runTool(msg.params?.name, msg.params?.arguments || {});
        bridgeWs.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: mcpContent(result), isError: false } }));
      } catch (err) {
        bridgeWs.send(JSON.stringify({
          jsonrpc: '2.0', id: msg.id,
          result: { content: [{ type: 'text', text: err.message || String(err) }], isError: true }
        }));
      }
    };
    bridgeWs.onopen = () => bridgeWs.send(JSON.stringify({ jsonrpc: '2.0', method: 'extension/register', params: { client: 'kakadu-background' } }));
    bridgeWs.onclose = () => {
      if (!bridgeReconnect) bridgeReconnect = setTimeout(() => { bridgeReconnect = null; connectBridgeFromBackground(); }, 3000);
    };
    bridgeWs.onerror = () => { /* close handles reconnect */ };
  } catch {
    if (!bridgeReconnect) bridgeReconnect = setTimeout(() => { bridgeReconnect = null; connectBridgeFromBackground(); }, 5000);
  }
}

connectBridgeFromBackground();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) connectBridgeFromBackground();
});
