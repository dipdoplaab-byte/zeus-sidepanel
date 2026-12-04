import { getSettings, saveSettings, resetSettings } from './store.js';
import { setLang, t, applyI18n } from './i18n.js';
import { getModels } from './providers.js';
import { testOpenCode } from './opencode.js';

const $ = id => document.getElementById(id);
let S = null;

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function providerCard(p, idx) {
  const card = document.createElement('div');
  card.className = 'provider-card';
  card.dataset.id = p.id;
  card.innerHTML = `
    <div class="pc-head">
      <input type="checkbox" class="pc-enabled" ${p.enabled ? 'checked' : ''} title="Включить">
      <input type="text" class="pc-name" value="${escapeAttr(p.name)}" placeholder="Название">
      <span class="pc-badge">${p.type === 'ollama' ? 'OLLAMA' : 'OPENAI-API'}</span>
      <button class="pc-del" title="Удалить">×</button>
    </div>
    <div class="pc-grid">
      <label class="field"><span>Base URL</span><input class="pc-base" type="text" value="${escapeAttr(p.baseUrl)}" placeholder="http://127.0.0.1:11434"></label>
      <label class="field"><span>API key</span><input class="pc-key" type="password" value="${escapeAttr(p.apiKey)}" placeholder="sk-…"></label>
      <label class="field"><span>Модель</span><input class="pc-model" type="text" value="${escapeAttr(p.model)}" list="models-${idx}" placeholder="выберите или введите"><datalist id="models-${idx}"></datalist></label>
    </div>
    <div class="pc-actions">
      <button class="pc-test">Проверить и загрузить модели</button>
      <button class="pc-active">${S.activeProviderId === p.id ? '✓ Основной' : 'Сделать основным'}</button>
    </div>
    <div class="pc-models"></div>`;

  // Save the model as soon as it is chosen/changed, not only on the global Save button.
  const modelInput = card.querySelector('.pc-model');
  let modelTimer = null;
  modelInput.addEventListener('input', () => {
    clearTimeout(modelTimer);
    modelTimer = setTimeout(async () => { collect(); await saveSettings(S); }, 350);
  });
  modelInput.addEventListener('change', async () => { collect(); await saveSettings(S); });

  card.querySelector('.pc-del').onclick = async () => {
    const wasActive = S.activeProviderId === p.id;
    card.remove();
    collect();
    if (wasActive) S.activeProviderId = S.providers.find(x => x.enabled)?.id || S.providers[0]?.id || '';
    await saveSettings(S);
    renderProviders();
    toast('Провайдер удалён');
  };
  card.querySelector('.pc-active').onclick = () => {
    document.querySelectorAll('.pc-active').forEach(b => b.textContent = 'Сделать основным');
    card.querySelector('.pc-active').textContent = '✓ Основной';
    S.activeProviderId = p.id;
    collect();
  };
  card.querySelector('.pc-test').onclick = async () => {
    const btn = card.querySelector('.pc-test');
    const status = card.querySelector('.pc-models');
    btn.disabled = true;
    status.textContent = 'Проверка…';
    const probe = { ...p, name: card.querySelector('.pc-name').value, type: p.type,
      baseUrl: card.querySelector('.pc-base').value, apiKey: card.querySelector('.pc-key').value,
      model: card.querySelector('.pc-model').value };
    try {
      const models = await getModels(probe);
      status.textContent = models.length ? `${t('modelsFound')}: ${models.length}. ${models.slice(0, 6).join(', ')}` : t('noModels');
      const dl = card.querySelector('datalist');
      dl.innerHTML = models.map(m => `<option value="${escapeAttr(m)}"></option>`).join('');
      if (!probe.model && models.length) {
        card.querySelector('.pc-model').value = models[0];
        probe.model = models[0];
      }
    } catch (e) { status.textContent = t('connectionFail') + ': ' + e.message; }
    btn.disabled = false;
    collect();
    await saveSettings(S);
  };
  return card;
}

function escapeAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function renderProviders() {
  const list = $('provider-list');
  list.innerHTML = '';
  S.providers.forEach((p, i) => list.appendChild(providerCard(p, i)));
}

