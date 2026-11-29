/**
 * Entrée serverless (Vercel) : toute requête /api/* est traitée par l'app Express.
 * La base SQLite vit dans /tmp (éphémère) : activez le miroir Google Sheets
 * (TADBIR_SHEETS_URL + TADBIR_SHEETS_TOKEN + TADBIR_SHEETS_MIRROR=1) pour une
 * persistance réelle dans la feuille.
 */
import { createApp } from '../server/app.ts';

const { app } = createApp();

export default app;
