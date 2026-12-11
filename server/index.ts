// Local server: the API, plus the built dashboard in production (`npm start`, the launchd service).
import 'dotenv/config';
import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { app, describeMode } from './app.ts';

const dist = resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist, { extensions: ['html'] })); // /start → start.html
  // `root` keeps the hidden folder in this project's path (.t3) from tripping send's dotfile check.
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
}

const port = Number(process.env.PORT) || 8787;
app.listen(port, '127.0.0.1', () => {
  console.log(`API on http://127.0.0.1:${port} · ${describeMode()}`);
});
