import { useMemo, useState } from 'react';
import { useCtx } from '../ctx.js';
import { downloadBlob } from '../lib.js';
import { CATS, FORMULAS, defaults, fromVillage, run, sheetCsv } from '../formulas.js';

const TONE = { critical: '#dc2626', moderate: '#FF7A1A', strong: '#22c55e' };

export default function Formulas() {
  const { t, lang, villages, toast } = useCtx();
  const [cat, setCat] = useState('all'), [q, setQ] = useState(''), [id, setId] = useState('edi_score'), [vid, setVid] = useState('');
  const fm = FORMULAS.find(x => x.id === id) || FORMULAS[0];
  const [vals, setVals] = useState(() => defaults(fm));
  const list = useMemo(() => FORMULAS.filter(x => (cat === 'all' || x.cat === cat) && (!q || (x.name + ' ' + x.expr).toLowerCase().includes(q.toLowerCase()))), [cat, q]);
  const pick = f => { setId(f.id); const v = villages.find(x => String(x.id) === vid); setVals(v ? fromVillage(f, v) : defaults(f)); };
  const chooseVillage = e => { setVid(e.target.value); const v = villages.find(x => String(x.id) === e.target.value); setVals(v ? fromVillage(fm, v) : defaults(fm)); };
  const res = useMemo(() => run(fm, vals), [fm, vals]);
  const copy = async () => {
    const txt = `${fm.name}\n${fm.expr}\n${fm.inputs.map(i => `${i.label}: ${vals[i.k] === '' ? 'not available' : vals[i.k]} ${i.unit}`).join('\n')}\n= ${res.value} ${res.unit}\n${(res.steps || []).join('\n')}\n(EDI Formula Lab - estimate, not a verified result)`;
    try { await navigator.clipboard.writeText(txt); toast(t('f.copied')); } catch { toast(txt.slice(0, 80)); }
  };
  const catName = c => (lang === 'hi' ? c[2] : c[1]);

  return (<>
    <div className="note">{t('f.note')}</div>
    <section className="card">
      <div className="phead"><h3>{t('f.options')}</h3>
        <div className="row"><input type="search" placeholder={t('f.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('f.search')} />
          <button className="g" onClick={() => downloadBlob(new Blob([sheetCsv()], { type: 'text/csv;charset=utf-8' }), 'edi_formula_sheet.csv')}>{t('f.sheet')}</button></div></div>
      <div className="chk" role="tablist" aria-label={t('f.options')}>
        <label className={cat === 'all' ? 'on' : ''}><input type="radio" name="fcat" checked={cat === 'all'} onChange={() => setCat('all')} />{t('f.all')} ({FORMULAS.length})</label>
        {CATS.map(c => <label key={c[0]} className={cat === c[0] ? 'on' : ''}><input type="radio" name="fcat" checked={cat === c[0]} onChange={() => setCat(c[0])} />{catName(c)} ({FORMULAS.filter(x => x.cat === c[0]).length})</label>)}
      </div>
    </section>

    <div className="flab">
      <section className="card flist" aria-label={t('f.list')}>
        {list.length ? list.map(f => <button key={f.id} className={'fitem' + (f.id === id ? ' on' : '')} onClick={() => pick(f)}>
          <b>{f.name}</b><small>{catName(CATS.find(c => c[0] === f.cat))}</small></button>) : <div className="empty">{t('nothing')}</div>}
      </section>

      <section className="card fcalc">
        <h3>{fm.name}</h3>
        <code className="fexpr">{fm.expr}</code>
        <p className="muted">{fm.desc}</p>
        {fm.inputs.some(i => i.vf) && <label className="fld" style={{ maxWidth: 340, marginBottom: 12 }}><span>{t('f.fromVillage')}</span>
          <select value={vid} onChange={chooseVillage}><option value="">{t('f.manual')}</option>{villages.map(v => <option key={v.id} value={v.id}>{v.name}{v.state ? ` (${v.state})` : ''}</option>)}</select></label>}
        <div className="form">
          {fm.inputs.map(i => <label key={i.k} className="fld"><span>{i.label}{i.unit ? ` · ${i.unit}` : ''}{i.optional ? ` · ${t('f.optional')}` : ''}</span>
            {i.type === 'select'
              ? <select value={vals[i.k] ?? ''} onChange={e => setVals({ ...vals, [i.k]: e.target.value })}>{i.options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : <input type="number" inputMode="decimal" step="any" value={vals[i.k] ?? ''} placeholder={i.optional ? t('f.na') : ''} onChange={e => setVals({ ...vals, [i.k]: e.target.value })} />}</label>)}
        </div>
        {res.error ? <div className="banner" role="alert">{res.error}</div> : <div className="fres" aria-live="polite">
          <small>{res.label}</small>
          <div className="fval" style={res.tone ? { color: TONE[res.tone] } : null}>{typeof res.value === 'number' ? res.value.toLocaleString('en-IN') : res.value} <span>{res.unit}</span></div>
          {res.extra?.map(x => <div key={x.label} className="fx"><span>{x.label}</span><b>{x.value}{x.unit ? ' ' + x.unit : ''}</b></div>)}
          <h4>{t('f.steps')}</h4>
          <ol className="fsteps">{res.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {res.note && <p className="muted">{res.note}</p>}
          <div className="row"><button className="b" onClick={copy}>{t('f.copy')}</button><button className="g" onClick={() => setVals(defaults(fm))}>{t('f.reset')}</button></div>
        </div>}
        <small className="muted">{t('f.warn')}</small>
      </section>
    </div></>);
}
