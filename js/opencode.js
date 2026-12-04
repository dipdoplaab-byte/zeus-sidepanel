function base(u) { return String(u || 'http://127.0.0.1:4096').replace(/\/+$/, ''); }

function normalizeModel(model) {
  if (!model) return undefined;
  if (typeof model === 'object' && model.modelID) return model;
  const raw = String(model).trim();
  if (!raw) return undefined;
  if (raw.includes('/')) {
    const [providerID, ...rest] = raw.split('/');
    const modelID = rest.join('/').trim();
    if (providerID && modelID) return { providerID: providerID.trim(), modelID };
  }
  // Fallback: send as modelID only; server may resolve default provider.
  return { modelID: raw };
}

export async function testOpenCode(url) {
  const res = await fetch(base(url) + '/session', { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('OpenCode HTTP ' + res.status);
  const sessions = await res.json();
  return Array.isArray(sessions);
}

export async function createSession(url, model) {
  const body = { title: 'Zeus panel ' + new Date().toLocaleString() };
  const m = normalizeModel(model);
  if (m) body.model = m;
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
    sid = session?.id;
    if (!sid) throw new Error('OpenCode did not return a session id');
    onEvent?.({ type: 'session', sessionId: sid });
  }
  const body = { parts: [{ type: 'text', text: String(text || '') }] };
  const m = normalizeModel(model);
  if (m) body.model = m;
  const res = await fetch(base(url) + '/session/' + encodeURIComponent(sid) + '/message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  if (!res.ok) {
    const errText = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error('OpenCode HTTP ' + res.status + (errText ? ': ' + errText : ''));
  }
  const data = await res.json();
  const parts = Array.isArray(data?.parts) ? data.parts : [];
  const textOut = parts
    .filter(p => p && p.type === 'text' && typeof p.text === 'string')
    .map(p => p.text)
    .join('\n')
    .trim();
  const fallback = 'OpenCode returned no text response.';
  const out = textOut || fallback;
  onEvent?.({ type: 'token', text: out });
  return out;
}

export async function abortSession(url, sessionId) {
  if (!sessionId) return;
  try {
    await fetch(base(url) + '/session/' + encodeURIComponent(sessionId) + '/abort', { method: 'POST' });
  } catch { /* ignore */ }
}
