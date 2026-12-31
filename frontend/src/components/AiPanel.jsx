import { useEffect, useMemo, useRef, useState } from 'react';
import { useCtx } from '../ctx.js';
import { downloadBlob } from '../lib.js';
import { BOLT } from './Logo.jsx';
import AddData from './AddData.jsx';

const KEY = 'edi_threads';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const store = v => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 60))); } catch { /* storage full or blocked */ } };
export const clearThreads = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
const FILES = new Map();   // message key -> File kept in memory only (for the optional import button)
const ACCEPT = '.csv,.tsv,.xlsx,.xlsm,.txt,.md,.json,.pdf';
const PKEY = 'edi_projects', CKEY = 'edi_ai_custom';
const loadP = () => { try { return JSON.parse(localStorage.getItem(PKEY) || '[]'); } catch { return []; } };
const loadC = () => { try { return { instr: '', style: 'default', ...JSON.parse(localStorage.getItem(CKEY) || '{}') }; } catch { return { instr: '', style: 'default' }; } };
const svg = (kids, w = 20) => <svg viewBox="0 0 24 24" width={w} height={w} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kids}</svg>;
const IC = {
  mic: svg(<><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" /></>),
  send: svg(<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />),
  side: svg(<><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></>),
  share: svg(<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />, 18),
  plus: svg(<path d="M12 5v14M5 12h14" />),
};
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
  const alerts = () => run(async () => { const r = await api.get('/alerts');
    return { title: t('w.alerts'), cols: ['Village', 'State', 'Severity', 'Problem'], rows: r.alerts.slice(0, 10).map(a => [a.village, a.state, a.severity, a.title]), note: r.note }; });
  const quality = () => run(async () => { const r = await api.get('/data-quality');
    return { title: t('w.quality'), cols: ['Records', 'Rated', 'Coverage %', 'Verified', 'With source'], rows: [[r.records, r.rated, r.coverage_pct, r.verified, r.with_source]], note: `Latest data: ${r.latest_data_date}` }; });
  const exp = async () => { try { downloadBlob(await (await api('/villages/export')).blob(), 'edi_villages.csv'); } catch (e) { toast(e.message); } };
  return (<div className="ai-wrap"><div className="workgrid">
    <div className="work"><h4>{t('w.rank')}</h4><p>{t('w.rankd')}</p><button className="b" disabled={busy} onClick={rank}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.budget')}</h4><p>{t('w.budgetd')}</p><input type="number" min="1" value={budget} onChange={e => setBudget(e.target.value)} aria-label={t('w.budgetIn')} /><button className="b" disabled={busy} onClick={plan}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.state')}</h4><p>{t('w.stated')}</p><button className="b" disabled={busy} onClick={states}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.brief')}</h4><p>{t('w.briefd')}</p><select value={vid} onChange={e => setVid(e.target.value)}><option value="">{t('w.pick')}</option>{villages.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select><button className="b" disabled={busy} onClick={brief}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.alerts')}</h4><p>{t('w.alertsd')}</p><button className="b" disabled={busy} onClick={alerts}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.quality')}</h4><p>{t('w.qualityd')}</p><button className="b" disabled={busy} onClick={quality}>{t('w.run')}</button></div>
    <div className="work"><h4>{t('w.export')}</h4><p>{t('w.exportd')}</p><button className="g" onClick={exp}>CSV</button></div>
    <div className="work wide"><h4>➕ {t('w.add')}</h4><AddData /></div></div>
    {out && <div className="card">{out.error ? <p className="err">{out.error}</p> : <>
      <h3>{out.title}</h3>{out.text && <p>{out.text}</p>}
      {out.cols && (out.rows.length ? <div className="twrap"><table><thead><tr>{out.cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{out.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : <div className="empty">{t('noRecords')}</div>)}
      {out.note && <small className="muted">{out.note}</small>}</>}</div>}</div>);
}

