import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ctx } from './ctx.js';
import { makeApi } from './lib.js';
import { makeT } from './i18n.js';
import Login from './components/Login.jsx';
import AiPanel from './components/AiPanel.jsx';
import SettingsModal, { FONTS } from './components/SettingsModal.jsx';
import { Logo, BOLT } from './components/Logo.jsx';
import { EnergyDash, MapPage, Planning, Simulator, Villages } from './pages/Energy.jsx';
import { AdminPage, Alerts, Compare, DataQuality, Recommendations, Reports } from './pages/Intel.jsx';
import Formulas from './pages/Formulas.jsx';
import { Outages, SolarCheck } from './pages/Tools.jsx';

// [group label, [[item label, page], ...]]   page "!settings" opens the Settings window
const NAV = [
  ['g.dash', [['n.energyDash', 'energyDash']]],
  ['g.analysis', [['n.map', 'map'], ['n.compare', 'compare'], ['n.alerts', 'alerts'], ['n.recs', 'recs'], ['n.planning', 'planning'], ['n.simulator', 'simulator'], ['n.formulas', 'formulas'], ['n.outages', 'outages'], ['n.solar', 'solar']]],
  ['g.data', [['n.villages', 'villages'], ['n.quality', 'quality'], ['n.reports', 'reports']]],
  ['g.admin', [['n.admin', 'admin']], 'admin'],   // third item = role that may see the group
];
const PAGES = { energyDash: EnergyDash, map: MapPage, compare: Compare, alerts: Alerts, recs: Recommendations, villages: Villages, quality: DataQuality, reports: Reports,
  planning: Planning, simulator: Simulator, formulas: Formulas, outages: Outages, solar: SolarCheck, admin: AdminPage };

const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
// Defaults for every new user: English, dark (black & white) theme. theme = 'dark' | 'light' | 'system'.
const loadPrefs = () => ({ theme: read('edi_theme', 'dark'), lang: read('edi_lang', 'en'), font: read('edi_font_preset', 'clean'), size: read('edi_size', '15'), meta: read('edi_meta', '1') === '1' });

