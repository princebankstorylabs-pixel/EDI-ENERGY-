import { useState } from 'react';
import { Logo } from './Logo.jsx';

export default function Login({ onOk, t, dark, onTheme }) {
  const [mode, setMode] = useState('login');
  const [u, setU] = useState(''), [p, setP] = useState(''), [err, setErr] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false);
  const reg = mode === 'register';
  const go = async e => {
    e && e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const r = await fetch(reg ? '/api/auth/register' : '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u.trim(), password: p }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) onOk(j.token);
      else setErr(typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map(x => x.msg).join('; ') : t('loginFail'));
    } catch { setErr(t('noServer')); }
    setBusy(false);
  };
  return (<main className="auth-shell"><button type="button" className="icon-btn auth-theme" onClick={onTheme} title={dark ? t('theme.toLight') : t('theme.toDark')} aria-label={dark ? t('theme.toLight') : t('theme.toDark')}>{dark ? '☀️' : '🌙'}</button><section className="auth-card" translate="no">
    <Logo /><h1>{t('app')}</h1>
    <div className="seg">
      <button type="button" className={reg ? '' : 'active'} onClick={() => { setMode('login'); setErr(''); }}>{t('login')}</button>
      <button type="button" className={reg ? 'active' : ''} onClick={() => { setMode('register'); setErr(''); }}>{t('createAccount')}</button></div>
    <form onSubmit={go}>
      <label>{t('email')}<input value={u} onChange={e => setU(e.target.value)} placeholder="you@example.com" autoComplete="username" required /></label>
      <label>{t('password')}<input type={show ? 'text' : 'password'} value={p} onChange={e => setP(e.target.value)} placeholder={reg ? t('pwHint') : ''} autoComplete={reg ? 'new-password' : 'current-password'} required /></label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} style={{ width: 18, margin: 0 }} />{t('showPw')}</label>
      <button className="btn-white full" type="submit" disabled={busy}>{reg ? t('createAccount') : t('login')}</button>
      <div className="err" style={{ minHeight: 20, marginTop: 10 }}>{err}</div>
    </form></section></main>);
}