export default function AiPanel({ open, onClose }) {
  const { api, t, lang, prefs, toast, villages, canEdit, reloadVillages, toggleNav } = useCtx();
  const fileRef = useRef();
  const [mode, setMode] = useState('chat'), [threads, setThreads] = useState(load), [tid, setTid] = useState(null);
  const [files, setFiles] = useState([]), [plus, setPlus] = useState(false), [sub, setSub] = useState(''), [recent, setRecent] = useState([]);
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [listening, setListening] = useState(false), [filter, setFilter] = useState(''), [side, setSide] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [projects, setProjects] = useState(loadP), [newPid, setNewPid] = useState(''), [pname, setPname] = useState(''), [pinstr, setPinstr] = useState('');
  const [custom, setCustom] = useState(loadC), [custOpen, setCustOpen] = useState(false), [shareOpen, setShareOpen] = useState(false), [apiSt, setApiSt] = useState(null);
  const end = useRef(), taRef = useRef();
  const cur = threads.find(x => x.id === tid) || null, msgs = cur ? cur.msgs : [];
  const activePid = cur ? (cur.pid || '') : newPid, activeProj = projects.find(x => x.id === activePid) || null;
  useEffect(() => { const sync = () => setThreads(load()); window.addEventListener('edi-threads', sync); return () => window.removeEventListener('edi-threads', sync); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length, busy, mode]);
  useEffect(() => { if (open && apiSt === null) api.get('/ai/status').then(setApiSt).catch(() => setApiSt({ enabled: false })); }, [open]);
  useEffect(() => { if (open) { setCollapsed(false); setSide(false); } }, [open]);   // always opens with the chat sidebar visible
  const toggleSide = () => {
    if (window.innerWidth <= 820) { setSide(v => !v); return; }
    setCollapsed(v => !v);
  };
  useEffect(() => {
    const f = e => {
      if (!open) return;
      if (e.key === 'Escape') { if (custOpen) setCustOpen(false); else onClose(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSide(); }
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [open, onClose, custOpen]);
  useEffect(() => { if (!plus && !shareOpen) return; const f = e => { if (!e.target.closest?.('.plus-wrap')) { setPlus(false); setSub(''); } if (!e.target.closest?.('.share-wrap')) setShareOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, [plus, shareOpen]);
  const save = v => { setThreads(v); store(v); };
  const saveProjects = v => { setProjects(v); try { localStorage.setItem(PKEY, JSON.stringify(v)); } catch { /* ignore */ } };
  const shown = useMemo(() => threads.filter(x => !filter || x.title.toLowerCase().includes(filter.toLowerCase())), [threads, filter]);
  const newChat = (pid = '') => { setTid(null); setMode('chat'); setSide(false); setQ(''); setNewPid(pid); };
  const del = id => { save(threads.filter(x => x.id !== id)); if (id === tid) setTid(null); };
  const setProject = pid => { if (cur) save(threads.map(x => x.id === tid ? { ...x, pid } : x)); else setNewPid(pid); setPlus(false); setSub(''); };
  const addProject = () => {
    const name = pname.trim(); if (!name) return;
    const p = { id: uid(), name: name.slice(0, 40), instr: pinstr.slice(0, 1500) };
    saveProjects([p, ...projects]); setPname(''); setPinstr('');
  };
  const addFiles = list => {
    const ok = [];
    for (const f of Array.from(list || [])) {
      if (f.size > 5 * 1024 * 1024) { toast(`${f.name}: ${t('ai.tooBig')}`); continue; }
      ok.push(f);
    }
    setFiles(x => [...x, ...ok].slice(0, 3)); setRecent(r => [...ok, ...r.filter(o => !ok.some(n => n.name === o.name))].slice(0, 6)); setPlus(false); setSub('');
  };
  // custom instructions + project instructions are sent as the first turn of the history
  const lead = () => {
    const parts = [];
    if (custom.instr.trim()) parts.push(custom.instr.trim());
    if (custom.style === 'short') parts.push('Keep answers short and simple.'); else if (custom.style === 'detailed') parts.push('Give detailed answers with reasons.');
    if (activeProj?.instr) parts.push(`Project "${activeProj.name}": ${activeProj.instr}`);
    return parts.length ? [{ r: 'u', t: '[Standing instructions from the user. Follow them.] ' + parts.join(' ') }, { r: 'a', t: 'Understood.' }] : [];
  };
  const send = async text => {
    const question = (text ?? q).trim(), att = files;
    if ((!question && !att.length) || busy) return;
    const shownQ = (question || t('ai.analyse')) + (att.length ? '\n📎 ' + att.map(f => f.name).join(', ') : '');
    setQ(''); setFiles([]); setBusy(true); setMode('chat'); setPlus(false); setSub('');
    let id = tid, list = threads;
    if (!cur) { id = uid(); list = [{ id, pid: newPid, title: (question || att[0]?.name || t('ai.new')).slice(0, 40), msgs: [] }, ...threads]; setTid(id); }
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
      try { const hist = [...lead(), ...(cur ? cur.msgs : []).filter(m => !m.err).slice(-6).map(m => ({ r: m.r, t: String(m.t).slice(0, 800) }))];
      const j = await api.post('/ai', { question, history: hist }); reply = { r: 'a', t: j.answer, meta: meta(j) }; }
      catch (e) { reply = { r: 'a', t: 'Error: ' + e.message, err: true }; }
      list = put(list, reply); save(list);
    }
    setBusy(false);
  };
  const attachVillage = async v => {
    setSub(''); setPlus(false); setBusy(true); setMode('chat');
    let id = tid, list = threads;
    if (!cur) { id = uid(); list = [{ id, pid: newPid, title: v.name.slice(0, 40), msgs: [] }, ...threads]; setTid(id); }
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
  const chatText = () => msgs.map(m => (m.r === 'u' ? 'You: ' : 'EDI: ') + m.t).join('\n\n');
  const shareDo = async how => {
    setShareOpen(false); const text = chatText(); if (!text) return;
    try {
      if (how === 'copy') { await navigator.clipboard.writeText(text); toast(t('ai.copied')); }
      else if (how === 'file') downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), (cur?.title || 'edi-chat').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) + '.txt');
      else if (navigator.share) await navigator.share({ title: cur?.title || 'EDI chat', text });
      else { await navigator.clipboard.writeText(text); toast(t('ai.copied')); }
    } catch { /* cancelled */ }
  };
  const saveCustom = () => { try { localStorage.setItem(CKEY, JSON.stringify(custom)); } catch { /* ignore */ } setCustOpen(false); toast(t('saved')); };
  const chips = ['ai.c1', 'ai.c2', 'ai.c3', 'ai.c4'];
  const goMode = m => { setMode(m); setSide(false); };
  const soon = (k, icon) => <button role="menuitem" disabled title={t('ai.soon')}>{icon} {t(k)}<small>{t('ai.soon')}</small></button>;
  return (<div className={'ai-panel' + (open ? ' open' : '')} aria-hidden={!open} role="complementary" aria-label={t('ai')}>
    <aside className={'ai-side' + (side ? ' open' : '') + (collapsed ? ' collapsed' : '')}>
      <button className="newchat" onClick={() => newChat()}>＋ {t('ai.new')}</button>
      <button className={'side-link' + (mode === 'projects' ? ' on' : '')} onClick={() => goMode('projects')}>📁 {t('ai.projects')}</button>
      <button className={'side-link' + (mode === 'plugins' ? ' on' : '')} onClick={() => goMode('plugins')}>🔌 {t('ai.plugins')}</button>
      <button className="side-link" onClick={() => { setCustOpen(true); setSide(false); }}>🎛 {t('ai.customize')}</button>
      <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('ai.search')} />
      <h4 className="side-sub">{t('ai.chats')}</h4>
      <div className="threads">{shown.length ? shown.map(x => <div key={x.id} className={'thread' + (x.id === tid ? ' on' : '')}>
        <button className="tt" onClick={() => { setTid(x.id); setMode('chat'); setSide(false); }}>{x.pid && projects.find(p => p.id === x.pid) ? '📁 ' : ''}{x.title}</button>
        <button className="x" onClick={() => del(x.id)} aria-label="Delete chat">✕</button></div>) : <p className="muted" style={{ fontSize: 13 }}>{t('ai.empty')}</p>}</div>
    </aside>
    {side && <div className="m-backdrop" style={{ opacity: 1, pointerEvents: 'auto', zIndex: 65, display: 'block' }} onClick={() => setSide(false)} />}
    <section className="ai-main">
      <div className="ai-head">
        <div className="ai-left">
          <button className="icon-btn m-back" onClick={onClose} aria-label={t('ai.back')}>←</button>
          <button className="icon-btn" onClick={toggleSide} aria-label={t('ai.hideSide')} title={t('ai.hideSide') + ' (Ctrl+B)'}>{IC.side}</button>
          <button className="icon-btn desk-only" onClick={toggleNav} aria-label={t('nav.toggle')} title={t('nav.toggle')}>☰</button>
          <h3>{t('ai')}</h3>
        </div>
        <div className="ai-modes"><button className={mode === 'chat' ? 'active' : ''} onClick={() => setMode('chat')}>{t('ai.chat')}</button><button className={mode === 'work' ? 'active' : ''} onClick={() => setMode('work')}>{t('ai.work')}</button></div>
        <div className="ai-right">
          <div className="share-wrap">
            <button className="icon-btn" onClick={() => setShareOpen(v => !v)} disabled={!msgs.length} aria-label={t('ai.share')} title={t('ai.share')} aria-expanded={shareOpen}>{IC.share}</button>
            {shareOpen && <div className="plus-menu share-menu" role="menu">
              <button role="menuitem" onClick={() => shareDo('copy')}>📋 {t('ai.copyChat')}</button>
              <button role="menuitem" onClick={() => shareDo('file')}>⬇️ {t('ai.dlChat')}</button>
              <button role="menuitem" onClick={() => shareDo('native')}>🔗 {t('ai.shareVia')}</button></div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={t('close')}>✕</button>
        </div>
      </div>
      <div className="ai-body">
        {mode === 'work' ? <WorkTab />
        : mode === 'projects' ? <div className="ai-wrap pj">
          <h3>{t('ai.projects')}</h3>
          <div className="card"><input value={pname} onChange={e => setPname(e.target.value)} placeholder={t('ai.projName')} maxLength={40} />
            <textarea rows={3} value={pinstr} onChange={e => setPinstr(e.target.value)} placeholder={t('ai.projInstr')} style={{ marginTop: 8 }} />
            <button className="b" style={{ marginTop: 10 }} onClick={addProject} disabled={!pname.trim()}>{t('ai.create')}</button></div>
          {projects.length ? projects.map(p => <div key={p.id} className="card pj-item"><div><b>📁 {p.name}</b>{p.instr && <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{p.instr.slice(0, 140)}</p>}<small className="muted">{threads.filter(x => x.pid === p.id).length} {t('ai.chats').toLowerCase()}</small></div>
            <div className="row"><button className="b" onClick={() => newChat(p.id)}>{t('ai.useProject')}</button><button className="g" onClick={() => saveProjects(projects.filter(x => x.id !== p.id))}>{t('ai.delete')}</button></div></div>)
            : <p className="muted">{t('ai.noProjects')}</p>}
        </div>
        : mode === 'plugins' ? <div className="ai-wrap pj">
          <h3>{t('ai.plugins')}</h3><p className="muted">{t('ai.pluginsNote')}</p>
          {[['ai.pl.vill', 'ai.pl.villd', '🏘'], ['ai.pl.plan', 'ai.pl.pland', '💰'], ['ai.pl.files', 'ai.pl.filesd', '📄']].map(([a, b, ic]) => <div key={a} className="card pj-item"><div><b>{ic} {t(a)}</b><p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{t(b)}</p></div><span className="pill-on">{t('ai.on')}</span></div>)}
          {[['ai.web', '🌐'], ['ai.github', '🐙'], ['ai.design', '🎨']].map(([a, ic]) => <div key={a} className="card pj-item" style={{ opacity: .6 }}><div><b>{ic} {t(a)}</b></div><span className="pill-soon">{t('ai.soon')}</span></div>)}
        </div>
        : <div className="ai-wrap">
          {!msgs.length && <div className="hello"><div className="avatar">{BOLT(26, '#fff')}</div><h3>{t('ai.hello')}</h3><p>{t('ai.sub')}</p>
            {activeProj && <p className="muted" style={{ marginTop: 6 }}>📁 {activeProj.name}</p>}
            <div className="chips">{chips.map(c => <button key={c} className="chip" onClick={() => send(t(c))}>{t(c)}</button>)}</div></div>}
          {msgs.map((m, i) => <div key={i} className={'msg ' + m.r}><div className="bubble" style={m.err ? { borderColor: 'var(--bad)', color: 'var(--bad)' } : null}>{m.t}{m.meta && prefs.meta && <small>{m.meta}</small>}{m.imp && canEdit && <button className="g" style={{ marginTop: 10 }} onClick={() => importFile(m.imp)}>{t('ai.importBtn')}</button>}</div></div>)}
          {busy && <div className="msg a"><div className="bubble muted">…</div></div>}
          <div ref={end} /></div>}
      </div>
      {mode === 'chat' && <div className="composer">
        {files.length > 0 && <div className="attach-row">{files.map((f, i) => <span key={i} className="attach-chip">📎 {f.name}<button aria-label={t('ai.remove')} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button></span>)}</div>}
        <div className="cbox">
          <div className="plus-wrap">
            <button className="round plus" onClick={() => { setPlus(!plus); setSub(''); }} title={t('ai.add')} aria-label={t('ai.add')} aria-expanded={plus}>{IC.plus}</button>
            {plus && <div className="plus-menu" role="menu">
              <button role="menuitem" onClick={() => fileRef.current?.click()}>📄 {t('ai.uploadAdd')}<small>CSV · Excel · PDF · TXT · JSON</small></button>
              <button role="menuitem" onClick={() => setSub(sub === 'proj' ? '' : 'proj')}>📁 {t('ai.projects')}{activeProj && <small>{activeProj.name}</small>}</button>
              {sub === 'proj' && <div className="vpick">
                <button onClick={() => setProject('')}>{t('ai.noProject')}{!activePid && <small>✓</small>}</button>
                {projects.map(p => <button key={p.id} onClick={() => setProject(p.id)}>{p.name}{activePid === p.id && <small>✓</small>}</button>)}
                <button onClick={() => { setPlus(false); setSub(''); goMode('projects'); }}>＋ {t('ai.addProject')}</button></div>}
              <button role="menuitem" onClick={() => setSub(sub === 'docs' ? '' : 'docs')}>🗂 {t('ai.docs')}</button>
              {sub === 'docs' && <div className="vpick">{recent.length ? recent.map((f, i) => <button key={i} onClick={() => addFiles([f])}>{f.name}</button>) : <p className="muted" style={{ fontSize: 13, margin: 8 }}>{t('ai.noDocs')}</p>}</div>}
              <button role="menuitem" disabled={!villages.length} onClick={() => setSub(sub === 'vill' ? '' : 'vill')}>🏘 {t('ai.attachVillage')}</button>
              {sub === 'vill' && <div className="vpick">{villages.slice(0, 80).map(v => <button key={v.id} onClick={() => attachVillage(v)}>{v.name}<small>{v.state}</small></button>)}</div>}
              <div className="pm-sep" />
              {soon('ai.web', '🌐')}{soon('ai.github', '🐙')}{soon('ai.design', '🎨')}
              <button role="menuitem" onClick={() => { setPlus(false); setSub(''); goMode('plugins'); }}>🔌 {t('ai.plugins')}</button>
            </div>}
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>
          <textarea ref={taRef} rows={1} value={q} placeholder={files.length ? t('ai.phFile') : t('ai.ph')} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className={'round mic' + (listening ? ' listening' : '')} onClick={mic} title={t('ai.mic')} aria-label={t('ai.mic')}>{IC.mic}</button>
          <button className="round send" onClick={() => send()} disabled={busy || (!q.trim() && !files.length)} aria-label={t('ai.send')}>{IC.send}</button></div>
        <div className="hint">{t('ai.hint')}</div></div>}
    </section>
    {custOpen && <div className="set-wrap" onMouseDown={e => e.target === e.currentTarget && setCustOpen(false)}>
      <section className="cust card" role="dialog" aria-modal="true" aria-label={t('ai.custTitle')}>
        <div className="st-head"><span>{t('ai.custTitle')}</span><button className="st-close" onClick={() => setCustOpen(false)} aria-label={t('close')}>✕</button></div>
        <label className="fld"><span>{t('ai.custInstr')}</span><textarea rows={5} maxLength={1500} value={custom.instr} onChange={e => setCustom({ ...custom, instr: e.target.value })} placeholder={t('ai.custInstrPh')} /></label>
        <label className="fld"><span>{t('ai.custStyle')}</span><select value={custom.style} onChange={e => setCustom({ ...custom, style: e.target.value })}><option value="default">{t('ai.styleDefault')}</option><option value="short">{t('ai.styleShort')}</option><option value="detailed">{t('ai.styleDetail')}</option></select></label>
        <div className="srow"><span>{t('ai.api')}</span><b style={{ color: apiSt?.enabled ? 'var(--ok, #16a34a)' : 'var(--mut)' }}>{apiSt?.enabled ? `${t('ai.apiOn')} (${apiSt.provider})` : t('ai.apiOff')}</b></div>
        <div className="row" style={{ marginTop: 14 }}><button className="b" onClick={saveCustom}>{t('save')}</button><button className="g" onClick={() => setCustOpen(false)}>{t('close')}</button></div>
      </section></div>}
  </div>);
}
