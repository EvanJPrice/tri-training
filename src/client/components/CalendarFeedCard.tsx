import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** Subscribe link for Google Calendar (or Apple Calendar / Outlook). */
export function CalendarFeedCard() {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api.calendarFeed().then((r) => setUrl(r.url)).catch(() => setUrl(null));
  }, []);

  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className="card">
      <h2>Google Calendar</h2>
      {url === undefined ? (
        <p className="hint">Loading…</p>
      ) : url === null ? (
        <p className="hint">The calendar feed is off. Set <code>ICS_TOKEN</code> to a long random string to turn it on.</p>
      ) : (
        <>
          <div className="row feed-row">
            <input className="feed-url" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Calendar feed link" />
            <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </>
      )}
    </section>
  );
}
