// ============================================================
// Odysseus Platform — Shared Type Definitions
// ============================================================

// --- Model Tiers ---

export type ModelTier = "opus" | "sonnet" | "haiku";

// --- Spec & Milestones ---

export interface Spec {
  project: string;
  repo: string;
  milestones: Milestone[];
  raw: string;
}

export interface Milestone {
  id: string;
  name: string;
  description: string;
  dependsOn: string[];
  gates: Gate[];
  tasks: Task[];
  status: MilestoneStatus;
}

export type MilestoneStatus =
  | "pending"
  | "active"
  | "passed"
  | "failed"
  | "blocked"
  | "escalated";

export interface Gate {
  id: string;
  milestoneId: string;
  type: GateType;
  target: number | string;
  command?: string;
  description: string;
}

export type GateType = "test" | "coverage" | "benchmark" | "review" | "custom";

export interface Task {
  description: string;
  files: string[];
  context: string[];
}

// --- Gate Evaluation ---

export interface GateResult {
  id: string;
  gateId: string;
  milestoneId: string;
  runNumber: number;
  passed: boolean;
  actual: number | string;
  target: number | string;
  beforeSnapshot?: Snapshot;
  afterSnapshot?: Snapshot;
  details: string;
  evaluatedAt: Date;
}

export interface Snapshot {
  id: string;
  gateResultId: string;
  type: "test" | "coverage" | "benchmark" | "files";
  phase: "before" | "after";
  data: Record<string, unknown>;
  capturedAt: Date;
}

// --- Worker ---

export interface WorkerConfig {
  claudeCodeCmd: string;
  maxCallsPerHour: number;
  timeoutMinutes: number;
  workingDirectory: string;
  allowedTools: string[];
}

export interface WorkerTask {
  id: string;
  milestoneId: string;
  description: string;
  files: string[];
  context: string[];
  prompt: string;
}

export interface WorkerResult {
  taskId: string;
  status: "success" | "failure" | "timeout" | "error";
  output: string;
  filesModified: string[];
  duration: number;
  llmConfidence: number;
}

// --- LLM Router ---

export interface RoutingDecision {
  taskCategory: string;
  selectedModel: ModelTier;
  reason: string;
  confidence: number;
  fallbackChain: ModelTier[];
}

export interface LLMRouterConfig {
  opusModel: string;
  sonnetModel: string;
  haikuModel: string;
  maxRetries: number;
  timeoutMs: number;
}

export interface LLMResponse {
  content: string;
  model: ModelTier;
  tokensUsed: number;
  confidence: number;
}

// --- Decisions ---

export interface Decision {
  id: string;
  projectId: string;
  milestoneId: string;
  taskId?: string;
  type: DecisionType;
  summary: string;
  reasoning: string;
  alternatives: Alternative[];
  evidence: Evidence[];
  confidence: number;
  model: ModelTier;
  timestamp: Date;
  parentDecisionId?: string;
}

export type DecisionType =
  | "plan"
  | "implement"
  | "evaluate"
  | "escalate"
  | "route"
  | "retry";

export interface Alternative {
  description: string;
  reasonRejected: string;
}

export interface Evidence {
  type:
    | "test_result"
    | "code_analysis"
    | "gate_result"
    | "prior_attempt"
    | "spec_reference";
  summary: string;
  data: Record<string, unknown>;
}

export interface HumanDecision {
  id: string;
  decisionId: string;
  escalationRule: string;
  question: string;
  options: string[];
  context: string;
  status: "pending" | "resolved";
  resolution?: string;
  resolvedAt?: Date;
  resolvedBy?: string;
}

// --- Escalation ---

export interface EscalationRule {
  id: string;
  name: string;
  check: (context: EscalationContext) => boolean;
  priority: number;
}

export interface EscalationContext {
  milestone: Milestone;
  gate?: Gate;
  gateResult?: GateResult;
  attempt: number;
  consecutiveSameErrors: number;
  filesModified: string[];
  llmConfidence: number;
  requiresExternalAccess: boolean;
}

// --- Orchestrator ---

export interface OrchestratorConfig {
  maxRetriesPerMilestone: number;
  maxRetriesPerGate: number;
  parallelMilestones: boolean;
  dryRun: boolean;
}

export interface MilestoneRun {
  milestoneId: string;
  runNumber: number;
  phase: MilestonePhase;
  startedAt: Date;
  completedAt?: Date;
  result?: "passed" | "failed" | "escalated";
}

export type MilestonePhase =
  | "planning"
  | "implementing"
  | "testing"
  | "evaluating"
  | "gate_check";

export interface ProjectResult {
  projectId: string;
  status: "completed" | "failed" | "escalated";
  milestoneResults: MilestoneResult[];
  totalDuration: number;
}

export interface MilestoneResult {
  milestoneId: string;
  status: MilestoneStatus;
  runs: number;
  gateResults: GateResult[];
  duration: number;
}

// --- Project (DB model) ---

export interface Project {
  id: string;
  name: string;
  specPath: string;
  repoPath: string;
  status: "active" | "paused" | "completed" | "failed";
  createdAt: Date;
  updatedAt: Date;
}

// --- WebSocket Events ---

export interface WSEvent {
  type:
    | "milestone_updated"
    | "gate_evaluated"
    | "decision_logged"
    | "human_decision_created"
    | "human_decision_resolved"
    | "task_updated";
  payload: Record<string, unknown>;
  timestamp: Date;
}
