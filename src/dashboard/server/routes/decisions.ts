// ============================================================
// Odysseus Dashboard — Decision Routes
// ============================================================

import express from 'express';
import type { StateStore } from '../../../store/state-store.js';

export function decisionRoutes(store: StateStore): express.Router {
  const router = express.Router();

  // Get all pending human decisions
  router.get('/api/decisions/pending', (_req, res) => {
    const pending = store.getPendingHumanDecisions();
    res.json(pending);
  });

  // Resolve a human decision
  router.post('/api/decisions/:id/resolve', (req, res) => {
    const { resolution, resolvedBy } = req.body;
    if (!resolution || !resolvedBy) {
      res.status(400).json({ error: 'Missing required fields: resolution, resolvedBy' });
      return;
    }
    store.resolveHumanDecision(req.params.id, resolution, resolvedBy);
    res.json({ success: true });
  });

  return router;
}
