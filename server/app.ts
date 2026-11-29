import express, { type NextFunction, type Request, type Response } from 'express';
import { initSchema, seedBaseData } from './db.ts';
import { attachUser } from './core.ts';
import { api } from './api.ts';
import { sync } from './sync.ts';
import { invitations } from './invite.ts';
import { scheduleMirror } from './mirror.ts';

/**
 * Construit l'application Express complète (API + invitations).
 * L'interface (Vite en développement, dist/ en production) est branchée par
 * server/index.ts, ce qui permet aussi d'exporter l'app comme fonction
 * serverless (Vercel) sans serveur d'écoute.
 */
export function createApp() {
  initSchema();
  const seedResult = seedBaseData();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8mb' }));
  app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '8mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(attachUser);

  // Miroir Google Sheets après chaque écriture réussie (si activé).
  app.use((req, res, next) => {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 400) scheduleMirror();
      });
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'tadbir', time: new Date().toISOString() });
  });

  app.use('/api/sync', sync);
  app.use('/api', invitations);
  app.use('/api', api);

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const message = error instanceof Error ? error.message : 'Erreur interne.';
    console.error('[tadbir] erreur serveur :', message);
    res.status(500).json({ error: `Erreur serveur : ${message}` });
  });

  return { app, seedResult };
}
