import { getSettings, saveSettings, getChats, upsertChat, deleteChat, newChat } from './store.js';
import { setLang, t, applyI18n } from './i18n.js';
import { loadToolDefs, toOpenAITools } from './tools.js';
import { getModels, chat as providerChat } from './providers.js';
import { BridgeClient } from './bridge-client.js';
import { testOpenCode, sendMessage as sendOpenCode, abortSession } from './opencode.js';

const $ = id => document.getElementById(id);
const els = {
  messages: $('messages'), input: $('input'), send: $('btn-send'), stop: $('btn-stop'),
  typing: $('typing'), hint: $('hint'), brand: $('brand-title'), modeChip: $('btn-mode'),
  modeLabel: $('mode-label'), banner: $('mode-banner'), bannerText: $('mode-status-text'),
  newChatLabel: $('new-chat-label'), chatTitle: $('chat-title'), drawer: $('drawer'),
  chatList: $('chat-list'), menu: $('menu'), attachments: $('attachments'), fileInput: $('file-input'),
  toast: $('toast'), voice: $('btn-voice')
};

const S = {
  settings: null, chats: [], chat: null, toolDefs: [],
  sending: false, controller: null, bridge: null, bridgeConnected: false,
  attachments: [], listening: false, lastStreamUpdate: 0, opencodeOk: false
};

function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMarkdown(text) {
  let raw = String(text || '');
  const codeBlocks = [];
  raw = raw.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const i = codeBlocks.push(`<div class="code-wrap"><pre><code class="lang-${escapeHtml(lang)}">${escapeHtml(code.trimEnd())}</code></pre><button class="copy-code" data-code="${encodeURIComponent(code.trimEnd())}">Copy</button></div>`) - 1;
    return `\u0000CODE${i}\u0000`;
  });
  let html = escapeHtml(raw);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  html = html.split('\n').map(line => {
    if (/^\s*[-*] /.test(line)) return '<uli>' + line.replace(/^\s*[-*] /, '') + '</uli>';
    if (/^\s*\d+\. /.test(line)) return '<oli>' + line.replace(/^\s*\d+\. /, '') + '</oli>';
    return line;
  }).join('\n');
  html = html.replace(/((?:<uli>.*<\/uli>\n?)+)/g, (m) => '<ul>' + m.replace(/<\/?uli>/g, (t) => t.replace('uli', 'li')) + '</ul>');
  html = html.replace(/((?:<oli>.*<\/oli>\n?)+)/g, (m) => '<ol>' + m.replace(/<\/?oli>/g, (t) => t.replace('oli', 'li')) + '</ol>');
  html = html.split('\n\n').map(p => (p.includes('<ul>') || p.includes('<ol>') || p.includes('<pre') || p.includes('<div class="code-wrap"') || p.includes('\u0000CODE')) ? p : '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeBlocks[Number(i)] || '');
  return html;
}

function renderPlan(tools = []) {
  if (!S.settings.showToolCalls || !tools.length) return '';
  return '<div class="plan">' + tools.map(t => {
    const cls = t.state === 'done' ? 'done' : t.state === 'error' ? 'error' : 'active';
    const mark = t.state === 'done' ? '✓' : t.state === 'error' ? '!' : '';
    const args = JSON.stringify(t.args || {}).slice(0, 100);
    return `<div class="plan-item ${cls}"><span class="mark">${mark}</span><span>${escapeHtml(t.name)} <span class="muted">${escapeHtml(args)}</span></span></div>`;
  }).join('') + '</div>';
}

function renderEmpty() {
  const box = document.createElement('div');
  box.className = 'empty';
  box.innerHTML = `
    <div class="empty-mark">Z</div>
    <h2>${escapeHtml(t('greeting'))}</h2>
    <p>${escapeHtml(t('greetingText'))}</p>
    <div class="suggestions">
      <button class="suggestion">${escapeHtml(t('suggestion1'))}</button>
      <button class="suggestion">${escapeHtml(t('suggestion2'))}</button>
      <button class="suggestion">${escapeHtml(t('suggestion3'))}</button>
    </div>`;
  box.querySelectorAll('.suggestion').forEach(btn => {
    btn.onclick = () => {
      els.input.innerText = btn.textContent;
      els.input.focus();
    };
  });
  els.messages.appendChild(box);
}

