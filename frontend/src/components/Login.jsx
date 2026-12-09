import { useState } from 'react';
import { Logo } from './Logo.jsx';

const GOOGLE = (<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" /><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" /><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" /><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" /></svg>);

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
      <div className="or"><span>{t('or')}</span></div>
      <button type="button" className="btn-white full" onClick={() => setErr(t('googleSoon'))}>{GOOGLE}{t('google')}</button>
      <div className="err" style={{ minHeight: 20, marginTop: 10 }}>{err}</div>
    </form></section></main>);
}
