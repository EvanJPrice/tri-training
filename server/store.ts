// Test results and settings: data/athlete.json locally, Upstash Redis on Vercel (see kv.ts).

import { randomUUID } from 'node:crypto';
import type { AthleteSettings, NewTestResult, TestResult, Trip } from '../src/shared/types.ts';
import { getJSON, setJSON } from './kv.ts';
import { DEFAULT_SCHEDULE } from '../src/shared/schedule.ts';

export interface AthleteData {
  tests: TestResult[];
  settings: AthleteSettings;
  /** Recordings whose automatically saved test you deleted: they aren't read again. */
  dismissed?: string[];
}

const DEFAULTS: AthleteData = { tests: [], settings: { bikeTarget: 'hr', schedule: DEFAULT_SCHEDULE } };
const KEY = 'athlete';

export class Store {
  async load(): Promise<AthleteData> {
    const raw = await getJSON<Partial<AthleteData>>(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    return { tests: raw.tests ?? [], dismissed: raw.dismissed ?? [], settings: { ...DEFAULTS.settings, ...raw.settings, schedule: { ...DEFAULT_SCHEDULE, ...raw.settings?.schedule } } };
  }

  private async save(data: AthleteData): Promise<void> {
    await setJSON(KEY, data);
  }
  /** Saves a result; with `replace`, it takes the place of that one (e.g. corrected numbers). */
  async addTest(test: NewTestResult, replace?: string): Promise<TestResult> {
    const data = await this.load();
    const saved = { ...test, id: randomUUID() } as TestResult;
    data.tests = [...data.tests.filter((t) => t.id !== replace), saved];
    await this.save(data);
    return saved;
  }

  /**
   * Saves a result read from a recording, unless one for that test (same kind and day) or from that recording is
   * already there: checked against what's stored now, as two reads of the same recording can overlap (the daily sync
   * and opening the dashboard). Null when it was already saved.
   */
  async addTestOnce(test: NewTestResult & { activityId: string }): Promise<TestResult | null> {
    const data = await this.load();
    if (data.tests.some((t) => t.kind === test.kind && (t.date === test.date || t.activityId === test.activityId))) return null;
    if (data.dismissed?.includes(test.activityId)) return null;
    const saved = { ...test, id: randomUUID() } as TestResult;
    data.tests = [...data.tests, saved];
    await this.save(data);
    return saved;
  }

  /** Deletes a result. One read from a recording isn't read from it again. */
  async deleteTest(id: string): Promise<TestResult | null> {
    const data = await this.load();
    const gone = data.tests.find((t) => t.id === id);
    if (!gone) return null;
    data.tests = data.tests.filter((t) => t.id !== id);
    if (gone.activityId) data.dismissed = [...new Set([...(data.dismissed ?? []), gone.activityId])];
    await this.save(data);
    return gone;
  }

  /** Your trips, earliest first. */
  async trips(): Promise<Trip[]> {
    return [...((await this.load()).settings.trips ?? [])].sort((a, b) => a.from.localeCompare(b.from));
  }

  async updateSettings(patch: Partial<AthleteSettings>): Promise<AthleteSettings> {
    const data = await this.load();
    data.settings = { ...data.settings, ...patch };
    await this.save(data);
    return data.settings;
  }
}
