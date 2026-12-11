// `npm run doctor`: checks every link in the chain, from watch to dashboard, and says what to fix.
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { addDays, todayLocal } from '../src/shared/dates.ts';
import { IntervalsClient, ourId } from '../server/intervals.ts';
import { Store } from '../server/store.ts';
import { loadSyncState } from '../server/sync.ts';

const ok = (m: string) => console.log(`  ✓ ${m}`);
const bad = (m: string, fix: string) => {
  console.log(`  ✗ ${m}\n      → ${fix}`);
  process.exitCode = 1;
};
const info = (m: string) => console.log(`  · ${m}`);

console.log('\nIRONMAN dashboard: setup check\n');
const today = todayLocal();
const key = process.env.INTERVALS_API_KEY?.trim();

if (!existsSync(resolve(process.cwd(), '.env'))) bad('No .env file', 'Run: cp .env.example .env, then paste your intervals.icu API key into it.');
if (!key) {
  bad('No intervals.icu API key', 'intervals.icu → Settings → Developer Settings → API key. Paste it after INTERVALS_API_KEY= in .env.');
} else {
  const client = new IntervalsClient(key, process.env.INTERVALS_ATHLETE_ID?.trim() || '0');
  try {
    const me = await client.athlete();
    ok(`Connected to intervals.icu as ${me.name ?? me.id}`);
    const acts = await client.activities(addDays(today, -14), today);
    if (acts.length) ok(`${acts.length} activities from the last 14 days (latest ${acts[0]!.start_date_local.slice(0, 10)}): Garmin → intervals.icu works`);
    else bad('No activities in the last 14 days', 'intervals.icu → Settings → Connections → Garmin: connect, and turn on downloading activities. Then sync your watch.');
    const well = await client.wellness(addDays(today, -7), today);
    if (well.some((w) => w.restingHR || w.hrv)) ok('Resting HR / HRV arriving from Garmin');
    else info('No resting HR or HRV yet: turn on wellness data in the Garmin connection (optional, powers readiness checks).');
    const events = (await client.events(today, addDays(today, 21))).filter((e) => ourId(e));
    if (events.length) ok(`${events.length} plan workouts on your calendar for the next 3 weeks`);
    else info('No plan workouts on the calendar yet: run `npm run sync` (or they appear once the plan start is within 3 weeks).');
    info('In the Garmin connection on intervals.icu, "Upload planned workouts" must be on for workouts to reach your watch.');
  } catch (err) {
    bad(`Can't reach intervals.icu: ${(err as Error).message}`, 'Check the API key in .env (no quotes or spaces).');
  }
}

const data = await new Store().load();
const kinds = new Set(data.tests.map((t) => t.kind));
if (kinds.has('css') && kinds.has('run-30') && kinds.has('bike-30')) ok('Swim, bike and run tests logged');
else info(`Tests logged: ${[...kinds].join(', ') || 'none'}. Week 1 has all three; until then workouts use generic zone targets.`);

const agent = (label: string) => existsSync(resolve(homedir(), `Library/LaunchAgents/${label}.plist`));
if (agent('com.ironman-california.autosync')) ok('Auto-sync installed (daily 05:30)');
else bad('Auto-sync not installed', 'Run: npm run autosync:install');
if (agent('com.ironman-california.dashboard')) ok('Dashboard runs in the background at http://localhost:8787');
else info('Dashboard runs only while `npm run dev` is open. For always-on: npm run dashboard:install');

const state = await loadSyncState();
if (state.lastRun) (state.ok === false ? bad : (m: string) => ok(m))(`Last sync ${new Date(state.lastRun).toLocaleString()}: ${state.message}`, 'See data/sync.log');
console.log('');
