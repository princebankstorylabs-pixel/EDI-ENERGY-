import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useCtx } from '../ctx.js';
import { downloadBlob } from '../lib.js';
import { ConfBar, Field, Kpi, LevelTag, Modal, Panel, Sev, SEVC, StatusTag, Table, Tag, num } from '../components/ui.jsx';

export const Exp = () => <div className="exp">EXPERIMENTAL: EDI score is not validated. Records with confidence "low" are unverified or demo data. Missing data is shown as "–", never as zero.</div>;
const PALETTE = ['#FF7A1A', '#22c55e', '#38bdf8', '#a78bfa', '#f43f5e', '#eab308'];
const useStates = () => { const { villages } = useCtx(); return [...new Set(villages.map(r => r.state))]; };
const StateSelect = ({ value, onChange, label = 'State' }) => { const states = useStates(); return (<Field label={label}><select value={value} onChange={e => onChange(e.target.value)}><option value="">All states</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>); };

export function BriefModal({ v, onClose }) {
  const { api } = useCtx();
  const [b, setB] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api.get(`/villages/${v.id}/brief`).then(setB).catch(e => setErr(e.message)); }, [v.id]);
  return (<Modal title={`AI Brief – ${v.name}`} onClose={onClose}>
    {err && <p className="err">{err}</p>}{!b && !err && <p>…</p>}
    {b && <><p>{b.answer}</p><small className="muted">{b.type} · source: {b.source.join(', ')} · date: {b.data_date} · confidence: {b.confidence}{b.confidence_score != null && ` (${b.confidence_score}/100)`}<br />{b.limitations}</small></>}</Modal>);
}

export function HistoryModal({ v, onClose }) {
  const { api } = useCtx();
  const [h, setH] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api.get(`/villages/${v.id}/history`).then(setH).catch(e => setErr(e.message)); }, [v.id]);
  const data = (h || []).map(x => ({ ...x, day: x.ts.slice(0, 10) }));
  return (<Modal title={`Score history – ${v.name}`} onClose={onClose}>
    {err && <p className="err">{err}</p>}{!h && !err && <p>…</p>}
    {h && !h.length && <p>No history yet. A score is saved each time a record with enough data is added or edited, and when an admin / data manager presses "Save score snapshots".</p>}
    {h && h.length > 0 && <>
      <div style={{ height: 220 }}><ResponsiveContainer><LineChart data={data}><CartesianGrid strokeOpacity={0.15} /><XAxis dataKey="day" /><YAxis domain={[0, 100]} /><Tooltip /><Line dataKey="edi" name="EDI" stroke="#FF7A1A" strokeWidth={2} dot /></LineChart></ResponsiveContainer></div>
      {h.length > 1 && <p>Change since first record: <b>{num(h[h.length - 1].edi - h[0].edi)}</b> points (experimental score).</p>}
      <Table rows={[...data].reverse()} cols={[['Date', 'day'], ['EDI', 'edi'], ['Confidence', r => <ConfBar v={r.confidence_score} />], ['Status', 'status']]} /></>}</Modal>);
}

export function Alerts() {
  const { api, showModal, closeModal, villages } = useCtx();
  const [state, setState] = useState(''), [kind, setKind] = useState(''), [sev, setSev] = useState('');
  const [d, setD] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api.get(`/alerts?state=${encodeURIComponent(state)}&kind=${kind}`).then(setD).catch(e => setErr(e.message)); }, [state, kind]);
  const rows = (d?.alerts || []).filter(a => !sev || a.severity === sev).map((a, i) => ({ ...a, id: i }));
  const brief = a => { const v = villages.find(x => x.id === a.village_id); if (v) showModal(<BriefModal v={v} onClose={closeModal} />); };
  return (<><Exp />
    {err && <p className="err">{err}</p>}
    <div className="grid">{['critical', 'high', 'medium', 'low'].map(s => <Kpi key={s} icon="🚨" label={s} value={d ? d.summary[s] : '…'} tone={SEVC[s]} />)}</div>
    <Panel title="Problem detection (rule-based alerts with evidence)">
      <div className="fl"><StateSelect value={state} onChange={setState} />
        <Field label="Type"><select value={kind} onChange={e => setKind(e.target.value)}><option value="">All</option><option value="energy">Energy problems</option><option value="data">Data-quality gaps</option></select></Field>
        <Field label="Severity"><select value={sev} onChange={e => setSev(e.target.value)}><option value="">All</option>{['critical', 'high', 'medium', 'low'].map(s => <option key={s}>{s}</option>)}</select></Field></div>
      <small className="muted">{d?.note}</small>
      <Table rows={rows} cols={[['Severity', a => <Sev s={a.severity} />], ['Type', a => <Tag color={a.kind === 'energy' ? '#FF7A1A' : '#9A9A9A'}>{a.kind}</Tag>],
        ['Village', a => <>{a.village}<br /><small className="muted">{a.district ? a.district + ', ' : ''}{a.state}</small></>],
        ['Problem', 'title'], ['Evidence', a => <span className="wrapcell">{a.evidence}</span>], ['Recommended action', a => <span className="wrapcell">{a.action}</span>],
        ['Confidence', a => <ConfBar v={a.confidence_score} />], ['', a => <button className="g" onClick={() => brief(a)}>AI Brief</button>]]} empty="No alerts for this filter." />
    </Panel></>);
}

