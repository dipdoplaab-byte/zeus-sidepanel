const DEFAULT_PROVIDER = {
  id: 'ollama',
  name: 'Ollama (local)',
  type: 'ollama',
  baseUrl: 'http://127.0.0.1:11434',
  apiKey: '',
  model: '',
  enabled: true
};

const DEFAULT_SETTINGS = {
  mode: 'local',
  language: 'ru',
  theme: 'light',
  providers: [structuredClone(DEFAULT_PROVIDER)],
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

function normalizeProviders(savedProviders) {
  const defaultsById = new Map(DEFAULT_SETTINGS.providers.map(p => [p.id, p]));
  const list = Array.isArray(savedProviders) && savedProviders.length ? savedProviders : structuredClone(DEFAULT_SETTINGS.providers);
  return list.map((p, i) => {
    const base = defaultsById.get(p?.id) || DEFAULT_PROVIDER;
    return {
      ...structuredClone(base),
      ...p,
      id: String(p?.id || base.id || ('provider_' + i)),
      name: String(p?.name || base.name || 'Provider'),
      type: p?.type === 'ollama' ? 'ollama' : 'openai',
      baseUrl: String(p?.baseUrl ?? base.baseUrl ?? ''),
      apiKey: String(p?.apiKey ?? ''),
      model: String(p?.model ?? ''),
      enabled: p?.enabled !== false
    };
  });
}

export async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  const saved = (data && data[SETTINGS_KEY] && typeof data[SETTINGS_KEY] === 'object') ? data[SETTINGS_KEY] : {};
  const settings = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
  settings.providers = normalizeProviders(saved.providers || settings.providers);
  if (!settings.providers.some(p => p.id === settings.activeProviderId)) {
    settings.activeProviderId = settings.providers.find(p => p.enabled)?.id || settings.providers[0].id;
  }
  settings.mode = settings.mode === 'mcp' ? 'mcp' : 'local';
  settings.language = settings.language === 'en' ? 'en' : 'ru';
  settings.theme = settings.theme === 'dark' ? 'dark' : 'light';
  settings.temperature = Number.isFinite(Number(settings.temperature)) ? Number(settings.temperature) : DEFAULT_SETTINGS.temperature;
  settings.maxTokens = Number.isFinite(Number(settings.maxTokens)) ? Number(settings.maxTokens) : DEFAULT_SETTINGS.maxTokens;
  return settings;
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...(patch || {}) };
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'providers')) {
    next.providers = normalizeProviders(patch.providers);
    if (!next.providers.some(p => p.id === next.activeProviderId)) {
      next.activeProviderId = next.providers.find(p => p.enabled)?.id || next.providers[0].id;
    }
  }
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function resetSettings() {
  const fresh = structuredClone(DEFAULT_SETTINGS);
  await chrome.storage.local.set({ [SETTINGS_KEY]: fresh });
  return fresh;
}

export async function getChats() {
  const data = await chrome.storage.local.get(CHATS_KEY);
  return Array.isArray(data[CHATS_KEY]) ? data[CHATS_KEY] : [];
}

export async function saveChats(chats) {
  await chrome.storage.local.set({ [CHATS_KEY]: Array.isArray(chats) ? chats : [] });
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
  return { id: 'chat_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7), title: '', created: Date.now(), messages: [] };
}
