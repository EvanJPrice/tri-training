import { useState } from 'react';

type Theme = 'system' | 'light' | 'dark';
const OPTIONS: Array<[Theme, string]> = [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];

/** Light or dark. "Match device" follows your phone or computer; the choice is kept on this device. */
export function AppearanceCard() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme | null) ?? 'system');
  const pick = (t: Theme) => {
    setTheme(t);
    if (t === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', t);
    (window as Window & { applyTheme?: () => void }).applyTheme?.(); // defined in index.html
  };
  return (
    <section className="card">
      <div className="row space">
        <h2>Appearance</h2>
        <div className="segmented" role="group" aria-label="Appearance">
          {OPTIONS.map(([t, label]) => (
            <button key={t} className={t === theme ? 'on' : ''} aria-pressed={t === theme} onClick={() => pick(t)}>{label}</button>
          ))}
        </div>
      </div>
    </section>
  );
}
