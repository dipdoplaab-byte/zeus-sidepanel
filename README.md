# Zeus AI Sidepanel

Zeus is a Chrome/Chromium browser extension (Manifest V3) that adds an AI assistant to the browser side panel. It lets you chat with your own models (for example Ollama or any compatible provider endpoint) or use **Plan mode** through a local OpenCode bridge.

## What it does

- **Side panel chat UI** - opens inside the browser side panel so the assistant is always available next to the current page.
- **Two working modes**
  - **Build mode** - the agent works with your configured model provider (Ollama or another compatible endpoint) and can use browser tools to build or change content in the current tab.
  - **Plan mode** - the agent connects to OpenCode through a local bridge and focuses on planning/explaining steps without changing the page.
- **Chat history** - create, switch, and keep multiple conversations.
- **Page-aware assistance** - content script integration for working with the active tab/page context.
- **Attachments and voice input** - attach files/images and use voice input from the composer.
- **Themes and UI controls** - light/dark theme toggle and compact side-panel interface.
- **Settings page** - configure provider/model/bridge behavior from the extension options.

## Project structure

```text
extension/
├── manifest.json        # Chrome extension manifest (MV3)
├── sidepanel.html       # Side panel UI
├── settings.html        # Settings page
├── css/
│   └── style.css        # UI styles
├── js/
│   ├── app.js           # Main side panel app logic
│   ├── background.js    # Service worker (side panel behavior, context menus, bridge)
│   ├── content.js       # Content script for page integration
│   ├── providers.js     # Model/provider requests
│   ├── bridge-client.js # Plan-mode WebSocket bridge client
│   ├── opencode.js      # OpenCode integration
│   ├── store.js         # Local storage/state
│   ├── tools.js         # Tool definitions/loading
│   ├── tools.json       # Tool schema/config
│   ├── settings.js      # Settings page logic
│   └── i18n.js          # UI translations
└── icons/               # Extension icons
```

## Requirements

- A Chromium-based browser with side panel support (Chrome 114+).
- For Build mode: a running model provider (for example Ollama) or a compatible API endpoint.
- For Plan mode: a running local OpenCode bridge configured in settings.

## Installation (unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions/` in your browser.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the `extension` folder.

## Setup

1. Open the Zeus side panel.
2. Open **Settings** from the menu.
3. Configure your provider (Ollama / custom endpoint) or Plan bridge connection.
4. Start a new chat and choose the mode you need.

## Modes

### Build mode

Uses the selected provider/model directly. The assistant can use built-in browser tools (read page, click, fill, render HTML, etc.) when needed.

### Plan mode

Uses a local OpenCode bridge (WebSocket/API settings). The assistant is intended for planning and step-by-step guidance without modifying the page.

## Permissions

The extension requests permissions such as `sidePanel`, `activeTab`, `tabs`, `scripting`, `storage`, `contextMenus`, `notifications`, and `alarms` to provide side-panel chat, page interaction, saved settings/history, and service-worker keepalive for the bridge.

Host access is used for configured local/provider/bridge endpoints and page integration.

## Notes

- This repository contains the extension source code (no build step required).
- Review and configure endpoints before use, especially if you connect to local services.
- The optional **Allow arbitrary JS** setting lets the assistant execute JavaScript in the active page (MAIN world) through the `run_js` tool. Enable it only when you trust the model/prompt and understand the risk.

## License

This project is released as open source under the MIT License.
