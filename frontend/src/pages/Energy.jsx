import { useEffect, useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useCtx } from '../ctx.js';
import { downloadBlob, esc } from '../lib.js';
import { ConfBar, COLOR, Field, Kpi, LevelTag, Panel, Sev, StatusTag, Table, num } from '../components/ui.jsx';
import { BriefModal, Exp, HistoryModal } from './Intel.jsx';

const DIMS = [['A', 'Access', '🔌'], ['R', 'Reliability', '🕒'], ['F', 'Affordability', '💸'], ['H', 'Human Impact', '🍳'], ['E', 'Equity', '⚖️']];
const avgDim = (rows, k) => { const x = rows.map(r => r.dims[k]).filter(v => v != null); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
const wEdi = rows => {   // population-weighted EDI over rated rows only
  const r = rows.filter(x => x.edi != null), tot = r.reduce((s, x) => s + x.population, 0);
  return !r.length ? null : tot ? r.reduce((s, x) => s + x.edi * x.population, 0) / tot : r.reduce((s, x) => s + x.edi, 0) / r.length;
};

export function EnergyDash() {
  const { api, villages: rows, t } = useCtx();
  const [al, setAl] = useState(null), [dq, setDq] = useState(null);
  useEffect(() => { api.get('/alerts?kind=energy').then(setAl).catch(() => {}); api.get('/data-quality').then(setDq).catch(() => {}); }, []);
  const data = DIMS.map(([k, l]) => ({ k: l, v: +(avgDim(rows, k) ?? 0).toFixed(1) }));
  const edi = wEdi(rows), crit = rows.filter(r => r.level === 'critical').length;
  const lowA = rows.filter(r => r.dims.A != null && r.dims.A < 70).length, lowR = rows.filter(r => r.supply_hours != null && r.supply_hours < 8).length;
  const burden = rows.filter(r => r.cost_pct_income != null && r.cost_pct_income > 10).length, solar = rows.filter(r => r.solar_kw > 0).length;
  const { api: a2, canEdit, reloadVillages, toast } = useCtx();
  const demo = () => a2.post('/demo').then(() => { reloadVillages(); window.location.reload(); }).catch(x => toast(x.message));
  return (<><Exp />{!rows.length && <Panel title="No village data yet">
      <p className="muted">{canEdit ? 'Add villages (Data → Villages) or load fictional demo data to try every feature.' : 'Your account is read-only (viewer). Ask the admin to give your account the admin or data_manager role.'}</p>
      {canEdit && <button className="b" onClick={demo}>Load demo data</button>}</Panel>}<div className="grid">
    <Kpi icon="⚡" label="Energy Dignity Index (population-weighted)" value={edi == null ? '–' : edi.toFixed(1)} />
    {DIMS.map(([k, l, ic]) => <Kpi key={k} icon={ic} label={l} value={num(avgDim(rows, k))} />)}</div>
    <div className="grid">
      <Kpi icon="📍" label="Areas monitored" value={rows.length} />
      <Kpi icon="🔦" label="Limited electricity access" value={lowA} tone={lowA ? COLOR.moderate : null} />
      <Kpi icon="⏱️" label="Poor reliability (<8h/day)" value={lowR} tone={lowR ? COLOR.moderate : null} />
      <Kpi icon="💰" label="High energy burden (>10% income)" value={burden} tone={burden ? COLOR.moderate : null} />
      <Kpi icon="☀️" label="Renewable (solar) opportunities recorded" value={solar} />
      <Kpi icon="🚨" label="Critical villages (EDI<50)" value={crit} tone={crit ? COLOR.critical : null} />
      <Kpi icon="🔔" label="Critical energy alerts" value={al ? al.summary.critical : '…'} tone={al && al.summary.critical ? COLOR.critical : null} />
      <Kpi icon="📊" label="Data coverage (records with an EDI)" value={dq ? dq.coverage_pct + '%' : '…'} />
      <Kpi icon="🛡️" label="Average data confidence (0-100)" value={dq ? dq.avg_confidence ?? '–' : '…'} />
      <Kpi icon="📅" label="Latest data update" value={dq ? dq.latest_data_date : '…'} /></div>
    <div className="card" style={{ height: 280 }}><ResponsiveContainer><BarChart data={data}>
      <XAxis dataKey="k" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="v" name="Average (0-100)" fill="#FF7A1A" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
    <Panel title="Most serious energy alerts">
      <Table rows={(al?.alerts || []).slice(0, 6).map((a, i) => ({ ...a, id: i }))} cols={[['Severity', a => <Sev s={a.severity} />], ['Village', a => `${a.village} (${a.state})`], ['Problem', 'title'], ['Evidence', 'evidence']]} empty="No energy alerts." />
      <small className="muted">Full list with actions: Energy Analysis → Problem Detection.</small></Panel></>);
}

export { default as MapPage } from '../solar/SolarMap.js';

export function Planning() {
  const { api, villages: rows, showModal, closeModal } = useCtx();
  const [budget, setBudget] = useState(50), [state, setState] = useState(''), [res, setRes] = useState(null), [err, setErr] = useState('');
  const states = [...new Set(rows.map(r => r.state))];
  const sorted = [...rows].sort((a, b) => (b.invest_score ?? -1) - (a.invest_score ?? -1) || (b.priority ?? -1) - (a.priority ?? -1));
  const run = async () => { try { setErr(''); setRes(await api.post('/planning/allocate', { budget_lakh: +budget, state })); } catch (e) { setErr(e.message); } };
  const brief = v => showModal(<BriefModal v={v} onClose={closeModal} />);
  return (<><Exp />
    <Panel title="Budget allocator (best priority per ₹ lakh first)">
      <div className="form">
        <Field label="Budget (₹ lakh)"><input type="number" min="1" value={budget} onChange={e => setBudget(e.target.value)} /></Field>
        <Field label="State"><select value={state} onChange={e => setState(e.target.value)}><option value="">All states</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
        <button className="b" onClick={run}>Rank &amp; allocate</button></div>
      {err && <p className="err">{err}</p>}
      {res && <><p><b>Spent ₹{res.spent_lakh} lakh</b> · left ₹{res.left_lakh} lakh · population covered {res.population_covered.toLocaleString()} <span className="tag">{res.label}</span></p>
        <Table rows={res.selected} cols={[['Village', 'name'], ['State', 'state'], ['EDI', 'edi'], ['Pop.', 'population'], ['Solar kW', 'solar_kw'], ['Cost ₹L', 'cost_lakh'], ['Score', 'score'], ['Conf.', 'confidence']]} empty="No village fits this budget." />
        {res.skipped_no_cost.length > 0 && <small className="muted">Not ranked (project cost or EDI data missing): {res.skipped_no_cost.slice(0, 20).join(', ')}{res.skipped_no_cost.length > 20 && ` … (+${res.skipped_no_cost.length - 20})`}</small>}
        <small className="muted"><br />{res.assumptions}</small></>}
    </Panel>
    <Panel title="Solar & Grid Planning – priority list">
      <small className="muted">Score = ((100 − EDI) × population/1000 × expected impact) ÷ cost in lakh. Rule-based focus, not engineering advice. A solar lead is not a confirmed project: check land, grid, legal and cost feasibility separately.</small>
      <Table rows={sorted} cols={[['Village', 'name'], ['State', 'state'], ['EDI', r => <>{num(r.edi)} <LevelTag v={r} /></>],
        ['Outage h', r => r.supply_hours == null ? '–' : +(24 - r.supply_hours).toFixed(1)], ['Solar kW', 'solar_kw'], ['Cost ₹L', 'project_cost_lakh'],
        ['Score', r => r.invest_score ?? '–'], ['Confidence', r => <ConfBar v={r.confidence_score} />],
        ['Focus (rule-based)', r => <>{r.flags.map(f => <span className="tag" key={f}>{f}</span>)}{r.access_pct != null && r.access_pct < 70 && ' → grid/solar mini-grid study'}</>],
        ['', r => <button className="g" onClick={() => brief(r)}>AI Brief</button>]]} /></Panel></>);
}

export function Simulator() {
  const { api, villages: rows } = useCtx();
  const states = [...new Set(rows.map(r => r.state))];
  const [f, setF] = useState({ state: '', access_boost: 10, hours_boost: 4, cost_reduction: 2, cost_per_household: 50000 });
  const [out, setOut] = useState(null), [err, setErr] = useState('');
  const run = async () => { try { setErr(''); setOut(await api.post('/simulate', f)); } catch (e) { setErr(e.message); } };
  const set = (k, v) => setF({ ...f, [k]: k === 'state' ? v : +v });
  return (<><Exp /><Panel title="What-If Simulator"><div className="form">
    <Field label="State"><select value={f.state} onChange={e => set('state', e.target.value)}><option value="">All states</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
    {[['access_boost', 'Access +%'], ['hours_boost', 'Supply hours +'], ['cost_reduction', 'Cost % income −'], ['cost_per_household', 'Cost/household (₹)']]
      .map(([k, l]) => <Field key={k} label={l}><input type="number" value={f[k]} onChange={e => set(k, e.target.value)} /></Field>)}
    <button className="b" onClick={run}>Run</button></div>{err && <p className="err">{err}</p>}
    {out && <p><b>EDI {num(out.before_edi)} → {num(out.after_edi)}</b> across {out.records} records.<br />
      New households connected: {out.new_households_connected} · Estimated cost: ₹{out.estimated_cost.toLocaleString()} ({out.label})<br />
      <small className="muted">{out.assumptions}</small></p>}</Panel></>);
}

const EMPTY = { name: '', state: '', district: '', lat: '', lon: '', population: 0, access_pct: '', supply_hours: '', cost_pct_income: '', clean_cooking_pct: '', equity_pct: '',
  solar_kw: 0, project_cost_lakh: 0, expected_impact: 1, source: 'unknown', data_date: '', verified: false };
const NUM = ['lat', 'lon', 'population', 'access_pct', 'supply_hours', 'cost_pct_income', 'clean_cooking_pct', 'equity_pct', 'solar_kw', 'project_cost_lakh', 'expected_impact'];
const LABEL = { name: 'Name', state: 'State', district: 'District', lat: 'Latitude', lon: 'Longitude', population: 'Population', access_pct: 'Access % (blank = unknown)',
  supply_hours: 'Supply hours/day (blank = unknown)', cost_pct_income: 'Electricity cost % of income (blank = unknown)', clean_cooking_pct: 'Clean cooking % (blank = unknown)',
  equity_pct: 'Equity 0-100 (blank = unknown)', solar_kw: 'Solar potential kW', project_cost_lakh: 'Project cost ₹ lakh', expected_impact: 'Expected impact (0-10)',
  source: 'Source (match the registry)', data_date: 'Data date (YYYY-MM-DD)' };

export function Villages() {
  const { api, villages: rows, reloadVillages, canEdit, toast, showModal, closeModal } = useCtx();
  const [f, setF] = useState(EMPTY), [msg, setMsg] = useState(''), [editId, setEditId] = useState(null), [q, setQ] = useState('');
  const save = async () => {
    const b = { ...f }; NUM.forEach(k => { b[k] = b[k] === '' || b[k] == null ? null : +b[k]; });
    ['population', 'solar_kw', 'project_cost_lakh'].forEach(k => { if (b[k] == null) b[k] = 0; }); if (b.expected_impact == null) b.expected_impact = 1;
    try { setMsg(''); editId ? await api.put('/villages/' + editId, b) : await api.post('/villages', b); setF(EMPTY); setEditId(null); toast('Saved'); reloadVillages(); } catch (e) { setMsg(e.message); }
  };
  const edit = r => { const o = {}; Object.keys(EMPTY).forEach(k => { o[k] = r[k] ?? ''; }); o.verified = !!r.verified; setF(o); setEditId(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const del = async id => { if (confirm('Delete record?')) { await api.del('/villages/' + id); reloadVillages(); } };
  const imp = async e => {
    const fd = new FormData(); fd.append('file', e.target.files[0]);
    try { const j = await (await api('/villages/import', { method: 'POST', body: fd })).json(); setMsg(`Imported ${j.imported}. ${j.errors.join(' | ')}`); reloadVillages(); } catch (x) { setMsg(x.message); }
    e.target.value = '';
  };
  const exp = async () => downloadBlob(await (await api('/villages/export')).blob(), 'edi_villages.csv');
  const bak = async () => setMsg('Backup: ' + (await api.post('/backup')).file);
  const brief = v => showModal(<BriefModal v={v} onClose={closeModal} />);
  const hist = v => showModal(<HistoryModal v={v} onClose={closeModal} />);
  const shown = rows.filter(r => !q || (r.name + ' ' + r.state + ' ' + r.district).toLowerCase().includes(q.toLowerCase()));
  return (<>
    {canEdit ? <Panel title={editId ? `Edit village #${editId}` : 'Add village'}>
      <div className="form">{Object.keys(EMPTY).filter(k => k !== 'verified').map(k => <Field key={k} label={LABEL[k] || k}>
        <input value={f[k] ?? ''} type={NUM.includes(k) ? 'number' : 'text'} step="any" onChange={e => setF({ ...f, [k]: e.target.value })} /></Field>)}
        <Field label="Verified against the original source"><input type="checkbox" checked={f.verified} onChange={e => setF({ ...f, verified: e.target.checked })} /></Field>
        <button className="b" onClick={save}>{editId ? 'Update' : 'Save'}</button>{editId && <button className="g" onClick={() => { setF(EMPTY); setEditId(null); }}>Cancel</button>}</div>
      <small className="muted">Leave an indicator blank when it is unknown: it is stored as "not available" and is never counted as zero. EDI needs at least 3 of the 5 indicators.</small>
      <p className="row"><label className="g btnlike">Import CSV<input type="file" accept=".csv" hidden onChange={imp} /></label>
        <button className="g" onClick={exp}>Export CSV</button><BackupBtn onClick={bak} /> <span>{msg}</span></p>
    </Panel> : <p className="muted">Only an admin or data manager can add or edit village data.</p>}
    <Panel title={`Villages (${shown.length}/${rows.length})`}>
      <input type="search" placeholder="Search name, district or state…" value={q} onChange={e => setQ(e.target.value)} />
      <Table rows={shown} cols={[['Name', r => <>{r.name}<br /><small className="muted">{r.district ? r.district + ', ' : ''}{r.state}</small></>], ['Pop.', 'population'],
        ['EDI', r => <>{num(r.edi)} <LevelTag v={r} /></>], ['Status', r => <StatusTag v={r} />], ['Confidence', r => <ConfBar v={r.confidence_score} />],
        ['Source', 'source'], ['Data date', r => r.data_date || '–'],
        ['', r => <span className="row"><button className="g" onClick={() => brief(r)}>AI Brief</button><button className="g" onClick={() => hist(r)}>History</button>
          {canEdit && <><button className="g" onClick={() => edit(r)}>Edit</button><button className="g" onClick={() => del(r.id)}>✕</button></>}</span>]]} /></Panel></>);
}

function BackupBtn({ onClick }) { const { isAdmin } = useCtx(); return isAdmin ? <button className="g" onClick={onClick}>Backup DB</button> : null; }
