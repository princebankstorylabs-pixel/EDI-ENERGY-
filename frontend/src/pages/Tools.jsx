import { useEffect, useState } from 'react';
import { useCtx } from '../ctx.js';
import { Panel, Table, Kpi } from '../components/ui.jsx';

const Field = ({ label, children }) => <label className="fld"><span>{label}</span>{children}</label>;

export function Outages() {
  const { api, villages, canEdit, toast } = useCtx();
  const [vid, setVid] = useState(''), [cust, setCust] = useState(200), [days, setDays] = useState(365), [res, setRes] = useState(null), [err, setErr] = useState('');
  const [f, setF] = useState({ start_ts: '', duration_min: '', customers_affected: '', cause: '', planned: false });
  const id = vid || villages[0]?.id;
  const load = () => { if (!id || !(cust > 0)) return; setErr(''); api.get(`/outages?village_id=${id}&customers=${cust}&days=${days}`).then(setRes).catch(e => { setRes(null); setErr(e.message); }); };
  useEffect(load, [id, cust, days]);
  const save = () => api.post('/outages', { ...f, village_id: +id, duration_min: +f.duration_min, customers_affected: +f.customers_affected })
    .then(() => { setF({ ...f, duration_min: '', customers_affected: '' }); load(); }).catch(e => toast(e.message));
  const input = (k, type) => <input type={type} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />;
  const m = res?.metrics;
  if (!villages.length) return <Panel title="Power cuts"><p className="muted">Add a village first.</p></Panel>;
  return (<><Panel title="Power cuts: reliability indices"><div className="form">
      <Field label="Village"><select value={id} onChange={e => setVid(e.target.value)}>{villages.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
      <Field label="Total customers (households)"><input type="number" value={cust} onChange={e => setCust(+e.target.value)} /></Field>
      <Field label="Period (days)"><input type="number" value={days} onChange={e => setDays(+e.target.value)} /></Field></div>
      {err && <p className="err">{err}</p>}</Panel>
    {m && <div className="grid"><Kpi icon="🔁" label="SAIFI (cuts per customer)" value={m.saifi} /><Kpi icon="⏱️" label="SAIDI (hours)" value={m.saidi_hours} />
      <Kpi icon="🔧" label="CAIDI (minutes per cut)" value={m.caidi_min ?? '–'} /><Kpi icon="✅" label="ASAI (availability %)" value={m.asai_pct} /></div>}
    {canEdit && <Panel title="Record a power cut"><div className="form">
      <Field label="Start">{input('start_ts', 'datetime-local')}</Field><Field label="Duration (minutes)">{input('duration_min', 'number')}</Field>
      <Field label="Customers affected">{input('customers_affected', 'number')}</Field><Field label="Cause">{input('cause', 'text')}</Field>
      <Field label="Planned"><input type="checkbox" checked={f.planned} onChange={e => setF({ ...f, planned: e.target.checked })} /></Field></div>
      <button className="b" onClick={save} disabled={!f.start_ts || !f.duration_min || !f.customers_affected}>Save</button></Panel>}
    <Panel title="Records"><Table rows={res?.events || []} cols={[['Start (UTC)', r => r.start_ts.slice(0, 16).replace('T', ' ')], ['Minutes', 'duration_min'], ['Affected', 'customers_affected'], ['Cause', 'cause'], ['Planned', r => r.planned ? 'yes' : 'no'],
      ['', r => canEdit && <button className="g" onClick={() => api.del('/outages/' + r.id).then(load).catch(e => toast(e.message))}>Delete</button>]]} /></Panel></>);
}

const NUMS = [['ghi', 'Solar irradiation (kWh/m²/day)'], ['land_acres', 'Land (acres)'], ['grid_km', 'Distance to substation (km)'], ['demand_kwh_day', 'Daily demand (kWh)']];
const LEGAL = [['land_title', 'Land title verified'], ['environment', 'Environment clearance checked'], ['grid_noc', 'DISCOM grid feasibility confirmed'], ['tariff', 'Tariff / net-metering route'], ['community', 'Community consent']];

export function SolarCheck() {
  const { api } = useCtx();
  const [d, setD] = useState({ ghi: '', land_acres: '', grid_km: '', demand_kwh_day: '', land_status: 'unknown', grid_capacity: 'unknown', legal: {} });
  const [r, setR] = useState(null), [err, setErr] = useState('');
  const run = () => { setErr(''); api.post('/solar/assess', d).then(setR).catch(e => { setR(null); setErr(e.message); }); };
  const select = (k, opts) => <select value={d[k]} onChange={e => setD({ ...d, [k]: e.target.value })}>{opts.map(o => <option key={o}>{o}</option>)}</select>;
  return (<><Panel title="Solar site screening"><div className="form">
      {NUMS.map(([k, l]) => <Field key={k} label={l}><input type="number" step="any" value={d[k]} onChange={e => setD({ ...d, [k]: e.target.value })} /></Field>)}
      <Field label="Land status">{select('land_status', ['unknown', 'government', 'private_clear', 'disputed'])}</Field>
      <Field label="Grid capacity available">{select('grid_capacity', ['unknown', 'yes', 'no'])}</Field>
      {LEGAL.map(([k, l]) => <Field key={k} label={l}><input type="checkbox" checked={!!d.legal[k]} onChange={e => setD({ ...d, legal: { ...d.legal, [k]: e.target.checked } })} /></Field>)}</div>
      <button className="b" onClick={run}>Check site</button>{err && <p className="err">{err}</p>}</Panel>
    {r && <Panel title={r.verdict}><div className="grid"><Kpi icon="🎯" label="Score (0-100)" value={r.score ?? '–'} /><Kpi icon="☀️" label="Suggested size (kWp)" value={r.suggested_kwp ?? '–'} /><Kpi icon="⚡" label="Yearly generation (kWh)" value={r.annual_kwh ?? '–'} /></div>
      {r.hard_stops.length > 0 && <p><b>Blockers:</b> {r.hard_stops.join(', ')}</p>}<ul>{r.next_steps.map(s => <li key={s}>{s}</li>)}</ul><small className="muted">{r.label}</small></Panel>}</>);
}
