import { useEffect, useState } from 'react';
import { RACE_NAME } from '../../shared/plan.ts';
import { api, type ShareInfo } from '../api.ts';
import { viewHash, type CalView } from './calView.ts';
import { CHECK, Icon, OPEN, SHARE, TRASH } from './icons.tsx';

/** On a phone, the system share menu (Messages, WhatsApp…); on a computer, the clipboard. */
export const SHARE_SHEET = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && 'share' in navigator;

/**
 * The read-only share link: what it shows, and one button that makes the link (if there isn't one) and shares it,
 * opening at the week or month you're looking at (`view`).
 */
export function ShareControls({ view }: { view?: CalView }) {
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [showTimes, setShowTimes] = useState(true);
  const [showDone, setShowDone] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const got = (i: ShareInfo) => {
    setInfo(i);
    if (i.url) {
      setShowTimes(i.showTimes ?? true);
      setShowDone(i.showDone ?? true);
    }
  };
  useEffect(() => {
    api.share().then(got).catch((e) => setError((e as Error).message));
  }, []);

  const run = async (fn: () => Promise<ShareInfo | void>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      got(r ?? { url: null });
      return r ?? null;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const i = info?.url ? info : await run(() => api.createShare({ showTimes, showDone }));
    if (!i?.url) return;
    const url = view ? `${i.url}#${viewHash(view)}` : i.url;
    if (SHARE_SHEET) {
      await navigator.share({ title: `${RACE_NAME} training`, url }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const option = (on: boolean, set: (v: boolean) => void, key: 'showTimes' | 'showDone', label: string) => (
    <label className="share-opt">
      {label}
      <input type="checkbox" {...{ switch: '' }} checked={on} disabled={busy} onChange={(e) => { set(e.target.checked); if (info?.url) run(() => api.updateShare({ [key]: e.target.checked })); }} />
    </label>
  );

  if (!info) return <p className="hint">{error ?? 'Loading…'}</p>;
  return (
    <div className="share">
      <div className="share-options">
        {option(showTimes, setShowTimes, 'showTimes', 'Times of day')}
        {option(showDone, setShowDone, 'showDone', "What I've done")}
      </div>
      <div className="row share-actions">
        <button className="share-main" disabled={busy} onClick={share}><Icon d={copied ? CHECK : SHARE} />{copied ? 'Copied' : SHARE_SHEET ? 'Share' : 'Copy link'}</button>
        {info.url && (
          <>
            <button className="secondary icon-only" onClick={() => window.open(view ? `${info.url}#${viewHash(view)}` : info.url!, '_blank', 'noopener')} aria-label="Open" title="Open"><Icon d={OPEN} /></button>
            <button className="secondary icon-only" disabled={busy} onClick={() => window.confirm('Stop sharing? The link stops working.') && run(() => api.stopShare())} aria-label="Stop sharing" title="Stop sharing"><Icon d={TRASH} /></button>
          </>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** Settings card for the share link. */
export function ShareCard() {
  return (
    <section className="card">
      <h2>Share your plan</h2>
      <ShareControls />
    </section>
  );
}
