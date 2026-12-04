function base(u) { return String(u || 'http://127.0.0.1:4096').replace(/\/+$/, ''); }

export async function testOpenCode(url) {
  const res = await fetch(base(url) + '/session', { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('OpenCode HTTP ' + res.status);
  const sessions = await res.json();
  return Array.isArray(sessions);
}

export async function createSession(url, model) {
  const body = { title: 'Zeus panel ' + new Date().toLocaleString() };
  if (model) body.model = model;
  const res = await fetch(base(url) + '/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('OpenCode create session HTTP ' + res.status);
  return await res.json();
}

export async function sendMessage({ url, sessionId, model, text, signal, onEvent }) {
  let sid = sessionId;
  if (!sid) {
    const session = await createSession(url, model);
    sid = session.id;
    onEvent?.({ type: 'session', sessionId: sid });
  }
  const body = { parts: [{ type: 'text', text }] };
  if (model) body.model = model;
  const res = await fetch(base(url) + '/session/' + encodeURIComponent(sid) + '/message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error('OpenCode HTTP ' + res.status + ': ' + errText);
  }
  const data = await res.json();
  const parts = Array.isArray(data.parts) ? data.parts : [];
  const textOut = parts
    .filter(p => p && p.type === 'text' && typeof p.text === 'string')
    .map(p => p.text)
    .join('\n');
  onEvent?.({ type: 'token', text: textOut });
  return textOut || 'OpenCode вернул пустой ответ.';
}

export async function abortSession(url, sessionId) {
  if (!sessionId) return;
  try {
    await fetch(base(url) + '/session/' + encodeURIComponent(sessionId) + '/abort', { method: 'POST' });
  } catch { /* ignore */ }
}
