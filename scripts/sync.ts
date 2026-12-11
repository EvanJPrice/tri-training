// Run by the macOS background job (see scripts/autosync.sh), or by hand: `npm run sync`.
import 'dotenv/config';
import { currentThresholds } from '../src/shared/zones.ts';
import { IntervalsClient } from '../server/intervals.ts';
import { Store } from '../server/store.ts';
import { recordSyncError, syncUpcoming } from '../server/sync.ts';

const apiKey = process.env.INTERVALS_API_KEY?.trim();
const stamp = new Date().toISOString();

try {
  const data = await new Store().load();
  const client = apiKey ? new IntervalsClient(apiKey, process.env.INTERVALS_ATHLETE_ID?.trim() || '0') : null;
  const result = await syncUpcoming(client, currentThresholds(data.tests, data.settings));
  console.log(`[${stamp}] ${result.message}`);
} catch (err) {
  await recordSyncError(err);
  console.error(`[${stamp}] Sync failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
