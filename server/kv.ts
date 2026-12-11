// Small JSON key-value store. On Vercel (no persistent disk) it uses Upstash Redis over its REST API;
// locally it writes data/<key>.json. Vercel's Upstash integration sets KV_REST_API_URL / KV_REST_API_TOKEN
// (or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const PREFIX = 'ironman:';

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function storageKind(): 'redis' | 'file' {
  return redisConfig() ? 'redis' : 'file';
}

const dataDir = () => process.env.DATA_DIR ?? resolve(process.cwd(), 'data');

export async function getJSON<T>(key: string): Promise<T | null> {
  const redis = redisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/get/${encodeURIComponent(PREFIX + key)}`, { headers: { Authorization: `Bearer ${redis.token}` } });
    if (!res.ok) throw new Error(`Storage read failed (${res.status})`);
    const body = (await res.json()) as { result: string | null };
    return body.result == null ? null : (JSON.parse(body.result) as T);
  }
  try {
    return JSON.parse(await readFile(join(dataDir(), `${key}.json`), 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function setJSON(key: string, value: unknown): Promise<void> {
  const redis = redisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/set/${encodeURIComponent(PREFIX + key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}` },
      body: JSON.stringify(value),
    });
    if (!res.ok) throw new Error(`Storage write failed (${res.status})`);
    return;
  }
  const dir = dataDir();
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${key}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2));
  await rename(`${file}.tmp`, file);
}

export async function deleteKey(key: string): Promise<void> {
  const redis = redisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/del/${encodeURIComponent(PREFIX + key)}`, { method: 'POST', headers: { Authorization: `Bearer ${redis.token}` } });
    if (!res.ok) throw new Error(`Storage delete failed (${res.status})`);
    return;
  }
  await rm(join(dataDir(), `${key}.json`), { force: true });
}
