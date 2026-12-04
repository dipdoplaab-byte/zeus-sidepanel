import { callTool, resultToLLMContent } from './tools.js';

function baseUrlOf(p) { return String(p.baseUrl || '').replace(/\/+$/, ''); }
function headersOf(p) {
  const h = { 'Content-Type': 'application/json' };
  if (p.apiKey) h['Authorization'] = 'Bearer ' + p.apiKey;
  return h;
}

export async function getModels(provider) {
  const base = baseUrlOf(provider);
  if (!base) return [];
  if (provider.type === 'ollama') {
    const res = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
    const data = await res.json();
    return (data.models || []).map(m => m.name).sort();
  }
  const res = await fetch(base + '/models', { headers: headersOf(provider), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 120));
  const data = await res.json();
  return (data.data || []).map(m => m.id).sort();
}

export async function testProvider(provider) {
  const models = await getModels(provider);
  return models;
}

function toOllamaMessages(messages) {
  return messages.map(m => {
    const out = { role: m.role, content: typeof m.content === 'string' ? m.content : (m.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n') };
    if (Array.isArray(m.content)) {
      out.images = m.content.filter(c => c.type === 'image_url' && c.image_url?.url)
        .map(c => c.image_url.url.split(',')[1] || '').filter(Boolean);
    }
    if (m.tool_calls) {
      out.tool_calls = m.tool_calls.map(tc => ({
        function: {
          name: tc.function.name,
          arguments: typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : (tc.function.arguments || {})
        }
      }));
    }
    if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
    if (m.name) out.name = m.name;
    return out;
  });
}

async function* ollamaStream(provider, messages, tools, settings, signal) {
  const body = {
    model: provider.model,
    messages: toOllamaMessages(messages),
    stream: true,
    options: { temperature: Number(settings.temperature ?? 0.3), num_predict: Number(settings.maxTokens || 4096) }
  };
  if (tools && tools.length) body.tools = tools.map(t => ({
    type: 'function',
    function: { name: t.function.name, description: t.function.description, parameters: t.function.parameters }
  }));
  const res = await fetch(baseUrlOf(provider) + '/api/chat', { method: 'POST', headers: headersOf(provider), body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error('Ollama HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let json;
      try { json = JSON.parse(line); } catch { continue; }
      if (json.error) throw new Error(json.error);
      if (json.message) yield { content: json.message.content || '', tool_calls: json.message.tool_calls || [], done: !!json.done, done_reason: json.done_reason || '' };
    }
  }
}

async function* openAIStream(provider, messages, tools, settings, signal) {
  const body = {
    model: provider.model,
    messages,
    stream: true,
    temperature: Number(settings.temperature ?? 0.3),
    max_tokens: Number(settings.maxTokens || 4096)
  };
  if (tools && tools.length) body.tools = tools;
  const res = await fetch(baseUrlOf(provider) + '/chat/completions', { method: 'POST', headers: headersOf(provider), body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      let json;
      try { json = JSON.parse(payload); } catch { continue; }
      const delta = json.choices?.[0]?.delta || {};
      const finish = json.choices?.[0]?.finish_reason || '';
      yield { content: delta.content || '', tool_calls: delta.tool_calls || [], finish_reason: finish };
    }
  }
}

function mergeCalls(existing, incoming, providerType) {
  for (const part of incoming) {
    const idx = part.index ?? 0;
    if (!existing[idx]) existing[idx] = { id: part.id || ('call_' + Date.now() + '_' + idx), type: 'function', function: { name: '', arguments: '' } };
    const c = existing[idx];
    if (part.id) c.id = part.id;
    if (part.function?.name) c.function.name += part.function.name;
    if (part.function?.arguments) {
      if (typeof part.function.arguments === 'string') c.function.arguments += part.function.arguments;
      else c.function.arguments = JSON.stringify(part.function.arguments);
    }
    if (providerType === 'ollama' && part.function?.arguments && typeof part.function.arguments !== 'string') {
      c.function.arguments = JSON.stringify(part.function.arguments);
    }
  }
}

function normalizeArgs(tc) {
  const a = tc.function?.arguments;
  if (!a) return {};
  if (typeof a === 'object') return a;
  try { return JSON.parse(a); } catch { return {}; }
}

/**
 * Chat with a provider, executing browser tools in a loop.
 * onEvent({type:'token'|'tool'|'plan', ...})
 */
export async function chat({ provider, settings, messages, tools, allowTools, signal, onEvent }) {
  const isOllama = provider.type === 'ollama';
  const makeStream = (msgs) => isOllama
    ? ollamaStream(provider, msgs, tools, settings, signal)
    : openAIStream(provider, msgs, tools, settings, signal);
  return runLoop({ makeStream, isOllama, messages, tools, allowTools, signal, onEvent });
}

function looksLikeUnfinishedIntent(text, tools = []) {
  const t = String(text || '').trim();
  if (!t) return false;
  const hasRenderHtml = tools.some(tool => tool?.function?.name === 'render_html');
  const hasHtmlCode = /```html|<!doctype html|<html[\s>]|<body[\s>]/i.test(t);
  if (hasRenderHtml && hasHtmlCode) return true;
  if (t.length > 900) return false;
  // If it already looks like a substantive answer, don't nudge.
  if (/[?？]\s*$/.test(t) && t.length < 220) return false;
  const intent = /(\b(i('| a)?m going to|i will|let me|now i('| wi)?ll|i('| wi)?ll start|starting now|working on it|i can do that|sure[,! ]|okay[,! ] i|i'll)\b|сейчас|давай|начну|начинаю|сделаю|создам|построю|соберу|исправлю|добавлю|напишу|реализую|приступаю|щас|планирую|могу сделать|да, могу)/i;
  const hasCompletion = /(\b(done|finished|here('| i)?s the result|summary of what i did)\b|готово|сделано|вот результат|итог|страница готова|я обновил|я создал)/i;
  return intent.test(t) && !hasCompletion.test(t);
}

async function runLoop({ makeStream, isOllama, messages, tools, allowTools, signal, onEvent }) {
  const working = messages.slice();
  const MAX_ROUNDS = 24;
  let emptyRounds = 0;
  let transientErrors = 0;
  let intentNudges = 0;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let text = '';
    const calls = [];
    let finishReason = '';
    try {
      const stream = makeStream(working);
      for await (const chunk of stream) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (chunk.content) {
          text += chunk.content;
          onEvent?.({ type: 'token', text: chunk.content });
        }
        if (chunk.tool_calls?.length) mergeCalls(calls, chunk.tool_calls, isOllama ? 'ollama' : 'openai');
        if (chunk.finish_reason) finishReason = chunk.finish_reason;
        if (chunk.done_reason) finishReason = chunk.done_reason;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      // A dropped stream should not silently end the task. Nudge once, then retry.
      if (transientErrors < 2) {
        transientErrors++;
        working.push({ role: 'user', content: `The previous request was interrupted (${err.message}). Continue the task from where you stopped.` });
        continue;
      }
      throw err;
    }

    if (!calls.length) {
      if (text.trim()) {
        const canUseTools = (allowTools !== false) && Array.isArray(tools) && tools.length > 0;
        const truncated = /length|max_tokens/i.test(finishReason);
        if (truncated && intentNudges < 3) {
          intentNudges++;
          working.push({ role: 'assistant', content: text });
          working.push({ role: 'user', content: 'Your previous response was cut off. Continue exactly where you stopped.' });
          continue;
        }
        if (canUseTools && intentNudges < 2 && looksLikeUnfinishedIntent(text, tools)) {
          intentNudges++;
          working.push({ role: 'assistant', content: text });
          working.push({ role: 'user', content: 'Do not just describe the action — actually perform it now using the available tools. If the task is already complete, give the final result only.' });
          continue;
        }
        return text;
      }
      // Some models emit an empty turn in the middle of a task. Push them forward.
      emptyRounds++;
      if (emptyRounds > 2) return 'Задача не завершена: модель несколько раз вернула пустой ответ.';
      working.push({ role: 'user', content: 'Continue the unfinished task. Use a tool when needed, or give the final answer.' });
      continue;
    }

    emptyRounds = 0;
    transientErrors = 0;
    const validCalls = calls.filter(c => c && c.function?.name);
    if (!validCalls.length) {
      if (text.trim()) {
        const canUseTools = (allowTools !== false) && Array.isArray(tools) && tools.length > 0;
        if (canUseTools && intentNudges < 2 && looksLikeUnfinishedIntent(text, tools)) {
          intentNudges++;
          working.push({ role: 'assistant', content: text });
          working.push({ role: 'user', content: 'Do not just describe the action — actually perform it now using the available tools. If the task is already complete, give the final result only.' });
          continue;
        }
        return text;
      }
      emptyRounds++;
      if (emptyRounds > 2) return 'Задача не завершена: модель несколько раз вернула пустой ответ.';
      working.push({ role: 'user', content: 'Continue the unfinished task. Use a tool when needed, or give the final answer.' });
      continue;
    }
    const assistantMsg = { role: 'assistant', content: text || null, tool_calls: validCalls.map(c => ({
      id: c.id, type: 'function', function: { name: c.function.name, arguments: typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments) }
    })) };
    working.push(assistantMsg);

    for (const call of validCalls) {
      const name = call.function?.name;
      const args = normalizeArgs(call);
      onEvent?.({ type: 'tool', name, args, state: 'running' });
      try {
        const result = await callTool(name, args);
        onEvent?.({ type: 'tool', name, args, state: 'done', result });
        working.push({
          role: 'tool', tool_call_id: call.id, name,
          content: resultToLLMContent(result)
        });
      } catch (err) {
        onEvent?.({ type: 'tool', name, args, state: 'error', error: err.message });
        working.push({ role: 'tool', tool_call_id: call.id, name, content: JSON.stringify({ ok: false, error: err.message }) });
      }
    }
  }
  return 'Задача не завершена за 24 шага.';
}
