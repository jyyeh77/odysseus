-- Odysseus Platform — Initial Schema
-- Migration 001

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  spec_path TEXT NOT NULL,
  repo_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'failed')),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'passed', 'failed', 'blocked', 'escalated')),
  depends_on TEXT,
  run_number INTEGER DEFAULT 0,
  started_at DATETIME,
  completed_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id);
CREATE INDEX IF NOT EXISTS idx_milestones_status ON milestones(status);

CREATE TABLE IF NOT EXISTS gates (
  id TEXT PRIMARY KEY,
  milestone_id TEXT NOT NULL REFERENCES milestones(id),
  type TEXT NOT NULL CHECK (type IN ('test', 'coverage', 'benchmark', 'review', 'custom')),
  target TEXT NOT NULL,
  command TEXT,
  description TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_gates_milestone ON gates(milestone_id);

CREATE TABLE IF NOT EXISTS gate_results (
  id TEXT PRIMARY KEY,
  gate_id TEXT NOT NULL REFERENCES gates(id),
  milestone_id TEXT NOT NULL REFERENCES milestones(id),
  run_number INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  actual TEXT,
  target TEXT,
  details TEXT,
  evaluated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_gate_results_gate ON gate_results(gate_id);
CREATE INDEX IF NOT EXISTS idx_gate_results_milestone ON gate_results(milestone_id, run_number);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  milestone_id TEXT NOT NULL REFERENCES milestones(id),
  description TEXT NOT NULL,
  files TEXT,
  context TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'success', 'failure', 'timeout', 'error')),
  output TEXT,
  files_modified TEXT,
  llm_confidence REAL,
  duration_ms INTEGER,
  started_at DATETIME,
  completed_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tasks_milestone ON tasks(milestone_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  milestone_id TEXT NOT NULL REFERENCES milestones(id),
  task_id TEXT REFERENCES tasks(id),
  type TEXT NOT NULL CHECK (type IN ('plan', 'implement', 'evaluate', 'escalate', 'route', 'retry')),
  summary TEXT NOT NULL,
  reasoning TEXT,
  alternatives TEXT,
  evidence TEXT,
  confidence REAL,
  model TEXT,
  parent_decision_id TEXT REFERENCES decisions(id),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_decisions_milestone ON decisions(milestone_id);
CREATE INDEX IF NOT EXISTS idx_decisions_type ON decisions(type);

CREATE TABLE IF NOT EXISTS human_decisions (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL REFERENCES decisions(id),
  escalation_rule TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT,
  context TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
  resolution TEXT,
  resolved_by TEXT,
  resolved_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_human_decisions_status ON human_decisions(status);

CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  gate_result_id TEXT NOT NULL REFERENCES gate_results(id),
  phase TEXT NOT NULL CHECK (phase IN ('before', 'after')),
  type TEXT NOT NULL CHECK (type IN ('test', 'coverage', 'benchmark', 'files')),
  data TEXT,
  captured_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_snapshots_gate_result ON snapshots(gate_result_id);