function renderMessages() {
  if (!S.chat) return;
  const nearBottom = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 80;
  els.messages.innerHTML = '';
  if (!S.chat.messages.length) renderEmpty();
  for (const m of S.chat.messages) {
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + (m.role === 'user' ? 'user' : 'assistant');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (m.role === 'assistant') bubble.innerHTML = renderPlan(m.tools) + renderMarkdown(m.text);
    else {
      const files = (m.attachments || []).map(a => a.dataUrl && a.dataUrl.startsWith('data:image/')
        ? `<img class="img-attach" src="${a.dataUrl}" alt="${escapeHtml(a.name)}">`
        : `<span class="file-attach">📎 ${escapeHtml(a.name || 'file')}</span>`).join('');
      bubble.innerHTML = renderMarkdown(m.text) + files;
    }
    wrap.appendChild(bubble);
    const meta = document.createElement('div');
    meta.className = 'meta';
    const time = new Date(m.time || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    meta.innerHTML = `<span>${escapeHtml(time)}</span>`;
    if (m.role === 'assistant' && m.text) {
      const copy = document.createElement('button');
      copy.textContent = '⧉';
      copy.title = 'Копировать';
      copy.onclick = () => navigator.clipboard.writeText(m.text).then(() => toast('OK'));
      meta.appendChild(copy);
    }
    wrap.appendChild(meta);
    els.messages.appendChild(wrap);
  }
  if (nearBottom) els.messages.scrollTop = els.messages.scrollHeight;
}

function renderChatList() {
  els.chatList.innerHTML = '';
  for (const c of S.chats) {
    const item = document.createElement('div');
    item.className = 'chat-item' + (S.chat && c.id === S.chat.id ? ' active' : '');
    const title = c.title || t('newChat');
    item.innerHTML = `<span class="ci-title">${escapeHtml(title)}</span><button class="ci-del" title="Удалить">×</button>`;
    item.onclick = async (e) => {
      if (e.target.classList.contains('ci-del')) {
        S.chats = await deleteChat(c.id);
        if (S.chat?.id === c.id) S.chat = S.chats[0] || newChat();
        renderChatList(); renderMessages();
        return;
      }
      S.chat = c;
      await upsertChat(S.chat);
      els.drawer.classList.add('hidden');
      els.chatTitle.textContent = c.title || '';
      renderMessages();
    };
    els.chatList.appendChild(item);
  }
}

function applyTheme() {
  document.body.dataset.theme = S.settings.theme === 'dark' ? 'dark' : 'light';
}

function updateModeUI() {
  const mcp = S.settings.mode === 'mcp';
  els.modeLabel.textContent = mcp ? t('mcpLabel') : t('localLabel');
  els.modeChip.classList.toggle('mcp', mcp);
  els.hint.textContent = t('disclaimer');
  els.newChatLabel.textContent = t('newChat');
  els.brand.textContent = mcp ? `${t('brandName')} · MCP` : `${t('brandName')} · BUILD`;
  const typingLabel = els.typing.querySelector('#typing-label');
  if (typingLabel) typingLabel.textContent = t('thinking');
  if (mcp) {
    const ok = S.bridgeConnected && S.opencodeOk;
    els.banner.classList.remove('hidden');
    els.banner.classList.toggle('ok', ok);
    els.banner.classList.toggle('err', !ok);
    if (ok) {
      const sid = S.chat?.opencodeSessionId ? ` · session ${String(S.chat.opencodeSessionId).slice(-8)}` : '';
      els.bannerText.textContent = `MCP connected${S.settings.opencodeModel ? ' · ' + S.settings.opencodeModel : ''}${sid}`;
    } else if (!S.bridgeConnected) {
      els.bannerText.textContent = t('needBridge');
    } else {
      els.bannerText.textContent = 'MCP bridge is connected, but OpenCode API is unavailable.';
    }
  } else {
    els.banner.classList.remove('hidden');
    els.banner.classList.remove('err');
  }
}

async function refreshLocalStatus() {
  const p = S.settings.providers.find(x => x.id === S.settings.activeProviderId && x.enabled)
         || S.settings.providers.find(x => x.enabled);
  if (!p) { els.bannerText.textContent = 'No active provider. Open settings and enable one.'; els.banner.classList.add('err'); return; }
  try {
    const models = await getModels(p);
    if (!p.model && models.length) {
      p.model = models[0];
      await saveSettings({ providers: S.settings.providers });
    }
    els.bannerText.textContent = `${p.name} · models: ${models.length}${p.model ? ' · ' + p.model : ''}`;
    els.banner.classList.remove('err');
  } catch (e) {
    els.bannerText.textContent = `${p.name}: ${e.message}`;
    els.banner.classList.add('err');
  }
}

async function refreshMcpStatus() {
  try { S.opencodeOk = await testOpenCode(S.settings.opencodeUrl); }
  catch { S.opencodeOk = false; }
  updateModeUI();
}

async function connectBridge() {
  if (!S.bridge || S.bridge.url !== S.settings.bridgeUrl) {
    S.bridge = new BridgeClient(S.settings.bridgeUrl, (ok, err) => {
      S.bridgeConnected = ok;
      updateModeUI();
      if (!ok && err && S.settings.mode === 'mcp') els.bannerText.textContent = 'Мост: ' + err;
    });
  }
  if (S.settings.autoConnect || S.settings.mode === 'mcp') await S.bridge.connect();
}

function buildLocalMessages(userText) {
  const buildInstruction = 'BUILD mode: you can create HTML pages directly in the current browser tab with the render_html tool. Use it for any request to build, redesign, or show a page. Work through the task step by step and do not stop in the middle; finish the page, then give a short summary.';
  const safeInstruction = S.settings.safeMode
    ? ' Safe mode is ON: avoid unsafe content and do not use destructive or risky actions.'
    : '';
  const sys = String(S.settings.systemPrompt || '') + ' ' + buildInstruction + safeInstruction;
  const out = [{ role: 'system', content: sys.trim() }];
  const history = (S.chat?.messages || []).filter(m => m && m.text).slice(-16);
  for (const m of history) {
    if (m.role === 'user') {
      const content = [{ type: 'text', text: String(m.text || '') }];
      for (const a of m.attachments || []) {
        if (a?.dataUrl) content.push({ type: 'image_url', image_url: { url: a.dataUrl } });
        else if (a?.text) content[0].text += '\n\n--- ' + (a.name || 'file') + ' ---\n' + String(a.text).slice(0, 6000);
      }
      out.push({ role: 'user', content });
    } else if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: String(m.text || '') });
    }
  }
  // The current user message is already in chat history; keep this only as a fallback.
  const hasUser = out.some(m => m.role === 'user');
  if (!hasUser && userText) {
    out.push({ role: 'user', content: [{ type: 'text', text: String(userText) }] });
  }
  return out;
}

