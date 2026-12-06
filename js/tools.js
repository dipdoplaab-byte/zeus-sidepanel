export async function loadToolDefs() {
  const res = await fetch(chrome.runtime.getURL('js/tools.json'));
  return res.json();
}

export function toOpenAITools(defs, opts = false) {
  const options = typeof opts === 'object' && opts ? opts : { allowJs: !!opts, safeMode: false };
  const allowJs = !!options.allowJs;
  const safeMode = !!options.safeMode;
  const blocked = new Set();
  if (!allowJs) blocked.add('run_js');
  if (safeMode) {
    blocked.add('run_js');
    blocked.add('navigate');
    blocked.add('close_tab');
    blocked.add('render_html');
  }
  return defs
    .filter(d => !blocked.has(d.name))
    .map(d => ({
      type: 'function',
      function: {
        name: d.name,
        description: d.description,
        parameters: d.parameters || { type: 'object', properties: {} }
      }
    }));
}

export async function callTool(name, args = {}) {
  const response = await chrome.runtime.sendMessage({ type: 'TOOL', name, args });
  if (!response) throw new Error('No response from background');
  if (!response.ok) throw new Error(response.error || 'Tool failed');
  return response.result;
}

export function resultToText(result) {
  let text;
  if (typeof result === 'string') text = result;
  else text = JSON.stringify(result, null, 2);
  if (text.length > 20000) text = text.slice(0, 20000) + '\n...[truncated]';
  return text;
}

export function resultToLLMContent(result) {
  const content = [{ type: 'text', text: resultToText(result) }];
  if (result && typeof result === 'object' && result.dataUrl && typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/')) {
    content.push({ type: 'image_url', image_url: { url: result.dataUrl } });
  }
  return content;
}

export function resultToToolContent(result) {
  const content = [{ type: 'text', text: resultToText(result) }];
  if (result && typeof result === 'object' && result.dataUrl && typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/')) {
    content.push({
      type: 'image',
      data: result.dataUrl.split(',')[1] || '',
      mimeType: 'image/png'
    });
  }
  return content;
}
