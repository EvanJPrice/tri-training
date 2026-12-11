import { useState } from 'react';
import { DEPLOY_URL } from '../../shared/template.ts';
import { CHECK, Icon, PLUS, SHARE } from './icons.tsx';
import { SHARE_SHEET } from './ShareCard.tsx';

/** Settings → Plan: send a friend /start (what this is, and a button for their own copy), or start a site of your own for another race. */
export function InviteCard() {
  const url = `${window.location.origin}/start`;
  const [copied, setCopied] = useState(false);
  const invite = async () => {
    if (SHARE_SHEET) {
      await navigator.share({ title: 'Your own training plan', text: 'Build your own triathlon training plan:', url }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="card">
      <h2>Invite a friend</h2>
      <div className="share"><div className="row share-actions">
        <button className="share-main" onClick={invite}><Icon d={copied ? CHECK : SHARE} />{copied ? 'Copied' : SHARE_SHEET ? 'Invite' : 'Copy link'}</button>
        <button className="secondary icon-only" onClick={() => window.open(DEPLOY_URL, '_blank', 'noopener')} aria-label="New site for another race" title="New site for another race"><Icon d={PLUS} /></button>
      </div></div>
    </section>
  );
}
