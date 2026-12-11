import { useState } from 'react';
import { DEPLOY_URL, TEMPLATE_REPO } from '../../shared/template.ts';
import { CHECK, Icon, PLUS, SHARE } from './icons.tsx';
import { SHARE_SHEET } from './ShareCard.tsx';

/** Settings → Plan: send a friend the template (its README sets them up), or start a site of your own for another race. */
export function InviteCard() {
  const [copied, setCopied] = useState(false);
  const invite = async () => {
    if (SHARE_SHEET) {
      await navigator.share({ title: 'Your own training plan', text: 'Build your own triathlon training plan:', url: TEMPLATE_REPO }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(TEMPLATE_REPO);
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
