// Passkey (WebAuthn) sign-in for the hosted dashboard.
//
// - Keys are stored in KV ("passkeys"); a passkey saved to iCloud Keychain works on your Mac and iPhone.
// - The very first passkey can only be created with the one-time setup link (PASSKEY_SETUP_TOKEN).
//   After that, new passkeys can only be added while signed in.
// - Challenges live in a short-lived signed cookie, so this works on serverless functions.
// - Lost every passkey? Delete the "passkeys" key in Upstash (or set a new PASSKEY_SETUP_TOKEN after
//   deleting them) and use the setup link again.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { Request, Response } from 'express';
import { startSession } from './auth.ts';
import { getJSON, setJSON } from './kv.ts';
import { PROFILE } from '../src/shared/plan.ts';

export interface StoredPasskey {
  id: string; // credential ID, base64url
  publicKey: string; // base64url
  counter: number;
  transports?: string[];
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

const KEY = 'passkeys';
const CHALLENGE_COOKIE = 'im_chal';
const RP_NAME = 'IRONMAN Training';
const USER_ID = new TextEncoder().encode('ironman-athlete'); // single-user app

export async function listPasskeys(): Promise<StoredPasskey[]> {
  return (await getJSON<StoredPasskey[]>(KEY)) ?? [];
}

async function savePasskeys(list: StoredPasskey[]): Promise<void> {
  await setJSON(KEY, list);
}

const secret = () => process.env.AUTH_SECRET || process.env.DASHBOARD_PASSWORD || 'local-dev';
const sign = (v: string) => createHmac('sha256', secret()).update(v).digest('base64url');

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

function setChallenge(req: Request, res: Response, challenge: string): void {
  const expiry = String(Date.now() + 5 * 60_000);
  const value = `${challenge}.${expiry}.${sign(`${challenge}.${expiry}`)}`;
  const secure = process.env.VERCEL || req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${CHALLENGE_COOKIE}=${value}; Path=/api/passkey; HttpOnly; SameSite=Strict; Max-Age=300${secure}`);
}

function takeChallenge(req: Request, res: Response): string | null {
  res.append('Set-Cookie', `${CHALLENGE_COOKIE}=; Path=/api/passkey; HttpOnly; SameSite=Strict; Max-Age=0`);
  const raw = readCookie(req, CHALLENGE_COOKIE);
  if (!raw) return null;
  const [challenge, expiry, mac] = raw.split('.');
  if (!challenge || !expiry || !mac || Number(expiry) < Date.now() || !safeEqual(mac, sign(`${challenge}.${expiry}`))) return null;
  return challenge;
}

/** The site's own domain and origin, e.g. training.example.com and https://training.example.com (localhost in dev). */
function relyingParty(req: Request): { rpID: string; origin: string } {
  return { rpID: req.hostname, origin: `${req.protocol}://${req.get('host')}` };
}

export function validSetupToken(token: unknown): boolean {
  const t = process.env.PASSKEY_SETUP_TOKEN;
  return Boolean(t) && typeof token === 'string' && safeEqual(token, t!);
}

/** Whether a request may create a passkey: signed in, or first-time setup with the setup token. */
async function mayRegister(req: Request, signedIn: boolean): Promise<boolean> {
  if (signedIn) return true;
  const setup = (req.body as { setupToken?: unknown })?.setupToken;
  return (await listPasskeys()).length === 0 && validSetupToken(setup);
}

export async function registerOptions(req: Request, res: Response, signedIn: boolean): Promise<void> {
  if (!(await mayRegister(req, signedIn))) {
    res.status(403).json({ error: 'Use the setup link to create your first passkey, or sign in to add another.' });
    return;
  }
  const { rpID } = relyingParty(req);
  const existing = await listPasskeys();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: PROFILE.name || 'Athlete',
    userDisplayName: PROFILE.name || 'Athlete',
    userID: USER_ID,
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  setChallenge(req, res, options.challenge);
  res.json(options);
}

export async function registerVerify(req: Request, res: Response, signedIn: boolean): Promise<void> {
  if (!(await mayRegister(req, signedIn))) {
    res.status(403).json({ error: 'Not allowed to add a passkey.' });
    return;
  }
  const expectedChallenge = takeChallenge(req, res);
  if (!expectedChallenge) {
    res.status(400).json({ error: 'The passkey request expired. Try again.' });
    return;
  }
  const { rpID, origin } = relyingParty(req);
  const body = req.body as { response: RegistrationResponseJSON; name?: string };
  const result = await verifyRegistrationResponse({ response: body.response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID });
  if (!result.verified || !result.registrationInfo) {
    res.status(400).json({ error: 'Passkey could not be verified.' });
    return;
  }
  const { credential } = result.registrationInfo;
  const list = await listPasskeys();
  list.push({
    id: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports,
    name: (body.name || 'Passkey').slice(0, 60),
    createdAt: new Date().toISOString(),
  });
  await savePasskeys(list);
  startSession(req, res);
  res.json({ ok: true });
}

export async function loginOptions(req: Request, res: Response): Promise<void> {
  const { rpID } = relyingParty(req);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred', allowCredentials: [] });
  setChallenge(req, res, options.challenge);
  res.json(options);
}

export async function loginVerify(req: Request, res: Response): Promise<void> {
  const expectedChallenge = takeChallenge(req, res);
  if (!expectedChallenge) {
    res.status(400).json({ error: 'The sign-in request expired. Try again.' });
    return;
  }
  const response = (req.body as { response: AuthenticationResponseJSON }).response;
  const list = await listPasskeys();
  const stored = list.find((p) => p.id === response?.id);
  if (!stored) {
    await new Promise((r) => setTimeout(r, 400));
    res.status(401).json({ error: 'That passkey isn\'t registered for this site.' });
    return;
  }
  const { rpID, origin } = relyingParty(req);
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: { id: stored.id, publicKey: isoBase64URL.toBuffer(stored.publicKey), counter: stored.counter, transports: stored.transports as never },
  });
  if (!result.verified) {
    res.status(401).json({ error: 'Passkey could not be verified.' });
    return;
  }
  stored.counter = result.authenticationInfo.newCounter;
  stored.lastUsedAt = new Date().toISOString();
  await savePasskeys(list);
  startSession(req, res);
  res.json({ ok: true });
}

export async function removePasskey(id: string): Promise<boolean> {
  const list = await listPasskeys();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  await savePasskeys(next);
  return true;
}

export function newSetupToken(): string {
  return randomBytes(24).toString('base64url');
}
