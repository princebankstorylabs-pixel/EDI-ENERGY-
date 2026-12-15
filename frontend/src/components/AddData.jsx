import { useState } from 'react';
import { useCtx } from '../ctx.js';
import { downloadBlob } from '../lib.js';

// Add data from the Work tab: one village, a CSV file, a data source, or save today's scores.
const VF = [['name', 'Village name *'], ['state', 'State *'], ['district', 'District'], ['lat', 'Latitude'], ['lon', 'Longitude'], ['population', 'Population'],
  ['access_pct', 'Electricity access % (blank = unknown)'], ['supply_hours', 'Supply hours per day (blank = unknown)'], ['cost_pct_income', 'Electricity cost % of income'],
  ['clean_cooking_pct', 'Clean cooking % (blank = unknown)'], ['equity_pct', 'Equity % (blank = unknown)'], ['solar_kw', 'Solar kW installed / planned'],
  ['project_cost_lakh', 'Project cost (₹ lakh)'], ['expected_impact', 'Expected impact (0–10)'], ['source', 'Source'], ['data_date', 'Data date (YYYY-MM-DD)']];
const NUM = ['lat', 'lon', 'population', 'access_pct', 'supply_hours', 'cost_pct_income', 'clean_cooking_pct', 'equity_pct', 'solar_kw', 'project_cost_lakh', 'expected_impact'];
const V0 = { name: '', state: '', district: '', lat: '', lon: '', population: '', access_pct: '', supply_hours: '', cost_pct_income: '', clean_cooking_pct: '', equity_pct: '', solar_kw: '', project_cost_lakh: '', expected_impact: '', source: 'unknown', data_date: '', verified: false };
const S0 = { name: '', organization: '', url: '', geo_level: 'village', update_frequency: '', permission: '', verification: 'unverified', notes: '' };
const TEMPLATE = 'name,state,district,lat,lon,population,access_pct,supply_hours,cost_pct_income,clean_cooking_pct,equity_pct,solar_kw,project_cost_lakh,expected_impact,source,data_date,verified\n'
  + 'Example Village,Uttar Pradesh,Prayagraj,25.43,81.84,1200,85,14,6,40,60,0,0,1,Census/Survey name,2026-01-15,0\n';

export default function AddData() {
  const { api, t, canEdit, reloadVillages, toast, user } = useCtx();
  const [tab, setTab] = useState('village'), [v, setV] = useState(V0), [s, setS] = useState(S0), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  if (!canEdit) return <p className="muted">{t('w.viewerNote').replace('{role}', user.role || 'viewer')}</p>;
  const run = async fn => { setBusy(true); setMsg(''); try { await fn(); } catch (e) { setMsg(e.message); } setBusy(false); };
  const saveVillage = () => run(async () => {
    const b = { ...v }; NUM.forEach(k => { b[k] = b[k] === '' || b[k] == null ? null : +b[k]; });
    ['population', 'solar_kw', 'project_cost_lakh'].forEach(k => { if (b[k] == null) b[k] = 0; }); if (b.expected_impact == null) b.expected_impact = 1;
    await api.post('/villages', b); setV(V0); toast(t('saved')); setMsg('✓ ' + b.name); reloadVillages();
  });
  const saveSource = () => run(async () => { await api.post('/sources', s); setS(S0); toast(t('saved')); setMsg('✓ ' + s.name); });
  const imp = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; run(async () => {
    const fd = new FormData(); fd.append('file', f); const j = await (await api('/villages/import', { method: 'POST', body: fd })).json();
    setMsg(`${t('ai.imported')}: ${j.imported}${j.errors?.length ? ' · ' + j.errors.join(' | ') : ''}`); reloadVillages(); }); };
  const snap = () => run(async () => { const j = await api.post('/snapshots'); setMsg(`${t('w.snapDone')}: ${j.saved}`); });
  const tabs = [['village', 'w.addVillage'], ['import', 'w.import'], ['source', 'w.source'], ['snap', 'w.snap']];
  return (<div className="adddata">
    <div className="ad-tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => { setTab(k); setMsg(''); }}>{t(l)}</button>)}</div>
    {tab === 'village' && <><div className="form">{VF.map(([k, l]) => <label key={k} className="fld"><span>{l}</span>
      <input value={v[k]} type={NUM.includes(k) ? 'number' : 'text'} step="any" onChange={e => setV({ ...v, [k]: e.target.value })} /></label>)}
      <label className="fld"><span>{t('w.verified')}</span><input type="checkbox" checked={v.verified} onChange={e => setV({ ...v, verified: e.target.checked })} /></label></div>
      <small className="muted">{t('w.blankNote')}</small>
      <div className="row" style={{ marginTop: 10 }}><button className="b" disabled={busy || !v.name.trim() || !v.state.trim()} onClick={saveVillage}>{t('save')}</button></div></>}
    {tab === 'import' && <><p className="muted">{t('w.importNote')}</p>
      <div className="row"><label className="b btnlike">{t('w.import')}<input type="file" accept=".csv" hidden onChange={imp} /></label>
        <button className="g" onClick={() => downloadBlob(new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' }), 'edi_villages_template.csv')}>{t('w.template')}</button></div></>}
    {tab === 'source' && <><div className="form">{[['name', 'Source name *'], ['organization', 'Organization'], ['url', 'Link (URL)'], ['update_frequency', 'Update frequency (e.g. yearly)'], ['permission', 'Licence / permission'], ['notes', 'Notes']].map(([k, l]) =>
      <label key={k} className="fld"><span>{l}</span><input value={s[k]} onChange={e => setS({ ...s, [k]: e.target.value })} /></label>)}
      <label className="fld"><span>Level</span><select value={s.geo_level} onChange={e => setS({ ...s, geo_level: e.target.value })}>{['village', 'block', 'district', 'state', 'national'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label className="fld"><span>Verification</span><select value={s.verification} onChange={e => setS({ ...s, verification: e.target.value })}>{['unverified', 'verified'].map(x => <option key={x}>{x}</option>)}</select></label></div>
      <div className="row" style={{ marginTop: 10 }}><button className="b" disabled={busy || !s.name.trim()} onClick={saveSource}>{t('save')}</button></div></>}
    {tab === 'snap' && <><p className="muted">{t('w.snapNote')}</p><button className="b" disabled={busy} onClick={snap}>{t('w.snap')}</button></>}
    {msg && <p style={{ marginTop: 10 }}>{msg}</p>}
  </div>);
}
