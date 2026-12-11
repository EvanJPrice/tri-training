// Builds the hosted dashboard with Vercel's Build Output API (.vercel/output):
//   static/            the React app (vite build)
//   functions/api.func the Express API as one Node function (bundled with esbuild)
//   config.json        routes (files → /api → app) and the daily sync cron
// Vercel runs this as the build command (see vercel.json); `vercel deploy --prod` uploads and builds.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const out = '.vercel/output';
execSync('npx vite build', { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/static`, { recursive: true });
cpSync('dist', `${out}/static`, { recursive: true });

const fn = `${out}/functions/api.func`;
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ['server/vercel.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: `${fn}/index.cjs`,
  logLevel: 'warning',
});
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.cjs', launcherType: 'Nodejs', maxDuration: 60 }, null, 2));

writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        { src: '^/start/?$', dest: '/start.html' },
        { handle: 'filesystem' },
        { src: '^/api/(.*)$', dest: '/api?__path=$1' },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
      // 13:30 UTC = 05:30 PST / 06:30 PDT. Vercel Hobby runs crons once a day, within the hour.
      crons: [{ path: '/api/cron/sync', schedule: '30 13 * * *' }],
    },
    null,
    2,
  ),
);
console.log(`Built ${out}`);
