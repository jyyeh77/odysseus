// ============================================================
// Odysseus Dashboard — Milestone Routes
// ============================================================

import express from 'express';
import type { StateStore } from '../../../store/state-store.js';

export function milestoneRoutes(store: StateStore): express.Router {
  const router = express.Router();

  // Get a single milestone
  router.get('/api/milestones/:id', (req, res) => {
    const milestone = store.getMilestone(req.params.id);
    if (!milestone) {
      res.status(404).json({ error: 'Milestone not found' });
      return;
    }
    res.json(milestone);
  });

  // Get gates and their results for a milestone
  router.get('/api/milestones/:id/gates', (req, res) => {
    const milestone = store.getMilestone(req.params.id);
    if (!milestone) {
      res.status(404).json({ error: 'Milestone not found' });
      return;
    }
    const gates = store.getGatesByMilestone(req.params.id);
    const results = store.getGateResults(req.params.id, milestone.runNumber);
    res.json({ gates, results });
  });

  // Get decision chain for a milestone
  router.get('/api/milestones/:id/decisions', (req, res) => {
    const decisions = store.getDecisionChain(req.params.id);
    res.json(decisions);
  });

  return router;
}
