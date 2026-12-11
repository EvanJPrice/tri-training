// The home-screen app on iPhone resumes from memory rather than reloading, so it can keep running an old version for
// days. When it comes back after a while, check whether a newer version is live and, if so, reload into it.
const AWAY = 10 * 60_000; // not after a quick trip to another app (say, to pick a lab report), so nothing typed is lost

const running = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');

async function reloadIfUpdated() {
  const mine = running();
  if (!mine) return;
  try {
    const html = await (await fetch('/?latest', { cache: 'no-store' })).text();
    const live = /\/assets\/index-[\w-]+\.js/.exec(html)?.[0];
    if (live && live !== mine) window.location.reload();
  } catch {
    // No signal: try again next time.
  }
}

export function watchForUpdates() {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > AWAY) void reloadIfUpdated();
  });
}
