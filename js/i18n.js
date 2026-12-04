const DICT = {
  ru: {
    menuSettings: 'Настройки', menuModeBuild: 'Build', menuModePlan: 'Plan',
    menuTheme: 'Тёмная тема', menuClear: 'Очистить чат', menuExport: 'Экспорт чата', menuAbout: 'О расширении',
    settingsSub: 'Настройки расширения',
    modeTitle: 'Режим работы', modeBuildTitle: 'Build',
    modeBuildDesc: 'Агент собирает HTML прямо в браузере через ваши модели или локальную Ollama. Доступа к ПК нет.',
    modePlanTitle: 'Plan',
    modePlanDesc: 'Агент только планирует действия и объясняет шаги, не меняя страницу.',
    providersTitle: 'Провайдеры моделей', addProvider: 'Добавить',
    providersHint: 'Базовый провайдер — локальная Ollama (http://127.0.0.1:11434). Список моделей подтягивается автоматически.',
    opencodeTitle: 'Plan · мост OpenCode', bridgeUrl: 'Адрес моста (WebSocket)', opencodeUrl: 'API',
    opencodeModel: 'Модель (необязательно)', autoConnect: 'Подключаться к мосту автоматически',
    testBridge: 'Проверить мост', testOpencode: 'Проверить API',
    behaviorTitle: 'Поведение', systemPrompt: 'Системный промпт', temperature: 'Температура',
    maxTokens: 'Максимум токенов', safeMode: 'Safe Mode (безопасный режим)',
    showToolCalls: 'Показывать вызовы инструментов', allowJs: 'Разрешить произвольный JS на странице (опасно)',
    language: 'Язык интерфейса', theme: 'Тема', themeLight: 'Светлая', themeDark: 'Тёмная',
    reset: 'Сбросить', save: 'Сохранить', close: 'Закрыть',
    brandName: 'Zeus', greeting: 'Привет, я Zeus',
    greetingText: 'Скажи, что сделать на этой странице — и я помогу.',
    suggestion1: 'Что на этой странице?', suggestion2: 'Кратко перескажи статью', suggestion3: 'Заполни форму на странице',
    newChat: 'Новый чат', history: 'История чатов', askPlaceholder: 'Напиши сообщение…',
    thinking: 'работает…', disclaimer: 'Проверяй важную информацию.',
    buildLabel: 'BUILD', planLabel: 'PLAN', planReady: 'готово', apiUnavailable: 'API недоступен', session: 'сессия', chatCleared: 'Чат очищен',
    noModels: 'Модели не найдены', modelsFound: 'Найдено моделей', connectionOk: 'Подключение OK',
    connectionFail: 'Нет подключения', exported: 'Чат скопирован в буфер',
    needModel: 'Выберите модель в настройках', needBridge: 'Мост Plan недоступен. Проверьте настройки и запуск моста.',
    toolDone: 'готово', toolError: 'ошибка', toolRunning: 'выполняется…',
    themeSwitched: 'Тема переключена',
    about: 'Zeus v1.6 — панель браузера с режимами Build (сборка HTML во вкладке) и Plan (планирование через мост OpenCode).'
  },
  en: {
    menuSettings: 'Settings', menuModeBuild: 'Build', menuModePlan: 'Plan',
    menuTheme: 'Dark theme', menuClear: 'Clear chat', menuExport: 'Export chat', menuAbout: 'About',
    settingsSub: 'Extension settings',
    modeTitle: 'Working mode', modeBuildTitle: 'Build',
    modeBuildDesc: 'The agent builds HTML directly in the browser tab using your models or local Ollama. No PC access.',
    modePlanTitle: 'Plan',
    modePlanDesc: 'The agent only plans actions and explains steps without changing the page.',
    providersTitle: 'Model providers', addProvider: 'Add',
    providersHint: 'Default provider is local Ollama (http://127.0.0.1:11434). Model list is fetched automatically.',
    opencodeTitle: 'Plan · OpenCode bridge', bridgeUrl: 'Bridge URL (WebSocket)', opencodeUrl: 'API',
    opencodeModel: 'Model (optional)', autoConnect: 'Connect to bridge automatically',
    testBridge: 'Test bridge', testOpencode: 'Test API',
    behaviorTitle: 'Behavior', systemPrompt: 'System prompt', temperature: 'Temperature',
    maxTokens: 'Max tokens', safeMode: 'Safe Mode', showToolCalls: 'Show tool calls',
    allowJs: 'Allow arbitrary JS on page (unsafe)', language: 'Interface language',
    theme: 'Theme', themeLight: 'Light', themeDark: 'Dark',
    reset: 'Reset', save: 'Save', close: 'Close',
    brandName: 'Zeus', greeting: 'Hi, I\'m Zeus',
    greetingText: 'Tell me what to do on this page and I\'ll help.',
    suggestion1: 'What is on this page?', suggestion2: 'Summarize this article', suggestion3: 'Fill the form on this page',
    newChat: 'New chat', history: 'Chat history', askPlaceholder: 'Write a message…',
    thinking: 'working…', disclaimer: 'Check important information.',
    buildLabel: 'BUILD', planLabel: 'PLAN', planReady: 'ready', apiUnavailable: 'API unavailable', session: 'session', chatCleared: 'Chat cleared',
    noModels: 'No models found', modelsFound: 'Models found', connectionOk: 'Connection OK',
    connectionFail: 'No connection', exported: 'Chat copied to clipboard',
    needModel: 'Select a model in settings', needBridge: 'Plan bridge unavailable. Check settings and start the bridge.',
    toolDone: 'done', toolError: 'error', toolRunning: 'running…',
    themeSwitched: 'Theme switched',
    about: 'Zeus v1.6 — browser panel with Build (HTML in the tab) and Plan (planning via the OpenCode bridge) modes.'
  }
};

let currentLang = 'ru';
export function setLang(lang) { currentLang = lang === 'en' ? 'en' : 'ru'; }
export function t(key) { return (DICT[currentLang] && DICT[currentLang][key]) || DICT.ru[key] || key; }
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
}
