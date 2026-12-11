// Your edits to planned workouts (see src/shared/edits.ts), stored under one key: data/plan-edits.json
// locally, Upstash Redis when hosted.

import type { PlanEdits } from '../src/shared/types.ts';
import { isEmptyEdit } from '../src/shared/edits.ts';
import { getJSON, setJSON } from './kv.ts';

const KEY = 'plan-edits';

export async function loadEdits(): Promise<PlanEdits> {
  return (await getJSON<PlanEdits>(KEY)) ?? {};
}

export async function saveEdits(edits: PlanEdits): Promise<void> {
  const clean: PlanEdits = {};
  for (const [uid, e] of Object.entries(edits)) if (!isEmptyEdit(e)) clean[uid] = e;
  await setJSON(KEY, clean);
}