async function runLocal(text, assistant, signal) {
  const p = S.settings.providers.find(x => x.id === S.settings.activeProviderId && x.enabled)
         || S.settings.providers.find(x => x.enabled);
  if (!p) throw new Error('No active provider. Enable a provider in settings.');
  if (!p.model) {
    const models = await getModels(p);
    if (!models.length) throw new Error(t('needModel'));
    p.model = models[0];
    await saveSettings({ providers: S.settings.providers });
  }
  const tools = toOpenAITools(S.toolDefs, { allowJs: S.settings.allowJs, safeMode: S.settings.safeMode });
  const finalText = await providerChat({
    provider: p, settings: S.settings, messages: buildLocalMessages(text), tools,
    signal,
    onEvent: ev => {
      if (ev.type === 'token') {
        assistant.text += ev.text;
        const now = Date.now();
        if (now - S.lastStreamUpdate > 45) { S.lastStreamUpdate = now; renderMessages(); }
      } else if (ev.type === 'tool') {
        const found = assistant.tools.find(x => x.name === ev.name && x.state === 'running');
        const item = { name: ev.name, args: ev.args, state: ev.state };
        if (found && ev.state !== 'running') Object.assign(found, item);
        else assistant.tools.push(item);
        renderMessages();
      }
    }
  });
  if (typeof finalText === 'string' && finalText.trim()) {
    const cur = String(assistant.text || '').trim();
    if (!cur) assistant.text = finalText;
  }
}

