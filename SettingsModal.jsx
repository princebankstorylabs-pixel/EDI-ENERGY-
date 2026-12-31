import { useEffect, useState } from 'react';
import { useCtx } from '../ctx.js';
import { LANGS } from '../i18n.js';
import { downloadBlob } from '../lib.js';
import { clearThreads } from './AiPanel.jsx';

export const FONTS = {
  clean: { label: 'Clean (Inter)', g: 'Inter:wght@400;500;600;700', css: 'Inter,"Segoe UI",system-ui,sans-serif' },
  friendly: { label: 'Friendly (Nunito)', g: 'Nunito:wght@400;600;700;800', css: 'Nunito,"Segoe UI",system-ui,sans-serif' },
  modern: { label: 'Modern (Poppins)', g: 'Poppins:wght@400;500;600;700', css: 'Poppins,"Segoe UI",system-ui,sans-serif' },
  classic: { label: 'Classic serif (Lora)', g: 'Lora:wght@400;500;600;700', css: 'Lora,Georgia,serif' },
  system: { label: 'System default', g: '', css: '"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif' },
};

// small chat bot inside Settings > Help
function HelpBot() {
  const { api, prefs } = useCtx(), hi = prefs.lang === 'hi';
  const [q, setQ] = useState(''), [list, setList] = useState([]), [busy, setBusy] = useState(false);
  const send = async e => {
    e.preventDefault();
    const question = q.trim(); if (!question || busy) return;
    setQ(''); setBusy(true);
    const history = list.slice(-6);
    setList(l => [...l, { r: 'u', t: question }]);
    let t;
    try { t = (await api.post('/ai', { question, history })).answer; } catch (x) { t = x.message; }
    setList(l => [...l, { r: 'a', t }]); setBusy(false);
  };
  return (<div style={{ marginTop: 16 }}>
    <h4>💬 {hi ? 'मदद के लिए पूछें' : 'Ask for help'}</h4>
    <div style={{ maxHeight: 220, overflow: 'auto' }} aria-live="polite">
      {list.map((m, i) => <p key={i} className="stext" style={{ whiteSpace: 'pre-wrap', textAlign: m.r === 'u' ? 'right' : 'left' }}><b>{m.r === 'u' ? (hi ? 'आप' : 'You') : 'AI'}:</b> {m.t}</p>)}
      {busy && <p className="stext">…</p>}
    </div>
    <form className="row" onSubmit={send}>
      <input style={{ flex: 1, minWidth: 0 }} value={q} onChange={e => setQ(e.target.value)} placeholder={hi ? 'अपना सवाल लिखें…' : 'Type your question…'} aria-label="Ask for help" />
      <button className="b" type="submit" disabled={busy}>➤</button>
    </form>
  </div>);
}