function collect() {
  const cards = Array.from(document.querySelectorAll('.provider-card'));
  const old = S.providers;
  S.providers = cards.map((card) => {
    const id = card.dataset.id;
    const prev = old.find(p => p.id === id) || old[0] || {};
    return {
      ...prev,
      id: id || prev.id,
      enabled: card.querySelector('.pc-enabled').checked,
      name: card.querySelector('.pc-name').value,
      baseUrl: card.querySelector('.pc-base').value,
      apiKey: card.querySelector('.pc-key').value,
      model: card.querySelector('.pc-model').value
    };
  });
  if (!S.providers.some(p => p.id === S.activeProviderId)) {
    S.activeProviderId = S.providers.find(p => p.enabled)?.id || S.providers[0]?.id || S.activeProviderId;
  }
  const modeChecked = document.querySelector('input[name="mode"]:checked');
  if (modeChecked) S.mode = modeChecked.value;
  S.bridgeUrl = $('cfg-bridgeUrl').value;
  S.opencodeUrl = $('cfg-opencodeUrl').value;
  S.opencodeModel = $('cfg-opencodeModel').value;
  S.autoConnect = $('cfg-autoConnect').checked;
  S.systemPrompt = $('cfg-systemPrompt').value;
  S.temperature = Number($('cfg-temperature').value);
  S.maxTokens = Number($('cfg-maxTokens').value);
  S.safeMode = $('cfg-safeMode').checked;
  S.showToolCalls = $('cfg-showToolCalls').checked;
  S.allowJs = $('cfg-allowJs').checked;
  S.language = $('cfg-language').value;
  S.theme = $('cfg-theme').value;
  return S;
}

function fill() {
  // Legacy saved values ('local'/'mcp') map to the new radio values ('build'/'plan').
  const legacyMode = { local: 'build', mcp: 'plan' };
  const mode = legacyMode[S.mode] || (S.mode === 'plan' ? 'plan' : 'build');
  const radio = document.querySelector(`input[name="mode"][value="${mode}"]`);
  if (radio) radio.checked = true;
  $('cfg-bridgeUrl').value = S.bridgeUrl;
  $('cfg-opencodeUrl').value = S.opencodeUrl;
  $('cfg-opencodeModel').value = S.opencodeModel || '';
  $('cfg-autoConnect').checked = !!S.autoConnect;
  $('cfg-systemPrompt').value = S.systemPrompt || '';
  $('cfg-temperature').value = S.temperature;
  $('cfg-maxTokens').value = S.maxTokens;
  $('cfg-safeMode').checked = !!S.safeMode;
  $('cfg-showToolCalls').checked = !!S.showToolCalls;
  $('cfg-allowJs').checked = !!S.allowJs;
  $('cfg-language').value = S.language || 'ru';
  $('cfg-theme').value = S.theme || 'light';
  document.body.dataset.theme = S.theme === 'dark' ? 'dark' : 'light';
  renderProviders();
  setLang(S.language);
  applyI18n();
}

function bind() {
  $('btn-add-provider').onclick = () => {
    collect();
    S.providers.push({
      id: 'prov_' + Date.now().toString(36), name: 'OpenAI-compatible', type: 'openai',
      baseUrl: 'https://api.openai.com/v1', apiKey: '', model: '', enabled: true
    });
    renderProviders();
  };
  $('btn-save').onclick = async () => {
    collect();
    await saveSettings(S);
    toast('Сохранено');
  };
  $('btn-reset').onclick = async () => {
    if (!confirm('Сбросить все настройки?')) return;
    S = await resetSettings();
    fill();
    toast('Настройки сброшены');
  };
  $('btn-close-settings').onclick = () => window.close();
  $('btn-test-bridge').onclick = () => {
    const url = $('cfg-bridgeUrl').value;
    $('plan-status').textContent = 'Проверка…';
    try {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { ws.close(); $('plan-status').textContent = t('connectionFail'); }, 2500);
      ws.onopen = () => { clearTimeout(timer); $('plan-status').textContent = t('connectionOk') + ' · WebSocket'; ws.close(); };
      ws.onerror = () => { clearTimeout(timer); $('plan-status').textContent = t('connectionFail'); };
    } catch (e) { $('plan-status').textContent = e.message; }
  };
  $('btn-test-opencode').onclick = async () => {
    $('plan-status').textContent = 'Проверка…';
    try {
      await testOpenCode($('cfg-opencodeUrl').value);
      $('plan-status').textContent = t('connectionOk') + ' · OpenCode';
    } catch (e) { $('plan-status').textContent = t('connectionFail') + ': ' + e.message; }
  };
  $('cfg-language').onchange = () => { collect(); setLang(S.language); applyI18n(); renderProviders(); };
  $('cfg-theme').onchange = () => { collect(); document.body.dataset.theme = S.theme === 'dark' ? 'dark' : 'light'; saveSettings(S); };
}

async function init() {
  S = await getSettings();
  fill();
  bind();
}

init().catch(e => toast('Init: ' + e.message));
