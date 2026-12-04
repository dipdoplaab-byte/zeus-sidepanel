const DEFAULT_SETTINGS = {
  mode: 'build', // 'build' | 'plan' ('local'/'mcp' are legacy aliases, normalized in getSettings)
  language: 'ru',
  theme: 'light',
  providers: [{
    id: 'ollama',
    name: 'Ollama (локально)',
    type: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    apiKey: '',
    model: 'ornith-1.5:9b',
    enabled: true
  }],
  activeProviderId: 'ollama',
  systemPrompt: 'You are a helpful browser assistant. You can read and control the current browser tab using the provided tools. Explain briefly what you are doing, then use tools step by step. Reply in the same language as the user.',
  temperature: 0.3,
  maxTokens: 4096,
  safeMode: false,
  showToolCalls: true,
  allowJs: false,
  bridgeUrl: 'ws://127.0.0.1:8787/extension',
  opencodeUrl: 'http://127.0.0.1:4096',
  opencodeModel: '',
  autoConnect: true
};

const SETTINGS_KEY = 'settings';
const CHATS_KEY = 'chats';

export async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  const saved = data[SETTINGS_KEY] || {};
  const settings = { ...DEFAULT_SETTINGS, ...saved };
  // Normalize legacy mode values: 'local' -> 'build', 'mcp' -> 'plan'.
  if (settings.mode === 'local') settings.mode = 'build';
  else if (settings.mode === 'mcp') settings.mode = 'plan';
  else if (settings.mode !== 'plan') settings.mode = 'build';
  if (!Array.isArray(settings.providers) || !settings.providers.length) {
    settings.providers = structuredClone(DEFAULT_SETTINGS.providers);
  }
  return settings;
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function resetSettings() {
  await chrome.storage.local.set({ [SETTINGS_KEY]: structuredClone(DEFAULT_SETTINGS) });
  return structuredClone(DEFAULT_SETTINGS);
}

export async function getChats() {
  const data = await chrome.storage.local.get(CHATS_KEY);
  const chats = Array.isArray(data[CHATS_KEY]) ? data[CHATS_KEY] : [];
  // Legacy migration: the OpenCode session used to be stored globally in settings.
  let legacySid = null;
  if (chats.some(c => c.opencodeSessionId == null)) {
    const s = await chrome.storage.local.get(SETTINGS_KEY);
    legacySid = s[SETTINGS_KEY]?.opencodeSessionId || null;
  }
  let changed = false;
  for (const c of chats) {
    if (c.opencodeSessionId == null) {
      c.opencodeSessionId = legacySid || '';
      changed = true;
    }
  }
  if (legacySid) {
    const s = await chrome.storage.local.get(SETTINGS_KEY);
    if (s[SETTINGS_KEY]?.opencodeSessionId) {
      const settings = { ...s[SETTINGS_KEY] };
      delete settings.opencodeSessionId;
      await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    }
  }
  if (changed) await saveChats(chats);
  return chats;
}

export async function saveChats(chats) {
  await chrome.storage.local.set({ [CHATS_KEY]: chats });
}

export async function upsertChat(chat) {
  const chats = await getChats();
  const idx = chats.findIndex(c => c.id === chat.id);
  if (idx >= 0) chats[idx] = chat;
  else chats.unshift(chat);
  await saveChats(chats.slice(0, 100));
  return chats;
}

export async function deleteChat(id) {
  const chats = (await getChats()).filter(c => c.id !== id);
  await saveChats(chats);
  return chats;
}

export function newChat() {
  return { id: 'chat_' + Date.now().toString(36), title: '', created: Date.now(), messages: [], opencodeSessionId: '' };
}