function applyPrefs(p, eff) {
  const r = document.documentElement;
  r.dataset.theme = eff; r.style.colorScheme = eff; r.lang = p.lang; r.style.fontSize = (+p.size / 15 * 100) + '%';
  const f = FONTS[p.font] || FONTS.clean;
  let link = document.getElementById('edi-font-link');
  if (f.g) {
    const href = 'https://fonts.googleapis.com/css2?family=' + f.g + '&display=swap';
    if (!link) { link = document.createElement('link'); link.id = 'edi-font-link'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  } else if (link) link.remove();
  let st = document.getElementById('edi-font-style');
  if (!st) { st = document.createElement('style'); st.id = 'edi-font-style'; document.head.appendChild(st); }
  st.textContent = `html,body,button,input,select,textarea{font-family:${f.css} !important}`;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = eff === 'dark' ? '#000000' : '#F5F5F5';
}

export default function App() {
  const [tok, setTok] = useState(() => { try { return sessionStorage.getItem('t') || ''; } catch { return ''; } });
  const [prefs, setPrefsS] = useState(loadPrefs);
  const [user, setUser] = useState(null), [villages, setVillages] = useState([]);
  const [page, setPage] = useState('energyDash'), [rev, setRev] = useState(0), [modal, setModal] = useState(null);
  const [navHidden, setNavHidden] = useState(() => read('edi_nav', '1') === '0');
  const toggleNav = useCallback(() => setNavHidden(v => { write('edi_nav', v ? '1' : '0'); return !v; }), []);
  const [aiOpen, setAiOpen] = useState(false), [settingsOpen, setSettingsOpen] = useState(false), [pop, setPop] = useState(false);
  const [openG, setOpenG] = useState(0), [filter, setFilter] = useState(''), [toastMsg, setToastMsg] = useState('');
  const [sysDark, setSysDark] = useState(() => { try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return true; } });
  useEffect(() => { let mq; try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return; } const f = e => setSysDark(e.matches); mq.addEventListener?.('change', f); return () => mq.removeEventListener?.('change', f); }, []);
  const eff = prefs.theme === 'system' ? (sysDark ? 'dark' : 'light') : prefs.theme === 'light' ? 'light' : 'dark';
  const t = useMemo(() => makeT(prefs.lang), [prefs.lang]);
  const setPrefs = useCallback(p => setPrefsS(old => {
    const n = { ...old, ...p };
    write('edi_theme', n.theme); write('edi_lang', n.lang); write('edi_font_preset', n.font); write('edi_size', n.size); write('edi_meta', n.meta ? '1' : '0');
    return n;
  }), []);
  useEffect(() => applyPrefs(prefs, eff), [prefs, eff]);
  const flipTheme = useCallback(() => setPrefs({ theme: eff === 'dark' ? 'light' : 'dark' }), [eff, setPrefs]);

  const logout = useCallback(() => { try { sessionStorage.removeItem('t'); } catch { /* ignore */ } setTok(''); setUser(null); setVillages([]); setAiOpen(false); setSettingsOpen(false); setPop(false); }, []);
  const api = useMemo(() => makeApi(tok, logout), [tok, logout]);
  const toast = useCallback(m => { setToastMsg(m); setTimeout(() => setToastMsg(''), 2600); }, []);
  const reloadVillages = useCallback(() => api.get('/villages').then(setVillages).catch(() => {}), [api]);
  useEffect(() => { if (!tok) return; api.get('/auth/me').then(setUser).catch(() => {}); reloadVillages(); }, [tok]);
  useEffect(() => { document.body.classList.remove('nav-open'); }, [page, aiOpen]);

  if (!tok) return <Login t={t} dark={eff === 'dark'} onTheme={flipTheme} onOk={x => { try { sessionStorage.setItem('t', x); } catch { /* ignore */ } setTok(x); }} />;

  const me = user || { username: '…', role: '' };
  const ctx = { api, t, lang: prefs.lang, prefs, theme: eff, flipTheme, setPrefs, user: me, isAdmin: me.role === 'admin', canEdit: ['admin', 'data_manager'].includes(me.role), villages, reloadVillages, refresh: () => setRev(r => r + 1),
    toast, showModal: setModal, closeModal: () => setModal(null), logout, navHidden, toggleNav };

  const go = p => { document.body.classList.remove('nav-open'); setAiOpen(false); setPage(p); };
  const f = filter.trim().toLowerCase();
  const nav = NAV.filter(n => !n[2] || n[2] === me.role);
  const groups = nav.map(([g, items], gi) => [g, gi, items.filter(([l]) => !f || t(l).toLowerCase().includes(f) || t(g).toLowerCase().includes(f))]).filter(x => x[2].length);
  const title = t(NAV.flatMap(g => g[1]).find(x => x[1] === page)?.[0] || 'app');
  const Page = PAGES[page];
  const initial = (me.username || '?').slice(0, 1).toUpperCase();
  // name for the greeting: the part before @, without numbers (kumar.prince12@x.com -> Kumar Prince)
  const shortName = me.username.split('@')[0].replace(/\d+/g, ' ').split(/[._\-\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') || me.username;

  return (<Ctx.Provider value={ctx}><div className={'workspace' + (navHidden ? ' nav-hidden' : '')}>
    <aside className="sidebar">
      <div className="brand"><Logo size={22} /><div><strong translate="no">{t('app')}</strong><small>{t('tagline')}</small></div></div>
      <button className="ai-open" onClick={() => { setAiOpen(true); document.body.classList.remove('nav-open'); }}>{BOLT(18)}<span>{t('ai')}</span></button>
      <input type="search" className="nsearch" placeholder={t('search') + '…'} value={filter} onChange={e => setFilter(e.target.value)} />
      <nav className="nav">
        {groups.map(([g, gi, items]) => { const open = !!f || openG === gi; return (<div key={g}>
          <button className="nhead" aria-expanded={open} onClick={() => setOpenG(open && !f ? -1 : gi)}>{t(g)}<span>{open ? '▾' : '▸'}</span></button>
          {open && <div className="nsubs">{items.map(([l, p]) => <button key={p} className={'nsub' + (page === p ? ' active on' : '')} onClick={() => go(p)}>{t(l)}</button>)}</div>}</div>); })}
        {!groups.length && <p className="muted" style={{ padding: 8 }}>{t('nothing')}</p>}
      </nav>
      <div className="side-foot">
        {pop && <div className="popup" role="menu">
          <div className="ph"><b>{me.username}</b><small>{me.role ? t('r.' + me.role) : ''}</small></div>
          <button className="pi" onClick={() => { setPop(false); setSettingsOpen(true); }}>⚙️ {t('n.settings')}</button>
          <button className="pi red" onClick={logout}>🚪 {t('logout')}</button></div>}
        <button className="acct" onClick={() => setPop(!pop)} aria-expanded={pop}><span className="avatar">{initial}</span><span style={{ minWidth: 0, textAlign: 'left' }}><b style={{ whiteSpace: 'normal', wordBreak: 'break-all', fontSize: 12 }}>{me.username}</b><small>{me.role ? t('r.' + me.role) : ''}</small></span></button>
      </div>
    </aside>
    <div className="m-backdrop" onClick={() => document.body.classList.remove('nav-open')} />
    <main>
      <div className="topbar">
        <button className="m-menu" aria-label={t('menu')} onClick={() => document.body.classList.add('nav-open')}>☰</button>
        <button className="icon-btn nav-toggle" onClick={toggleNav} aria-label={t('nav.toggle')} title={t('nav.toggle')}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg></button>
        <div className="tb-title"><h2>{title}</h2><p>{t('hello')}, {shortName}</p></div>
        <button className="icon-btn theme-btn" onClick={flipTheme} title={eff === 'dark' ? t('theme.toLight') : t('theme.toDark')} aria-label={eff === 'dark' ? t('theme.toLight') : t('theme.toDark')}>{eff === 'dark' ? '☀️' : '🌙'}</button>
      </div>
      <div className="content"><div key={`${page}-${rev}`}><Page /></div></div>
    </main>
    <AiPanel open={aiOpen} onClose={() => setAiOpen(false)} />
    {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} onHome={() => { setAiOpen(false); setPage('energyDash'); }} />}
    {modal}{toastMsg && <div className="toast" role="status">{toastMsg}</div>}
  </div></Ctx.Provider>);
}
