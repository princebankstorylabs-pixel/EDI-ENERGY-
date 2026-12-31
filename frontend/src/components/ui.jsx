import { useEffect } from 'react';
import { useCtx } from '../ctx.js';

export function Modal({ title, onClose, children, wide }) {
  const { t } = useCtx();
  useEffect(() => { const f = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  return (<div className="mback" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div className="modal" style={wide ? { maxWidth: 900 } : null} role="dialog" aria-label={title}>
      <div className="mhead"><h3>{title}</h3><button className="g" onClick={onClose} aria-label={t('close')}>✕</button></div>
      {children}</div></div>);
}

export const Panel = ({ title, actions, children }) => (
  <section className="card"><div className="phead"><h3>{title}</h3><div className="row">{actions}</div></div>{children}</section>);

export const Kpi = ({ icon, label, value, tone }) => (
  <div className="card kpi"><span className="ico">{icon}</span><b style={tone ? { color: tone } : null}>{value}</b><span>{label}</span></div>);

// cols: [header, key | (row)=>node, className?]
// Large lists (10,000+ census records) would freeze the browser, so only the first MAX_ROWS are drawn.
const MAX_ROWS = 700;
export function Table({ rows, cols, empty }) {
  const { t } = useCtx();
  if (!rows || !rows.length) return <div className="empty">{empty || t('noRecords')}</div>;
  return (<div className="twrap"><table><thead><tr>{cols.map((c, i) => <th key={i} className={c[2]}>{c[0]}</th>)}</tr></thead>
    <tbody>{rows.slice(0, MAX_ROWS).map((r, ri) => <tr key={r.id ?? ri}>{cols.map((c, i) =>
      <td key={i} className={c[2]}>{typeof c[1] === 'function' ? c[1](r) : r[c[1]]}</td>)}</tr>)}</tbody></table>
    {rows.length > MAX_ROWS && <small className="muted">Showing {MAX_ROWS} of {rows.length}. Use search or filters to find others.</small>}</div>);
}

export const Field = ({ label, children }) => <label className="fld"><span>{label}</span>{children}</label>;

export const COLOR = { critical: '#dc2626', moderate: '#FF7A1A', strong: '#22c55e', unrated: '#9A9A9A' };
export const SEVC = { critical: '#dc2626', high: '#FF7A1A', medium: '#f59e0b', low: '#9A9A9A' };
const STC = { verified: '#22c55e', unverified: '#f59e0b', partial: '#FF7A1A', insufficient: '#9A9A9A' };
export const Tag = ({ color, children }) => <span className="tag" style={{ background: color + '22', color }}>{children}</span>;
export const LevelTag = ({ v }) => <Tag color={COLOR[v.level] || COLOR.unrated}>{v.level === 'unrated' ? 'no EDI' : v.level}</Tag>;
export const StatusTag = ({ v }) => <Tag color={STC[v.status] || COLOR.unrated}>{v.status}</Tag>;
export const Sev = ({ s }) => <Tag color={SEVC[s] || COLOR.unrated}>{s}</Tag>;
export const ConfBar = ({ v }) => (<span className="conf" title={`Confidence score ${v}/100`}><span className="ctrack"><i style={{ width: v + '%', background: v >= 70 ? '#22c55e' : v >= 40 ? '#f59e0b' : '#E07A5F' }} /></span>{v}</span>);
export const num = (x, d = 1) => (x == null ? '–' : +Number(x).toFixed(d));
