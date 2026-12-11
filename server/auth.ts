// Sign-in for the hosted dashboard: passkeys (see passkeys.ts), one-time sign-in links, and an optional password fallback.
// - Hosted on Vercel: every /api route needs a session, except sign-in, the cron job, the calendar feed
//   the Hevy webhook and the read-only share link.
// - On your Mac: open unless DASHBOARD_PASSWORD is set.
// The session cookie is "<expiry>.<HMAC-SHA256(expiry)>" signed with AUTH_SECRET.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getJSON, setJSON } from './kv.ts';

const COOKIE = 'im_session';
const MAX_AGE_DAYS = 60;

const password = () => process.env.DASHBOARD_PASSWORD ?? '';
const secret = () => process.env.AUTH_SECRET || password() || 'local-dev';
export const hosted = () => Boolean(process.env.VERCEL);

function sign(value: string): string {
  return createHmac('sha256', secret()).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function isSignedIn(req: Request): boolean {
  const raw = readCookie(req, COOKIE);
  if (!raw) return false;
  const [expiry, mac] = raw.split('.');
  if (!expiry || !mac || Number(expiry) < Date.now()) return false;
  return safeEqual(mac, sign(expiry));
}

/** Sign-in is required when hosted, or locally when a password is set. */
export function authRequired(): boolean {
  return hosted() || password().length > 0;
}

export function passwordEnabled(): boolean {
  return password().length > 0;
}

export function startSession(req: Request, res: Response): void {
  const expiry = String(Date.now() + MAX_AGE_DAYS * 86_400_000);
  const secure = hosted() || req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${COOKIE}=${expiry}.${sign(expiry)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_DAYS * 86400}${secure}`);
}

const OPEN = new Set([
  '/api/session',
  '/api/login',
  '/api/logout',
  '/api/cron/sync', // has its own secret
  '/api/calendar.ics', // has its own token
  '/api/hevy/webhook', // has its own token
  '/api/passkey/login/options',
  '/api/passkey/login/verify',
  '/api/passkey/register/options', // checks the setup token or a session itself
  '/api/passkey/register/verify',
  '/api/signin-link/use', // checks the link's token
]);

/** Guards /api. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  // Mounted at /api, so req.path is relative; compare the full path.
  const path = req.originalUrl.split('?')[0]!;
  // /api/shared/<token>/… is the read-only share link: it checks its own token.
  if (OPEN.has(path) || path.startsWith('/api/shared/')) return next();
  if (!authRequired() || isSignedIn(req)) return next();
  res.status(401).json({ error: 'Please sign in.', login: true });
}

export async function login(req: Request, res: Response): Promise<void> {
  const given = String((req.body as { password?: unknown })?.password ?? '');
  if (!passwordEnabled() || !safeEqual(given, password())) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    res.status(401).json({ error: passwordEnabled() ? 'Wrong password.' : 'Password sign-in is off. Use your passkey.' });
    return;
  }
  startSession(req, res);
  res.json({ ok: true });
}

// One-time sign-in links, for a browser that can't reach your passkeys (the T3 preview, a borrowed laptop).
// Made while signed in; each works once, within 10 minutes. Only a hash of the token is stored.
const LINKS = 'signin-links';
export const LINK_MINUTES = 10;
const hashToken = (t: string) => createHash('sha256').update(t).digest('base64url');

export async function createSigninLink(): Promise<{ token: string; expiresAt: string }> {
  const token = randomBytes(24).toString('base64url');
  const expires = Date.now() + LINK_MINUTES * 60_000;
  const live = ((await getJSON<Array<{ hash: string; expires: number }>>(LINKS)) ?? []).filter((l) => l.expires > Date.now());
  await setJSON(LINKS, [...live, { hash: hashToken(token), expires }]);
  return { token, expiresAt: new Date(expires).toISOString() };
}

export async function useSigninLink(req: Request, res: Response): Promise<void> {
  const token = String((req.body as { token?: unknown })?.token ?? '');
  const links = (await getJSON<Array<{ hash: string; expires: number }>>(LINKS)) ?? [];
  const hash = hashToken(token);
  const match = links.find((l) => safeEqual(l.hash, hash) && l.expires > Date.now());
  await setJSON(LINKS, links.filter((l) => l !== match && l.expires > Date.now()));
  if (!token || !match) {
    await new Promise((r) => setTimeout(r, 600));
    res.status(401).json({ error: 'That sign-in link has expired or was already used. Make a new one on a signed-in device: Settings → Passkeys.' });
    return;
  }
  startSession(req, res);
  res.json({ ok: true });
}

export function logout(_req: Request, res: Response): void {
  res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}

/**
 * The calendar feed is opened by Google Calendar, which can't sign in, so it carries its own secret token:
 * ICS_TOKEN, or one derived from AUTH_SECRET (or the password). None without a real secret.
 */
export function feedToken(): string | null {
  if (process.env.ICS_TOKEN) return process.env.ICS_TOKEN;
  return process.env.AUTH_SECRET || password() ? sign('calendar-feed') : null;
}

export function validFeedToken(token: unknown): boolean {
  const s = feedToken();
  return Boolean(s) && typeof token === 'string' && safeEqual(token, s!);
}

/** Vercel Cron sends "Authorization: Bearer $CRON_SECRET". */
export function validCron(req: Request): boolean {
  const s = process.env.CRON_SECRET;
  return Boolean(s) && safeEqual(req.headers.authorization ?? '', `Bearer ${s}`);
}

/** What Hevy's webhook sends in its Authorization header: derived from AUTH_SECRET, so nothing to store. */
export const hevyWebhookToken = () => sign('hevy-webhook');

export function validHevyWebhook(req: Request): boolean {
  const given = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  return safeEqual(given, hevyWebhookToken());
}