export function Recommendations() {
  const { api, showModal, closeModal, villages } = useCtx();
  const [state, setState] = useState(''), [d, setD] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api.get(`/recommendations?state=${encodeURIComponent(state)}`).then(setD).catch(e => setErr(e.message)); }, [state]);
  const rows = (d?.recommendations || []).map((r, i) => ({ ...r, id: i, rank: i + 1 }));
  const brief = r => { const v = villages.find(x => x.id === r.village_id); if (v) showModal(<BriefModal v={v} onClose={closeModal} />); };
  return (<><Exp />{err && <p className="err">{err}</p>}
    <Panel title="Recommendations (ranked by EDI gain × reach)">
      <div className="fl"><StateSelect value={state} onChange={setState} /></div>
      <small className="muted">{d?.note} Showing {rows.length} of {d?.total ?? 0}.</small>
      <Table rows={rows} cols={[['#', 'rank'], ['Village', r => <>{r.village}<br /><small className="muted">{r.state}</small></>], ['Weak area', 'dimension'],
        ['Evidence', r => <span className="wrapcell">{r.evidence}</span>], ['Possible solution', r => <span className="wrapcell">{r.solution}</span>],
        ['EDI now → if fixed', r => <>{r.edi_now} → <b>{r.edi_if_fixed}</b> <small className="muted">(+{r.edi_gain})</small></>],
        ['Cost ₹L', r => r.cost_lakh ?? 'not recorded'], ['Confidence', r => <ConfBar v={r.confidence_score} />],
        ['', r => <button className="g" onClick={() => brief(r)}>AI Brief</button>]]} empty="No recommendations: no rated village has a weak dimension." />
      <small className="muted"><br />Next step for every item: verify with field / feeder-level data and a technical feasibility study before investing. What-if only, not a forecast.</small>
    </Panel></>);
}

export function Compare() {
  const { api, villages } = useCtx();
  const [sel, setSel] = useState([]), [q, setQ] = useState(''), [res, setRes] = useState(null), [err, setErr] = useState('');
  const shown = villages.filter(v => !q || (v.name + ' ' + v.state + ' ' + v.district).toLowerCase().includes(q.toLowerCase()));
  const toggle = id => setSel(s => s.includes(id) ? s.filter(x => x !== id) : s.length < 6 ? [...s, id] : s);
  const run = async () => { try { setErr(''); setRes(await api.get('/compare?ids=' + sel.join(','))); } catch (e) { setErr(e.message); setRes(null); } };
  const KEYS = [['A', 'Access'], ['R', 'Reliability'], ['F', 'Affordability'], ['H', 'Human impact'], ['E', 'Equity']];
  const chart = res ? KEYS.map(([k, l]) => ({ dim: l, ...Object.fromEntries(res.villages.map(v => [v.name, v.dims[k] == null ? null : +v.dims[k].toFixed(1)])) })) : [];
  return (<><Exp />
    <Panel title="Compare locations (choose 2 to 6 villages)">
      <input type="search" placeholder="Search village, district or state…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="chk">{shown.slice(0, 60).map(v => <label key={v.id} className={sel.includes(v.id) ? 'on' : ''}><input type="checkbox" checked={sel.includes(v.id)} onChange={() => toggle(v.id)} />{v.name} <small className="muted">{v.state}</small></label>)}
        {!shown.length && <span className="muted">Nothing found</span>}</div>
      <div className="row"><button className="b" disabled={sel.length < 2} onClick={run}>Compare ({sel.length})</button><button className="g" onClick={() => { setSel([]); setRes(null); }}>Clear</button></div>
      {err && <p className="err">{err}</p>}</Panel>
    {res && <Panel title="Comparison">
      <div style={{ height: 300 }}><ResponsiveContainer><BarChart data={chart}><CartesianGrid strokeOpacity={0.15} /><XAxis dataKey="dim" /><YAxis domain={[0, 100]} /><Tooltip /><Legend />
        {res.villages.map((v, i) => <Bar key={v.id} dataKey={v.name} fill={PALETTE[i % PALETTE.length]} radius={[4, 4, 0, 0]} />)}</BarChart></ResponsiveContainer></div>
      <Table rows={res.villages} cols={[['Village', r => <>{r.name}<br /><small className="muted">{r.state}</small></>], ['EDI', r => <>{num(r.edi)} <LevelTag v={r} /></>],
        ...KEYS.map(([k, l]) => [l, r => num(r.dims[k], 0)]), ['Status', r => <StatusTag v={r} />], ['Confidence', r => <ConfBar v={r.confidence_score} />], ['Data date', r => r.data_date || 'not recorded']]} />
      <p>{Object.keys(res.leaders).length ? 'Best in each area: ' + Object.entries(res.leaders).map(([k, n]) => `${k} – ${n}`).join(' · ') : ''}</p>
      <small className="muted">{res.label}</small></Panel>}</>);
}

