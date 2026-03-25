// ============================================================
// Odysseus Dashboard — Server Entry Point
// ============================================================

import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StateStore } from '../../store/state-store.js';
import { projectRoutes } from './routes/projects.js';
import { milestoneRoutes } from './routes/milestones.js';
import { decisionRoutes } from './routes/decisions.js';
import { WebSocketHandler } from './ws/handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function createDashboardServer(store: StateStore) {
  const app = express();

  // ─── Middleware ──────────────────────────────────────────────
  app.use(express.json());

  // CORS headers for development
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // ─── API Routes ─────────────────────────────────────────────
  app.use(projectRoutes(store));
  app.use(milestoneRoutes(store));
  app.use(decisionRoutes(store));

  // ─── Static Files (built React app) ─────────────────────────
  const publicPath = join(__dirname, '..', 'public');
  app.use(express.static(publicPath));

  // ─── HTTP + WebSocket Server ────────────────────────────────
  const server = createServer(app);

  const wss = new WebSocketServer({ server, path: '/ws' });
  const wsHandler = new WebSocketHandler(store);

  wss.on('connection', (ws: WebSocket) => {
    wsHandler.handleConnection(ws);
  });

  // ─── Start Listening ────────────────────────────────────────
  const port = parseInt(process.env.PORT || '3456', 10);
  server.listen(port, () => {
    console.log(`Odysseus dashboard server listening on port ${port}`);
  });

  return { app, server, wsHandler };
}

// ─── Standalone startup ──────────────────────────────────────
// When run directly (not imported), create a store and start the server.
const isMain = process.argv[1] && fileURLToPath(import.meta.url).includes(process.argv[1].replace(/\.ts$/, '.js'));
if (isMain) {
  const { resolve } = await import('node:path');
  const { StateStore } = await import('../../store/state-store.js');
  const dbPath = resolve(process.cwd(), '.odysseus.db');
  const store = new StateStore(dbPath);
  createDashboardServer(store);
}
