// ============================================================
// Odysseus Platform — SQLite State Store
// ============================================================

import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  Project,
  Milestone,
  Gate,
  GateResult,
  Decision,
  HumanDecision,
  Snapshot,
} from '../types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface MilestoneRow {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: string;
  dependsOn: string[];
  runNumber: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export class StateStore {
  private db: InstanceType<typeof Database>;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.runMigrations();
  }

  private runMigrations(): void {
    const migrationPath = join(__dirname, 'migrations', '001_initial.sql');
    const sql = readFileSync(migrationPath, 'utf-8');
    this.db.exec(sql);
  }

  // ─── Projects ───────────────────────────────────────────────

  createProject(params: { name: string; specPath: string; repoPath: string }): string {
    const id = uuidv4();
    const stmt = this.db.prepare(
      `INSERT INTO projects (id, name, spec_path, repo_path) VALUES (?, ?, ?, ?)`
    );
    stmt.run(id, params.name, params.specPath, params.repoPath);
    return id;
  }

  getProject(id: string): Project | null {
    const stmt = this.db.prepare(`SELECT * FROM projects WHERE id = ?`);
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row.id as string,
      name: row.name as string,
      specPath: row.spec_path as string,
      repoPath: row.repo_path as string,
      status: row.status as Project['status'],
      createdAt: new Date(row.created_at as string),
      updatedAt: new Date(row.updated_at as string),
    };
  }

  listProjects(): any[] {
    const stmt = this.db.prepare(`SELECT * FROM projects ORDER BY created_at DESC`);
    return stmt.all() as any[];
  }

  findProjectBySpec(specPath: string): Project | null {
    // Prefer the most recent project that has milestones (i.e., made progress)
    const stmt = this.db.prepare(
      `SELECT p.* FROM projects p
       WHERE p.spec_path = ?
         AND EXISTS (SELECT 1 FROM milestones m WHERE m.project_id = p.id)
       ORDER BY p.created_at DESC LIMIT 1`
    );
    const row = stmt.get(specPath) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row.id as string,
      name: row.name as string,
      specPath: row.spec_path as string,
      repoPath: row.repo_path as string,
      status: row.status as Project['status'],
      createdAt: new Date(row.created_at as string),
      updatedAt: new Date(row.updated_at as string),
    };
  }

  updateProjectStatus(id: string, status: string): void {
    const stmt = this.db.prepare(
      `UPDATE projects SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    );
    stmt.run(status, id);
  }

  // ─── Milestones ─────────────────────────────────────────────

  createMilestones(projectId: string, milestones: Milestone[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO milestones (id, project_id, name, description, status, depends_on)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertMany = this.db.transaction((items: Milestone[]) => {
      for (const m of items) {
        stmt.run(
          m.id,
          projectId,
          m.name,
          m.description || null,
          m.status || 'pending',
          JSON.stringify(m.dependsOn || [])
        );
      }
    });
    insertMany(milestones);
  }

  getMilestone(id: string): MilestoneRow | null {
    const stmt = this.db.prepare(`SELECT * FROM milestones WHERE id = ?`);
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.toMilestoneRow(row);
  }

  getMilestonesByProject(projectId: string): MilestoneRow[] {
    const stmt = this.db.prepare(`SELECT * FROM milestones WHERE project_id = ?`);
    const rows = stmt.all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.toMilestoneRow(r));
  }

  updateMilestoneStatus(id: string, status: string): void {
    const now = new Date().toISOString();
    if (status === 'active') {
      const stmt = this.db.prepare(
        `UPDATE milestones SET status = ?, started_at = COALESCE(started_at, ?) WHERE id = ?`
      );
      stmt.run(status, now, id);
    } else if (status === 'passed' || status === 'failed') {
      const stmt = this.db.prepare(
        `UPDATE milestones SET status = ?, completed_at = ? WHERE id = ?`
      );
      stmt.run(status, now, id);
    } else {
      const stmt = this.db.prepare(`UPDATE milestones SET status = ? WHERE id = ?`);
      stmt.run(status, id);
    }
  }

  updateMilestoneRun(id: string, runNumber: number): void {
    const stmt = this.db.prepare(`UPDATE milestones SET run_number = ? WHERE id = ?`);
    stmt.run(runNumber, id);
  }

  getReadyMilestones(projectId: string): MilestoneRow[] {
    const allMilestones = this.getMilestonesByProject(projectId);
    const statusMap = new Map<string, string>();
    for (const m of allMilestones) {
      statusMap.set(m.id, m.status);
    }
    return allMilestones.filter((m) => {
      if (m.status !== 'pending') return false;
      if (m.dependsOn.length === 0) return true;
      return m.dependsOn.every((depId) => statusMap.get(depId) === 'passed');
    });
  }

  private toMilestoneRow(row: Record<string, unknown>): MilestoneRow {
    let dependsOn: string[] = [];
    if (row.depends_on) {
      try {
        dependsOn = JSON.parse(row.depends_on as string);
      } catch {
        dependsOn = [];
      }
    }
    return {
      id: row.id as string,
      projectId: row.project_id as string,
      name: row.name as string,
      description: (row.description as string) || null,
      status: row.status as string,
      dependsOn,
      runNumber: row.run_number as number,
      startedAt: (row.started_at as string) || null,
      completedAt: (row.completed_at as string) || null,
      createdAt: row.created_at as string,
    };
  }

  // ─── Gates ──────────────────────────────────────────────────

  createGates(milestoneId: string, gates: Gate[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO gates (id, milestone_id, type, target, command, description)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertMany = this.db.transaction((items: Gate[]) => {
      for (const g of items) {
        stmt.run(
          g.id,
          milestoneId,
          g.type,
          String(g.target),
          g.command || null,
          g.description || null
        );
      }
    });
    insertMany(gates);
  }

  getGatesByMilestone(milestoneId: string): Gate[] {
    const stmt = this.db.prepare(`SELECT * FROM gates WHERE milestone_id = ?`);
    const rows = stmt.all(milestoneId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: row.id as string,
      milestoneId: row.milestone_id as string,
      type: row.type as Gate['type'],
      target: row.target as string,
      command: (row.command as string) || undefined,
      description: row.description as string,
    }));
  }

  // ─── Gate Results ───────────────────────────────────────────

  recordGateResult(result: Omit<GateResult, 'evaluatedAt'>): void {
    const stmt = this.db.prepare(
      `INSERT INTO gate_results (id, gate_id, milestone_id, run_number, passed, actual, target, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    stmt.run(
      result.id,
      result.gateId,
      result.milestoneId,
      result.runNumber,
      result.passed ? 1 : 0,
      String(result.actual),
      String(result.target),
      result.details || null
    );
  }

  getGateResults(milestoneId: string, runNumber: number): any[] {
    const stmt = this.db.prepare(
      `SELECT gr.*, g.type as gate_type, g.command as gate_command
       FROM gate_results gr
       JOIN gates g ON gr.gate_id = g.id
       WHERE gr.milestone_id = ? AND gr.run_number = ?`
    );
    return stmt.all(milestoneId, runNumber) as any[];
  }

  // ─── Tasks ──────────────────────────────────────────────────

  createTask(params: {
    id: string;
    milestoneId: string;
    description: string;
    files?: string[];
    context?: string[];
  }): void {
    const stmt = this.db.prepare(
      `INSERT INTO tasks (id, milestone_id, description, files, context)
       VALUES (?, ?, ?, ?, ?)`
    );
    stmt.run(
      params.id,
      params.milestoneId,
      params.description,
      params.files ? JSON.stringify(params.files) : null,
      params.context ? JSON.stringify(params.context) : null
    );
  }

  updateTaskStatus(id: string, status: string): void {
    const now = new Date().toISOString();
    if (status === 'running') {
      const stmt = this.db.prepare(
        `UPDATE tasks SET status = ?, started_at = ? WHERE id = ?`
      );
      stmt.run(status, now, id);
    } else {
      const stmt = this.db.prepare(`UPDATE tasks SET status = ? WHERE id = ?`);
      stmt.run(status, id);
    }
  }

  updateTaskResult(
    id: string,
    result: {
      output: string;
      filesModified: string[];
      llmConfidence: number;
      durationMs: number;
      status: string;
    }
  ): void {
    const stmt = this.db.prepare(
      `UPDATE tasks
       SET output = ?, files_modified = ?, llm_confidence = ?, duration_ms = ?,
           status = ?, completed_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    );
    stmt.run(
      result.output,
      JSON.stringify(result.filesModified),
      result.llmConfidence,
      result.durationMs,
      result.status,
      id
    );
  }

  // ─── Decisions ──────────────────────────────────────────────

  recordDecision(decision: Omit<Decision, 'timestamp'>): void {
    const stmt = this.db.prepare(
      `INSERT INTO decisions (id, project_id, milestone_id, task_id, type, summary,
         reasoning, alternatives, evidence, confidence, model, parent_decision_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    stmt.run(
      decision.id,
      decision.projectId,
      decision.milestoneId,
      decision.taskId || null,
      decision.type,
      decision.summary,
      decision.reasoning || null,
      JSON.stringify(decision.alternatives || []),
      JSON.stringify(decision.evidence || []),
      decision.confidence,
      decision.model || null,
      decision.parentDecisionId || null
    );
  }

  getDecisionChain(milestoneId: string): any[] {
    const stmt = this.db.prepare(
      `SELECT * FROM decisions WHERE milestone_id = ? ORDER BY created_at ASC`
    );
    return stmt.all(milestoneId) as any[];
  }

  // ─── Human Decisions ────────────────────────────────────────

  createHumanDecision(
    hd: Omit<HumanDecision, 'status' | 'resolvedAt' | 'resolvedBy' | 'resolution'>
  ): void {
    const stmt = this.db.prepare(
      `INSERT INTO human_decisions (id, decision_id, escalation_rule, question, options, context)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    stmt.run(
      hd.id,
      hd.decisionId,
      hd.escalationRule,
      hd.question,
      JSON.stringify(hd.options || []),
      hd.context || null
    );
  }

  getPendingHumanDecisions(): any[] {
    const stmt = this.db.prepare(
      `SELECT * FROM human_decisions WHERE status = 'pending' ORDER BY created_at ASC`
    );
    return stmt.all() as any[];
  }

  resolveHumanDecision(id: string, resolution: string, resolvedBy: string): void {
    const stmt = this.db.prepare(
      `UPDATE human_decisions
       SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    );
    stmt.run(resolution, resolvedBy, id);
  }

  // ─── Snapshots ──────────────────────────────────────────────

  saveSnapshot(snapshot: Omit<Snapshot, 'capturedAt'>): void {
    const stmt = this.db.prepare(
      `INSERT INTO snapshots (id, gate_result_id, phase, type, data)
       VALUES (?, ?, ?, ?, ?)`
    );
    stmt.run(
      snapshot.id,
      snapshot.gateResultId,
      snapshot.phase,
      snapshot.type,
      JSON.stringify(snapshot.data)
    );
  }

  getSnapshots(gateResultId: string): any[] {
    const stmt = this.db.prepare(
      `SELECT * FROM snapshots WHERE gate_result_id = ? ORDER BY captured_at ASC`
    );
    return stmt.all(gateResultId) as any[];
  }

  // ─── Analytics / Timeline ───────────────────────────────────

  getProjectTimeline(projectId: string): any[] {
    const stmt = this.db.prepare(
      `SELECT m.id as milestone_id, m.name as milestone_name, m.status as milestone_status,
              m.run_number, m.started_at as milestone_started, m.completed_at as milestone_completed,
              gr.id as gate_result_id, gr.gate_id, gr.passed, gr.actual, gr.target,
              gr.run_number as result_run_number, gr.evaluated_at,
              g.type as gate_type, g.description as gate_description
       FROM milestones m
       LEFT JOIN gate_results gr ON gr.milestone_id = m.id
       LEFT JOIN gates g ON gr.gate_id = g.id
       WHERE m.project_id = ?
       ORDER BY m.created_at ASC, gr.evaluated_at ASC`
    );
    return stmt.all(projectId) as any[];
  }

  getTestTrends(projectId: string): any[] {
    const stmt = this.db.prepare(
      `SELECT gr.id, gr.gate_id, gr.milestone_id, gr.run_number, gr.passed,
              gr.actual, gr.target, gr.evaluated_at,
              g.type as gate_type, g.description as gate_description,
              m.name as milestone_name
       FROM gate_results gr
       JOIN gates g ON gr.gate_id = g.id
       JOIN milestones m ON gr.milestone_id = m.id
       WHERE m.project_id = ?
       ORDER BY gr.evaluated_at ASC`
    );
    return stmt.all(projectId) as any[];
  }
}