export default function SettingsModal({ onClose, onHome }) {
  const { api, t, toast, user, isAdmin, canEdit, reloadVillages, prefs, setPrefs, logout } = useCtx();
  const TABS = [['general', 'st.general'], ['account', 'st.account'], ['data', 'st.data'], ['backup', 'st.backup'], ['ai', 'st.ai'], ['help', 'st.help'], ['about', 'st.about']];
  const [tab, setTab] = useState('general'), [filter, setFilter] = useState(''), [apiSt, setApiSt] = useState(null);
  const [d, setD] = useState({ theme: prefs.theme, lang: prefs.lang, font: prefs.font, size: prefs.size });
  const [o, setO] = useState(''), [n, setN] = useState(''), [err, setErr] = useState(''), [msg, setMsg] = useState(''), [backups, setBackups] = useState([]);
  useEffect(() => { const f = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  const loadBackups = () => isAdmin && api.get('/backups').then(setBackups).catch(() => {});
  useEffect(() => { if (tab === 'backup') loadBackups(); if (tab === 'ai') api.get('/ai/status').then(setApiSt).catch(() => setApiSt({ enabled: false })); }, [tab]);
  const tabs = TABS.filter(([, k]) => !filter || t(k).toLowerCase().includes(filter.toLowerCase()));

  const saveGeneral = () => { setPrefs(d); toast(t('saved')); };
  const changePw = async () => { try { await api.post('/auth/change-password', { old_password: o, new_password: n }); toast(t('pwChanged')); setO(''); setN(''); setErr(''); } catch (e) { setErr(e.message); } };
  const imp = async e => {
    const f = e.target.files[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    try { const j = await (await api('/villages/import', { method: 'POST', body: fd })).json(); setMsg(`Imported ${j.imported}. ${j.errors.join(' | ')}`); reloadVillages(); } catch (x) { setMsg(x.message); }
    e.target.value = '';
  };
  const exp = async () => { try { downloadBlob(await (await api('/villages/export')).blob(), 'edi_villages.csv'); } catch (e) { setMsg(e.message); } };
  const mk = async () => { try { await api.post('/backup'); toast(t('backupDone')); loadBackups(); } catch (e) { setMsg(e.message); } };
  const rest = async name => { if (!confirm(t('restoreAsk'))) return; try { await api.post('/restore/' + name); toast(t('restored')); setTimeout(() => location.reload(), 900); } catch (e) { setMsg(e.message); } };
  const clr = () => { clearThreads(); window.dispatchEvent(new Event('edi-threads')); toast(t('cleared')); };

  const sel = (v, set, opts) => <select value={v} onChange={e => set(e.target.value)}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
  const panels = {
    general: () => <>
      <div className="srow"><span>{t('theme')}</span>{sel(d.theme, v => { setD({ ...d, theme: v }); setPrefs({ theme: v }); }, [['dark', t('dark')], ['light', t('light')], ['system', t('themeSystem')]])}</div>
      <div className="srow"><span>{t('language')}</span>{sel(d.lang, v => setD({ ...d, lang: v }), LANGS)}</div>
      <div className="srow"><span>{t('font')}</span>{sel(d.font, v => setD({ ...d, font: v }), Object.entries(FONTS).map(([k, f]) => [k, f.label]))}</div>
      <div className="srow"><span>{t('fontSize')}</span>{sel(d.size, v => setD({ ...d, size: v }), [['14', t('small')], ['15', t('medium')], ['17', t('large')]])}</div>
      <p className="stext" style={{ marginTop: 12 }}>Aa Bb Cc – EDI 62.4 · 1,25,000</p>
      <button className="b" onClick={saveGeneral}>{t('saveSettings')}</button></>,
    account: () => <>
      <div className="srow"><span>{t('user')}</span><b>{user.username}</b></div>
      <div className="srow"><span>{t('role')}</span><b>{user.role ? t('r.' + user.role) : ''}</b></div>
      <h4 style={{ marginTop: 18 }}>{t('changePw')}</h4>
      <div className="form" style={{ maxWidth: 420 }}>
        <label className="fld"><span>{t('oldPw')}</span><input type="password" autoComplete="current-password" value={o} onChange={e => setO(e.target.value)} /></label>
        <label className="fld"><span>{t('newPw')}</span><input type="password" autoComplete="new-password" value={n} onChange={e => setN(e.target.value)} /></label></div>
      {err && <p className="err">{err}</p>}
      <div className="row"><button className="b" onClick={changePw}>{t('save')}</button><button className="g" onClick={logout}>{t('logout')}</button></div></>,
    data: () => canEdit ? <>
      <div className="row" style={{ marginBottom: 12 }}><label className="g btnlike">{t('importCsv')}<input type="file" accept=".csv" hidden onChange={imp} /></label>
        <button className="g" onClick={exp}>{t('exportCsv')}</button></div>
      <p className="stext">CSV columns: name, state, district, lat, lon, population, access_pct, supply_hours, cost_pct_income, clean_cooking_pct, equity_pct, solar_kw, project_cost_lakh, expected_impact, source, data_date, verified. Leave a cell empty if the value is unknown: it is stored as "not available", not as zero.</p>
      {msg && <p>{msg}</p>}</> : <><button className="g" onClick={exp}>{t('exportCsv')}</button><p className="stext" style={{ marginTop: 10 }}>{t('adminOnly')}</p>{msg && <p>{msg}</p>}</>,
    backup: () => isAdmin ? <>
      <button className="b" onClick={mk}>{t('makeBackup')}</button>
      <div style={{ marginTop: 14 }}>{backups.length ? [...backups].reverse().map(b => <div key={b} className="srow"><span>{b}</span><button className="g" onClick={() => rest(b)}>{t('restore')}</button></div>) : <p className="stext">{t('noBackups')}</p>}</div>
      {msg && <p className="err">{msg}</p>}</> : <p className="stext">{t('adminOnly')}</p>,
    ai: () => <>
      <div className="srow"><span>{t('ai.api')}</span><b>{apiSt ? (apiSt.enabled ? `${t('ai.apiOn')} (${apiSt.provider})` : t('ai.apiOff')) : '…'}</b></div>
      <div className="srow"><span>{t('showMeta')}</span><input type="checkbox" checked={prefs.meta} onChange={e => setPrefs({ meta: e.target.checked })} /></div>
      <div className="srow"><span>{t('clearChats')}</span><button className="g" onClick={clr}>{t('clearBtn')}</button></div>
      <p className="stext" style={{ marginTop: 12 }}>{t('aiNote')}</p></>,
    help: () => <>
      <p>1. <b>{t('n.villages')}</b> – add or import village records (admin).</p>
      <p>2. <b>{t('n.energyDash')}</b> / <b>{t('n.map')}</b> – see EDI scores and critical villages.</p>
      <p>3. <b>{t('n.planning')}</b> – allocate a budget (₹ lakh) to the best-value villages.</p>
      <p>4. <b>{t('n.simulator')}</b> – test "what if access / supply hours improve".</p>
      <p>5. <b>{t('n.formulas')}</b> – {t('f.help')}</p>
      <p>6. <b>{t('ai')}</b> – ask in plain words; use the Work tab for ready-made actions, and the ＋ button to attach a file.</p>
      <HelpBot /></>,
    about: () => <>
      <p><b>EDI ENERGY</b> – Energy Dignity Intelligence</p>
      <p className="stext">Energy Dignity Index = 0.20·Access + 0.25·Reliability + 0.20·Affordability + 0.25·Human impact (clean cooking) + 0.10·Equity (0–100). The score is experimental and not validated. Records marked low confidence are unverified or demo data.</p></>,
  };
  return (<div className="set-wrap" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <section className="settings-big" role="dialog" aria-modal="true" aria-label={t('st.title')}>
      <div className="st-head"><span>{t('st.title')}</span><button className="st-close" onClick={onClose} aria-label={t('close')}>✕</button></div>
      <div className="st-bodywrap">
        <aside className="st-side">
          <button className="st-home" onClick={() => { onClose(); onHome(); }}>{t('st.home')}</button>
          <input type="search" placeholder={t('st.search')} value={filter} onChange={e => setFilter(e.target.value)} />
          <div className="st-tabs">{tabs.map(([k, l]) => <button key={k} className={'st-tab' + (tab === k ? ' active' : '')} onClick={() => { setTab(k); setMsg(''); setErr(''); }}>{t(l)}</button>)}</div>
        </aside>
        <div className="st-main"><h3>{t(TABS.find(x => x[0] === tab)[1])}</h3>{panels[tab]()}</div>
      </div></section></div>);
}
