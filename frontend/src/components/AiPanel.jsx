import { useEffect, useMemo, useRef, useState } from 'react';
import { useCtx } from '../ctx.js';
import { downloadBlob } from '../lib.js';
import { BOLT } from './Logo.jsx';

const KEY = 'edi_threads';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const store = v => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 60))); } catch { /* storage full or blocked */ } };
export const clearThreads = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
const FILES = new Map();   // message key -> File kept in memory only (for the optional import button)
const ACCEPT = '.csv,.tsv,.xlsx,.xlsm,.txt,.md,.json,.pdf';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function WorkTab() {
  const { api, t, villages, toast } = useCtx();
  const [out, setOut] = useState(null), [busy, setBusy] = useState(false), [budget, setBudget] = useState(50), [vid, setVid] = useState('');
  const run = async fn => { setBusy(true); try { setOut(await fn()); } catch (e) { setOut({ error: e.message }); } setBusy(false); };
  const rank = () => run(async () => ({ title: t('w.rank'), cols: ['Village', 'State', 'EDI', 'Priority'],
    rows: [...villages].sort((a, b) => (b.invest_score ?? -1) - (a.invest_score ?? -1) || b.priority - a.priority).slice(0, 8).map(v => [v.name, v.state, v.edi, v.invest_score ?? v.priority]) }));
  const plan = () => run(async () => { const r = await api.post('/planning/allocate', { budget_lakh: +budget, state: '' });
    return { title: `${t('w.budget')} – ₹${budget} lakh`, cols: ['Village', 'State', 'EDI', 'Cost ₹L'], rows: r.selected.map(v => [v.name, v.state, v.edi, v.cost_lakh]), note: `Spent ₹${r.spent_lakh} lakh · left ₹${r.left_lakh} lakh · ${r.label}. ${r.assumptions}` }; });
  const states = () => run(async () => { const r = await api.get('/reports/states');
    return { title: t('w.state'), cols: ['State', 'Villages', 'Population', 'EDI'], rows: r.map(x => [x.state, x.villages, x.population, x.edi]) }; });
  const brief = () => run(async () => { if (!vid) throw new Error(t('w.pick')); const r = await api.get(`/villages/${vid}/brief`);
    return { title: t('w.brief'), text: r.answer, note: `${r.type} · confidence: ${r.confidence} · ${r.limitations}` }; });
  const exp = async () => { try { downloadBlob(await (await api('/villages/export')).blob(), 'edi_villages.csv'); } catch (e) { toast(e.message); } };
  return (<div className="ai-wrap"><div className="workgrid">
    <div className="work"><h4>{t('w.rank')}</h4><p>{t('w.rankd')}</p><button className="b" disabled={busy} onClick={rank}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.budget')}</h4><p>{t('w.budgetd')}</p><input type="number" min="1" value={budget} onChange={e => setBudget(e.target.value)} aria-label={t('w.budgetIn')} /><button className="b" disabled={busy} onClick={plan}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.state')}</h4><p>{t('w.stated')}</p><button className="b" disabled={busy} onClick={states}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.brief')}</h4><p>{t('w.briefd')}</p><select value={vid} onChange={e => setVid(e.target.value)}><option value="">{t('w.pick')}</option>{villages.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select><button className="b" disabled={busy} onClick={brief}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.export')}</h4><p>{t('w.exportd')}</p><button className="g" onClick={exp}>CSV</button></div></div>
    {out && <div className="card">{out.error ? <p className="err">{out.error}</p> : <>
      <h3>{out.title}</h3>{out.text && <p>{out.text}</p>}
      {out.cols && (out.rows.length ? <div className="twrap"><table><thead><tr>{out.cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{out.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : <div className="empty">{t('noRecords')}</div>)}
      {out.note && <small className="muted">{out.note}</small>}</>}</div>}</div>);
}

