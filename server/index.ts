import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './db.ts';
import { createApp } from './app.ts';
import { bootMirror, startMirrorLoop } from './mirror.ts';

const rawPort = Number.parseInt(process.env.PORT ?? '', 10);
const PORT = Number.isFinite(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 8787;
const HOST = process.env.HOST?.trim() || '127.0.0.1';
const API_ONLY = process.env.TADBIR_NO_VITE === '1';

const { app, seedResult } = createApp();

async function start() {
  if (API_ONLY) {
    app.use((_req, res) => res.status(404).json({ error: 'Interface non servie (mode API).' }));
  } else {
    const dist = resolve(ROOT, 'dist');
    const production = process.env.NODE_ENV === 'production' && existsSync(resolve(dist, 'index.html'));
    if (production) {
      app.use(express.static(dist, { index: false, maxAge: '1h' }));
      app.use((req, res, next) => {
        if (req.method !== 'GET') return next();
        res.sendFile(resolve(dist, 'index.html'));
      });
    } else {
      const { createServer } = await import('vite');
      const vite = await createServer({
        root: ROOT,
        appType: 'spa',
        server: { middlewareMode: true },
      });
      app.use(vite.middlewares);
    }
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[tadbir] serveur prêt sur http://${HOST}:${PORT}`);
    if (seedResult.seeded) {
      console.log('[tadbir] comptes créés (mot de passe : tadbir123) — base métier vide');
    }
  });

  startMirrorLoop();
  void bootMirror();

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('[tadbir] démarrage impossible :', error);
  process.exit(1);
});