async function runMcp(text, assistant, signal) {
  if (!S.bridgeConnected) throw new Error(t('needBridge'));
  let sid = S.chat?.opencodeSessionId || '';
  await sendOpenCode({
    url: S.settings.opencodeUrl,
    sessionId: sid,
    model: S.settings.opencodeModel || undefined,
    text: 'PLAN mode: describe the steps and a short plan. Do not modify the page.\n\n' + String(text || ''),
    signal,
    onEvent: ev => {
      if (ev.type === 'session') {
        sid = ev.sessionId;
        if (S.chat) {
          S.chat.opencodeSessionId = sid;
          upsertChat(S.chat).catch(() => {});
        }
        els.bannerText.textContent = `PLAN · session ${String(sid).slice(-8)}`;
      }
      if (ev.type === 'token') {
        assistant.text = String(ev.text || '');
        renderMessages();
      }
    }
  });
}

async function send(textOverride) {
  if (S.sending) return;
  const text = textOverride ?? els.input.innerText.trim();
  if (!text && !S.attachments.length) return;
  const attachments = S.attachments.slice();
  S.chat.messages.push({ role: 'user', text, attachments, time: Date.now() });
  S.chat.messages.push({ role: 'assistant', text: '', tools: [], time: Date.now() });
  const assistant = S.chat.messages[S.chat.messages.length - 1];
  els.input.innerHTML = '';
  S.attachments = [];
  renderAttachments();
  renderMessages();
  S.sending = true;
  els.send.disabled = true;
  els.stop.classList.remove('hidden');
  els.typing.classList.remove('hidden');
  S.controller = new AbortController();
  try {
    if (S.settings.mode === 'mcp') await runMcp(text, assistant, S.controller.signal);
    else await runLocal(text, assistant, S.controller.signal);
  } catch (e) {
    if (e?.name !== 'AbortError') {
      assistant.text = (assistant.text ? assistant.text + '\n\n' : '') + '**Error:** ' + (e?.message || String(e));
    }
  } finally {
    S.sending = false;
    S.controller = null;
    els.send.disabled = false;
    els.stop.classList.add('hidden');
    els.typing.classList.add('hidden');
    const last = S.chat.messages[S.chat.messages.length - 1];
    if (last && last.role === 'assistant' && !String(last.text || '').trim() && !(last.tools && last.tools.length)) {
      S.chat.messages.pop();
    }
    if (!S.chat.title) S.chat.title = (text || 'Chat').slice(0, 48);
    els.chatTitle.textContent = S.chat.title;
    await upsertChat(S.chat);
    S.chats = await getChats();
    renderChatList();
    renderMessages();
  }
}

function renderAttachments() {
  els.attachments.innerHTML = '';
  for (let i = 0; i < S.attachments.length; i++) {
    const a = S.attachments[i];
    const chip = document.createElement('div');
    chip.className = 'attachment-chip';
    chip.innerHTML = `<span>${escapeHtml(a.name)}</span><button>×</button>`;
    chip.querySelector('button').onclick = () => { S.attachments.splice(i, 1); renderAttachments(); };
    els.attachments.appendChild(chip);
  }
}

async function onFiles(files) {
  for (const f of files) {
    const a = { name: f.name, type: f.type, dataUrl: null, text: '' };
    if (f.type.startsWith('image/')) {
      a.dataUrl = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    } else if (f.size < 200000) {
      a.text = await f.text();
    }
    S.attachments.push(a);
  }
  renderAttachments();
}

function toggleVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Голосовой ввод не поддерживается'); return; }
  if (S.listening) { S.recognition?.stop(); return; }
  S.recognition = new SR();
  S.recognition.lang = S.settings.language === 'en' ? 'en-US' : 'ru-RU';
  S.recognition.continuous = false;
  S.recognition.interimResults = true;
  S.recognition.onresult = ev => {
    let txt = '';
    for (const r of ev.results) txt += r[0].transcript;
    els.input.innerText = txt;
  };
  S.recognition.onend = () => { S.listening = false; els.voice.classList.remove('rec'); };
  S.recognition.onerror = () => { S.listening = false; els.voice.classList.remove('rec'); };
  S.listening = true;
  els.voice.classList.add('rec');
  S.recognition.start();
}

async function clearCurrentChat() {
  S.chat.messages = [];
  S.chat.title = '';
  await upsertChat(S.chat);
  renderMessages();
  toast(t('chatCleared'));
}