export default function AiPanel({ open, onClose }) {
  const { api, t, lang, prefs, toast, villages, canEdit, reloadVillages } = useCtx();
  const fileRef = useRef();
  const [mode, setMode] = useState('chat'), [threads, setThreads] = useState(load), [tid, setTid] = useState(null);
  const [files, setFiles] = useState([]), [plus, setPlus] = useState(false), [vpick, setVpick] = useState(false);
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [listening, setListening] = useState(false), [filter, setFilter] = useState(''), [side, setSide] = useState(false);
  const end = useRef(), taRef = useRef();
  const cur = threads.find(x => x.id === tid) || null, msgs = cur ? cur.msgs : [];
  useEffect(() => { const sync = () => setThreads(load()); window.addEventListener('edi-threads', sync); return () => window.removeEventListener('edi-threads', sync); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length, busy, mode]);
  useEffect(() => { const f = e => e.key === 'Escape' && open && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [open, onClose]);
  useEffect(() => { if (!plus) return; const f = e => { if (!e.target.closest?.('.plus-wrap')) { setPlus(false); setVpick(false); } }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, [plus]);
  const save = v => { setThreads(v); store(v); };
  const shown = useMemo(() => threads.filter(x => !filter || x.title.toLowerCase().includes(filter.toLowerCase())), [threads, filter]);
  const newChat = () => { setTid(null); setMode('chat'); setSide(false); setQ(''); };
  const del = id => { save(threads.filter(x => x.id !== id)); if (id === tid) setTid(null); };
  const addFiles = list => {
    const ok = [];
    for (const f of Array.from(list || [])) {
      if (f.size > 5 * 1024 * 1024) { toast(`${f.name}: ${t('ai.tooBig')}`); continue; }
      ok.push(f);
    }
    setFiles(x => [...x, ...ok].slice(0, 3)); setPlus(false);
  };
  const send = async text => {
    const question = (text ?? q).trim(), att = files;
    if ((!question && !att.length) || busy) return;
    const shownQ = (question || t('ai.analyse')) + (att.length ? '\n📎 ' + att.map(f => f.name).join(', ') : '');
    setQ(''); setFiles([]); setBusy(true); setMode('chat'); setPlus(false);
    let id = tid, list = threads;
    if (!cur) { id = uid(); list = [{ id, title: (question || att[0]?.name || t('ai.new')).slice(0, 40), msgs: [] }, ...threads]; setTid(id); }
    const put = (l, m) => l.map(x => x.id === id ? { ...x, msgs: [...x.msgs, m] } : x);
    list = put(list, { r: 'u', t: shownQ }); save(list);
    const meta = j => `${j.type} · source: ${(j.source || []).join(', ')}${j.data_date ? ' · date: ' + j.data_date : ''} · confidence: ${j.confidence} · ${j.limitations}`;
    for (const f of att) {
      let reply;
      try {
        const fd = new FormData(); fd.append('file', f);
        const j = await (await api('/ai/attach?question=' + encodeURIComponent(question.slice(0, 500)), { method: 'POST', body: fd })).json();
        const key = uid(); if (j.can_import) FILES.set(key, f);
        reply = { r: 'a', t: j.answer, meta: meta(j), imp: j.can_import ? key : undefined };
      } catch (e) { reply = { r: 'a', t: `${f.name}: ${e.message}`, err: true }; }
      list = put(list, reply); save(list);
    }
    if (question) {
      let reply;
      try { const hist = (cur ? cur.msgs : []).filter(m => !m.err).slice(-6).map(m => ({ r: m.r, t: String(m.t).slice(0, 800) }));
      const j = await api.post('/ai', { question, history: hist }); reply = { r: 'a', t: j.answer, meta: meta(j) }; }
      catch (e) { reply = { r: 'a', t: 'Error: ' + e.message, err: true }; }
      list = put(list, reply); save(list);
    }
    setBusy(false);
  };
  const attachVillage = async v => {
    setVpick(false); setPlus(false); setBusy(true); setMode('chat');
    let id = tid, list = threads;
    if (!cur) { id = uid(); list = [{ id, title: v.name.slice(0, 40), msgs: [] }, ...threads]; setTid(id); }
    const put = (l, m) => l.map(x => x.id === id ? { ...x, msgs: [...x.msgs, m] } : x);
    list = put(list, { r: 'u', t: `🏘 ${v.name}` }); save(list);
    let reply;
    try { const j = await api.get(`/villages/${v.id}/brief`); reply = { r: 'a', t: j.answer, meta: `${j.type} · confidence: ${j.confidence} · ${j.limitations}` }; }
    catch (e) { reply = { r: 'a', t: 'Error: ' + e.message, err: true }; }
    save(put(list, reply)); setBusy(false);
  };
  const importFile = async key => {
    const f = FILES.get(key); if (!f) { toast(t('ai.gone')); return; }
    if (!confirm(t('ai.confirmImp'))) return;
    try { const fd = new FormData(); fd.append('file', f); const j = await (await api('/villages/import', { method: 'POST', body: fd })).json();
      toast(`${t('ai.imported')}: ${j.imported}${j.errors?.length ? ' · ' + j.errors[0] : ''}`); reloadVillages(); } catch (e) { toast(e.message); }
  };
  const mic = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast(t('ai.noVoice')); return; }
    const r = new SR(); r.lang = lang === 'hi' ? 'hi-IN' : 'en-IN'; r.interimResults = false;
    r.onresult = e => setQ(x => (x ? x + ' ' : '') + e.results[0][0].transcript); r.onend = () => setListening(false); r.onerror = () => setListening(false);
    setListening(true); r.start();
  };
  const chips = ['ai.c1', 'ai.c2', 'ai.c3', 'ai.c4'];
  return (<div className={'ai-panel' + (open ? ' open' : '')} aria-hidden={!open} role="complementary" aria-label={t('ai')}>
    <aside className={'ai-side' + (side ? ' open' : '')}>
      <h4>{t('ai.history')}</h4>
      <button className="newchat" onClick={newChat}>＋ {t('ai.new')}</button>
      <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('ai.search')} />
      <div className="threads">{shown.length ? shown.map(x => <div key={x.id} className={'thread' + (x.id === tid ? ' on' : '')}>
        <button className="tt" onClick={() => { setTid(x.id); setMode('chat'); setSide(false); }}>{x.title}</button>
        <button className="x" onClick={() => del(x.id)} aria-label="Delete chat">✕</button></div>) : <p className="muted" style={{ fontSize: 13 }}>{t('ai.empty')}</p>}</div>
    </aside>
    {side && <div className="m-backdrop" style={{ opacity: 1, pointerEvents: 'auto', zIndex: 65, display: 'block' }} onClick={() => setSide(false)} />}
    <section className="ai-main">
      <div className="ai-head">
        <button className="icon-btn m-back" onClick={onClose} aria-label={t('ai.back')}>←</button>
        <button className="icon-btn m-back" onClick={() => setSide(true)} aria-label={t('ai.history')}>☰</button>
        <h3>{t('ai')}</h3>
        <div className="ai-modes"><button className={mode === 'chat' ? 'active' : ''} onClick={() => setMode('chat')}>{t('ai.chat')}</button><button className={mode === 'work' ? 'active' : ''} onClick={() => setMode('work')}>{t('ai.work')}</button></div>
        <button className="icon-btn" onClick={onClose} aria-label={t('close')}>✕</button>
      </div>
      <div className="ai-body">
        {mode === 'work' ? <WorkTab /> : <div className="ai-wrap">
          {!msgs.length && <div className="hello"><div className="avatar">{BOLT(26, '#fff')}</div><h3>{t('ai.hello')}</h3><p>{t('ai.sub')}</p>
            <div className="chips">{chips.map(c => <button key={c} className="chip" onClick={() => send(t(c))}>{t(c)}</button>)}</div></div>}
          {msgs.map((m, i) => <div key={i} className={'msg ' + m.r}><div className="bubble" style={m.err ? { borderColor: 'var(--bad)', color: 'var(--bad)' } : null}>{m.t}{m.meta && prefs.meta && <small>{m.meta}</small>}{m.imp && canEdit && <button className="g" style={{ marginTop: 10 }} onClick={() => importFile(m.imp)}>{t('ai.importBtn')}</button>}</div></div>)}
          {busy && <div className="msg a"><div className="bubble muted">…</div></div>}
          <div ref={end} /></div>}
      </div>
      {mode === 'chat' && <div className="composer">
        {files.length > 0 && <div className="attach-row">{files.map((f, i) => <span key={i} className="attach-chip">📎 {f.name}<button aria-label={t('ai.remove')} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button></span>)}</div>}
        <div className="cbox">
          <div className="plus-wrap">
            <button className="round plus" onClick={() => { setPlus(!plus); setVpick(false); }} title={t('ai.add')} aria-label={t('ai.add')} aria-expanded={plus}>＋</button>
            {plus && <div className="plus-menu" role="menu">
              <button role="menuitem" onClick={() => fileRef.current?.click()}>📄 {t('ai.upload')}<small>CSV · Excel · PDF · TXT · JSON</small></button>
              <button role="menuitem" disabled={!villages.length} onClick={() => setVpick(!vpick)}>🏘 {t('ai.attachVillage')}</button>
              {vpick && <div className="vpick">{villages.slice(0, 80).map(v => <button key={v.id} onClick={() => attachVillage(v)}>{v.name}<small>{v.state}</small></button>)}</div>}
            </div>}
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>
          <textarea ref={taRef} rows={1} value={q} placeholder={files.length ? t('ai.phFile') : t('ai.ph')} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className={'round' + (listening ? ' listening' : '')} onClick={mic} title={t('ai.mic')} aria-label={t('ai.mic')}>🎤</button>
          <button className="round send" onClick={() => send()} disabled={busy || (!q.trim() && !files.length)} aria-label={t('ai.send')}>↑</button></div>
        <div className="hint">{t('ai.hint')}</div></div>}
    </section></div>);
}
