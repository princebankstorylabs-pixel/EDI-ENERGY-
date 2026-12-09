export const BOLT = (size = 26, color = '#FF7A1A') => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>);
export const Logo = ({ size = 26 }) => <div className="logo">{BOLT(size)}</div>;