async function handleMenu(action) {
  els.menu.classList.add('hidden');
  if (action === 'settings') chrome.runtime.openOptionsPage();
  else if (action === 'mode-local' || action === 'mode-mcp') {
    S.settings.mode = action === 'mode-mcp' ? 'mcp' : 'local';
    await saveSettings({ mode: S.settings.mode });
    updateModeUI();
    if (S.settings.mode === 'mcp') { await connectBridge(); await refreshMcpStatus(); }
    else refreshLocalStatus();
  }
  else if (action === 'theme') {
    S.settings.theme = S.settings.theme === 'dark' ? 'light' : 'dark';
    await saveSettings({ theme: S.settings.theme });
    applyTheme();
    toast(t('themeSwitched'));
  }
  else if (action === 'clear') clearCurrentChat();
  else if (action === 'export') {
    const text = S.chat.messages.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join('\n\n');
    await navigator.clipboard.writeText(text);
    toast(t('exported'));
  }
  
  else if (action === 'about') toast(t('about'));
}

function bindEvents() {
  els.send.onclick = () => send();
  els.input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  els.input.addEventListener('input', () => {
    if (!els.input.textContent.trim()) els.input.innerHTML = '';
  });
  els.stop.onclick = () => {
    S.controller?.abort();
    if (S.settings.mode === 'mcp' && S.chat?.opencodeSessionId) {
      abortSession(S.settings.opencodeUrl, S.chat.opencodeSessionId);
    }
  };
  $('btn-new-chat').onclick = async () => {
    S.chat = newChat();
    await upsertChat(S.chat);
    S.chats = await getChats();
    els.chatTitle.textContent = '';
    renderMessages(); renderChatList();
  };
  $('btn-history').onclick = () => { renderChatList(); els.drawer.classList.toggle('hidden'); };
  $('btn-close-drawer').onclick = () => els.drawer.classList.add('hidden');
  $('btn-back').onclick = () => {
    if (!els.drawer.classList.contains('hidden')) { els.drawer.classList.add('hidden'); return; }
    if (!els.menu.classList.contains('hidden')) { els.menu.classList.add('hidden'); return; }
    window.close();
  };
  els.modeChip.onclick = () => handleMenu(S.settings.mode === 'mcp' ? 'mode-local' : 'mode-mcp');
  $('btn-mode-settings').onclick = () => chrome.runtime.openOptionsPage();
  $('btn-menu').onclick = () => els.menu.classList.toggle('hidden');
  els.menu.querySelectorAll('button').forEach(b => b.onclick = () => handleMenu(b.dataset.action));
  $('btn-attach').onclick = () => els.fileInput.click();
  els.fileInput.onchange = () => { onFiles(els.fileInput.files); els.fileInput.value = ''; };
  els.voice.onclick = toggleVoice;
  els.messages.addEventListener('click', e => {
    if (e.target.classList.contains('copy-code')) {
      navigator.clipboard.writeText(decodeURIComponent(e.target.dataset.code)).then(() => toast('OK'));
    }
  });
  document.addEventListener('click', e => {
    if (!els.menu.contains(e.target) && e.target.id !== 'btn-menu') els.menu.classList.add('hidden');
    if (!els.drawer.classList.contains('hidden') && !els.drawer.contains(e.target) && e.target.id !== 'btn-history') {
      els.drawer.classList.add('hidden');
    }
  });
}

async function init() {
  S.settings = await getSettings();
  setLang(S.settings.language);
  applyI18n();
  applyTheme();
  S.chats = await getChats();
  S.chat = S.chats[0] || newChat();
  if (!S.chats.length) await upsertChat(S.chat);
  S.toolDefs = await loadToolDefs();
  bindEvents();
  renderAttachments();
  renderMessages();
  updateModeUI();
  if (S.settings.mode === 'mcp') { await connectBridge(); await refreshMcpStatus(); }
  else {
    await refreshLocalStatus();
  }
  const data = await chrome.storage.local.get('pendingPrompt');
  if (data.pendingPrompt) {
    els.input.innerText = data.pendingPrompt;
    await chrome.storage.local.remove('pendingPrompt');
  }
}

// Keep the panel in sync when settings change in another extension page
// (e.g. the model is changed in Settings while the panel stays open).
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  S.settings = await getSettings();
  applyTheme();
  updateModeUI();
  if (S.settings.mode === 'mcp') refreshMcpStatus();
  else refreshLocalStatus();
});

init().catch(e => toast('Init: ' + e.message));
