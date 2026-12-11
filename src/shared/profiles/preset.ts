// No preset: a new copy asks for its race on the setup screen. SAMPLE is drawn before a profile loads
// and in demo mode: a 70.3 about six months out.

import { addDays, todayLocal } from '../dates.ts';
import { nextMonday, type Profile } from '../profile.ts';

const start = nextMonday(todayLocal(new Date(), 'UTC'));

export const PRESET: Profile | null = null;
export const SAMPLE: Profile = {
  race: { name: 'IRONMAN 70.3', date: addDays(start, 25 * 7 + 6), distance: 'half' },
  start,
  hours: { start: 5, peak: 10 },
  timeZone: 'UTC',
};
