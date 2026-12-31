export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function message(j, fallback) {
  const d = j && j.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map(e => `${(e.loc || []).slice(-1)[0] ?? ''}: ${e.msg}`).join('; ');
  return fallback;
}

export function makeApi(token, onAuthFail) {
  const api = async (path, o = {}) => {
    const h = { Authorization: 'Bearer ' + token };
    let body = o.body;
    if (body && !(body instanceof FormData)) {
      if (typeof body !== 'string') body = JSON.stringify(body);
      h['Content-Type'] = 'application/json';
    }
    const r = await fetch('/api' + path, { ...o, body, headers: h });
    if (r.status === 401) onAuthFail && onAuthFail();
    if (!r.ok) throw new Error(message(await r.json().catch(() => ({})), r.statusText));
    return r;
  };
  api.get = p => api(p).then(r => r.json());
  api.post = (p, b = {}) => api(p, { method: 'POST', body: b }).then(r => r.json());
  api.put = (p, b) => api(p, { method: 'PUT', body: b }).then(r => r.json());
  api.del = p => api(p, { method: 'DELETE' }).then(r => r.json());
  return api;
}