const SRC0 = { name: '', organization: '', url: '', geo_level: 'village', update_frequency: '', permission: '', verification: 'unverified', notes: '' };

export function DataQuality() {
  const { api, canEdit, toast } = useCtx();
  const [d, setD] = useState(null), [src, setSrc] = useState([]), [f, setF] = useState(SRC0), [editId, setEditId] = useState(null), [err, setErr] = useState('');
  const load = () => { api.get('/data-quality').then(setD).catch(e => setErr(e.message)); api.get('/sources').then(setSrc).catch(() => {}); };
  useEffect(load, []);
  const save = async () => {
    try { setErr(''); editId ? await api.put('/sources/' + editId, f) : await api.post('/sources', f); setF(SRC0); setEditId(null); toast('Saved'); load(); } catch (e) { setErr(e.message); }
  };
  const del = async id => { if (confirm('Delete this source?')) { await api.del('/sources/' + id); load(); } };
  const fr = d?.freshness || {};
  return (<><Exp />{err && <p className="err">{err}</p>}
    {d && <div className="grid">
      <Kpi icon="📊" label="Data coverage (records with an EDI)" value={d.coverage_pct + '%'} />
      <Kpi icon="🛡️" label="Average confidence score" value={d.avg_confidence ?? '–'} />
      <Kpi icon="✅" label="Verified records" value={`${d.verified}/${d.records}`} />
      <Kpi icon="📚" label="Records with a real source" value={`${d.with_source}/${d.records}`} />
      <Kpi icon="🕒" label="Fresh / aging / stale / unknown" value={`${fr.fresh || 0} / ${fr.aging || 0} / ${fr.stale || 0} / ${fr.unknown || 0}`} />
      <Kpi icon="📅" label="Latest data date" value={d.latest_data_date} /></div>}
    {d && <Panel title="Missing indicators (records where the value is not available)">
      <div className="row">{Object.entries(d.missing_by_indicator).map(([k, n]) => <Tag key={k} color={n ? '#FF7A1A' : '#22c55e'}>{k}: {n}</Tag>)}</div>
      <small className="muted">Confidence score = verified 35 + real source 20 + freshness 25 + completeness 20. Fresh = up to 1 year, aging = up to 2 years.</small></Panel>}
    <Panel title="Data source registry">
      {canEdit ? <div className="form">
        {[['name', 'Source name'], ['organization', 'Organization'], ['url', 'URL'], ['update_frequency', 'Update frequency (e.g. annual)'], ['permission', 'Permission / licence'], ['notes', 'Notes']].map(([k, l]) =>
          <Field key={k} label={l}><input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></Field>)}
        <Field label="Geographic level"><select value={f.geo_level} onChange={e => setF({ ...f, geo_level: e.target.value })}>{['national', 'state', 'district', 'block', 'village'].map(x => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Verification"><select value={f.verification} onChange={e => setF({ ...f, verification: e.target.value })}>{['unverified', 'verified', 'official'].map(x => <option key={x}>{x}</option>)}</select></Field>
        <button className="b" onClick={save} disabled={!f.name.trim()}>{editId ? 'Update source' : 'Add source'}</button>
        {editId && <button className="g" onClick={() => { setF(SRC0); setEditId(null); }}>Cancel</button>}</div>
        : <p className="muted">Only an admin or data manager can edit sources.</p>}
      <Table rows={src} empty="No sources registered yet. Register where each dataset comes from, its permission and update frequency."
        cols={[['Source', 'name'], ['Organization', 'organization'], ['Level', 'geo_level'], ['Updates', 'update_frequency'], ['Permission', 'permission'], ['Verification', 'verification'], ['Villages', 'villages'],
          ['', s => canEdit && <span className="row"><button className="g" onClick={() => { setF({ ...SRC0, ...s }); setEditId(s.id); }}>Edit</button><button className="g" onClick={() => del(s.id)}>✕</button></span>]]} />
      <small className="muted">A village's "source" text should match a registered source name so it is counted here.</small></Panel>
    {d && <Panel title="Data quality per record (weakest first)"><Table rows={d.records_detail} cols={[['Village', r => <>{r.name}<br /><small className="muted">{r.state}</small></>],
      ['Status', r => <StatusTag v={r} />], ['Confidence', r => <ConfBar v={r.confidence_score} />], ['Freshness', 'freshness'], ['Data date', 'data_date'],
      ['Missing', r => r.missing.length ? r.missing.join(', ') : '–'], ['Source', 'source']]} /></Panel>}</>);
}

export function Reports() {
  const { api, canEdit, toast } = useCtx();
  const [st, setSt] = useState([]), [di, setDi] = useState([]), [state, setState] = useState('');
  useEffect(() => { api.get('/reports/states').then(setSt).catch(() => {}); }, []);
  useEffect(() => { api.get('/reports/districts?state=' + encodeURIComponent(state)).then(setDi).catch(() => {}); }, [state]);
  const xlsx = async () => { try { downloadBlob(await (await api('/reports/export.xlsx')).blob(), 'edi_report.xlsx'); } catch (e) { toast(e.message); } };
  const snap = async () => { try { toast(`Saved ${(await api.post('/snapshots')).saved} score snapshots`); } catch (e) { toast(e.message); } };
  const actions = <span className="row no-print"><button className="b" onClick={xlsx}>⬇ Excel report</button><button className="g" onClick={() => window.print()}>🖨 Print / PDF</button>
    {canEdit && <button className="g" onClick={snap}>Save score snapshots</button>}</span>;
  return (<><Exp />
    <Panel title="State report" actions={actions}>
      <Table rows={st} cols={[['State', 'state'], ['Villages', 'villages'], ['Population', 'population'], ['Power kWh/person (state, 2024-25)', r => num(r.power_kwh_per_person)], ['EDI (weighted)', r => num(r.edi)], ['Rated', r => `${r.rated}/${r.villages}`], ['Verified', r => `${r.verified}/${r.villages}`]]} /></Panel>
    <Panel title="District report"><div className="fl no-print"><StateSelect value={state} onChange={setState} /></div>
      <Table rows={di.map((r, i) => ({ ...r, id: i }))} cols={[['State', 'state'], ['District', 'district'], ['Villages', 'villages'], ['Population', 'population'], ['EDI (weighted)', r => num(r.edi)],
        ['Critical', r => r.critical], ['Rated', r => `${r.rated}/${r.villages}`], ['Verified', r => `${r.verified}/${r.villages}`], ['Avg confidence', r => <ConfBar v={r.avg_confidence} />]]} />
      <small className="muted">Excel report has sheets: Villages, States, Districts, Alerts, Sources, Methodology. Every report carries the experimental-score warning. Weighted by population; unrated villages are left out.</small></Panel></>);
}

export function AdminPage() {
  const { api, user, toast } = useCtx();
  const [u, setU] = useState({ users: [], roles: [] }), [log, setLog] = useState([]), [f, setF] = useState({ username: '', password: '', role: 'viewer' }), [err, setErr] = useState('');
  const load = () => { api.get('/users').then(setU).catch(e => setErr(e.message)); api.get('/audit').then(setLog).catch(() => {}); };
  useEffect(load, []);
  const role = async (name, r) => { try { setErr(''); await api.put(`/users/${encodeURIComponent(name)}/role`, { role: r }); toast('Role updated'); load(); } catch (e) { setErr(e.message); } };
  const add = async () => { try { setErr(''); await api.post('/users', f); setF({ username: '', password: '', role: 'viewer' }); toast('User created'); load(); } catch (e) { setErr(e.message); } };
  return (<>{err && <p className="err">{err}</p>}
    <Panel title="Users and roles">
      <small className="muted">Admin: everything · Data manager: edit villages, sources, import · Analyst / Researcher: analysis, compare, reports · Viewer: read only. Role changes apply immediately.</small>
      <Table rows={u.users.map(x => ({ ...x, id: x.username }))} cols={[['User', 'username'], ['Role', x => x.username === user.username ? <b>{x.role} (you)</b> :
        <select value={x.role} onChange={e => role(x.username, e.target.value)}>{u.roles.map(r => <option key={r}>{r}</option>)}</select>]]} />
      <h4 style={{ marginTop: 16 }}>Add user</h4>
      <div className="form"><Field label="Email / username"><input value={f.username} onChange={e => setF({ ...f, username: e.target.value })} /></Field>
        <Field label="Password (10+ characters)"><input type="password" autoComplete="new-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="Role"><select value={f.role} onChange={e => setF({ ...f, role: e.target.value })}>{u.roles.map(r => <option key={r}>{r}</option>)}</select></Field>
        <button className="b" onClick={add}>Create user</button></div></Panel>
    <Panel title="Audit log (latest 200 actions)"><Table rows={log} cols={[['Time (UTC)', r => r.ts.replace('T', ' ').slice(0, 19)], ['User', 'user'], ['Action', 'action']]} /></Panel></>);
}
