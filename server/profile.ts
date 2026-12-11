// Whose dashboard this is: the athlete's profile (race, start, hours) and the keys it connects with.
// A new copy has neither and shows the setup screen. The copy set up with environment variables
// (INTERVALS_API_KEY) uses the preset (profiles/preset.ts) until a race is saved here; locally, with
// no keys at all, it's the demo.
//
// Keys are kept in the store (Upstash on Vercel), never sent back to the browser: the browser only
// learns whether each one is set. A key set as an environment variable wins over a saved one.

import { createHash } from 'node:crypto';
import { profileProblem, type Profile } from '../src/shared/profile.ts';
import { PRESET } from '../src/shared/profiles/preset.ts';
import { hosted } from './auth.ts';
import { getJSON, setJSON } from './kv.ts';

export interface Secrets {
  intervalsApiKey?: string;
  athleteId?: string;
  anthropicKey?: string;
}

const PROFILE_KEY = 'profile';
const SECRETS_KEY = 'secrets';

export const loadSecrets = async () => (await getJSON<Secrets>(SECRETS_KEY)) ?? {};

export async function saveSecrets(patch: Secrets): Promise<void> {
  const next: Secrets = { ...(await loadSecrets()), ...patch };
  for (const k of Object.keys(next) as Array<keyof Secrets>) if (!next[k]) delete next[k];
  await setJSON(SECRETS_KEY, next);
}

/** intervals.icu: the server's key, else the saved one. */
export async function intervalsKey(): Promise<{ apiKey: string; athleteId: string } | null> {
  const env = process.env.INTERVALS_API_KEY?.trim();
  if (env) return { apiKey: env, athleteId: process.env.INTERVALS_ATHLETE_ID?.trim() || '0' };
  const s = await loadSecrets();
  return s.intervalsApiKey ? { apiKey: s.intervalsApiKey, athleteId: s.athleteId || '0' } : null;
}

/** Claude, for reading lab reports and meal photos. */
export async function anthropicKey(): Promise<string | null> {
  return process.env.ANTHROPIC_API_KEY?.trim() || (await loadSecrets()).anthropicKey || null;
}

/** The saved profile; without one, the preset for the copy set up with environment variables (and locally), or null: set up first. */
export async function loadProfile(): Promise<Profile | null> {
  const saved = await getJSON<Profile>(PROFILE_KEY);
  if (saved) return saved;
  return process.env.INTERVALS_API_KEY || !hosted() ? PRESET : null;
}

export async function saveProfile(p: Profile): Promise<void> {
  const problem = profileProblem(p);
  if (problem) throw new Error(problem);
  await setJSON(PROFILE_KEY, p);
}

/** A short hash of a profile, so the sync can tell when the plan it's built from changed. */
export const profileHash = (p: Profile) => createHash('sha256').update(JSON.stringify(p)).digest('hex').slice(0, 12);
