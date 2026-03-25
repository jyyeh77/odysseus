// ============================================================
// Odysseus Dashboard — Project Routes
// ============================================================

import express from 'express';
import type { StateStore } from '../../../store/state-store.js';

export function projectRoutes(store: StateStore): express.Router {
  const router = express.Router();

  // List all projects
  router.get('/api/projects', (_req, res) => {
    const projects = store.listProjects();
    res.json(projects);
  });

  // Get a single project
  router.get('/api/projects/:id', (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json(project);
  });

  // Get milestones for a project
  router.get('/api/projects/:id/milestones', (req, res) => {
    const milestones = store.getMilestonesByProject(req.params.id);
    res.json(milestones);
  });

  // Get project timeline
  router.get('/api/projects/:id/timeline', (req, res) => {
    const timeline = store.getProjectTimeline(req.params.id);
    res.json(timeline);
  });

  // Get test trends for a project
  router.get('/api/projects/:id/test-trends', (req, res) => {
    const trends = store.getTestTrends(req.params.id);
    res.json(trends);
  });

  return router;
}
