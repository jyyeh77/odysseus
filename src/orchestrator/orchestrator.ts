import { v4 as uuidv4 } from "uuid";
import type {
  OrchestratorConfig,
  Spec,
  Milestone,
  MilestoneResult,
  MilestonePhase,
  ProjectResult,
  GateResult,
  EscalationContext,
  WorkerTask,
  WSEvent,
} from "../types/index.js";
import type { StateStore } from "../store/state-store.js";
import type { SpecParser } from "../parser/spec-parser.js";
import type { GateEvaluator } from "../gates/gate-evaluator.js";
import type { LLMRouter } from "../router/llm-router.js";
import type { WorkerAgent } from "../worker/worker-agent.js";
import type { DecisionLogger } from "../logger/decision-logger.js";
import { PromptBuilder } from "../worker/prompt-builder.js";
import { checkEscalation } from "./escalation.js";
import { getNextPhase } from "./state-machine.js";

const DEFAULT_CONFIG: OrchestratorConfig = {
  maxRetriesPerMilestone: 3,
  maxRetriesPerGate: 2,
  parallelMilestones: false,
  dryRun: false,
};

export class Orchestrator {
  private config: OrchestratorConfig;
  private promptBuilder: PromptBuilder;
  private eventListeners: Array<(event: WSEvent) => void> = [];
  private repoPath: string = "";

  constructor(
    config: Partial<OrchestratorConfig>,
    private store: StateStore,
    private parser: SpecParser,
    private evaluator: GateEvaluator,
    private router: LLMRouter,
    private worker: WorkerAgent,
    private logger: DecisionLogger,
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.promptBuilder = new PromptBuilder();
  }

  onEvent(listener: (event: WSEvent) => void): void {
    this.eventListeners.push(listener);
  }

  private emit(type: WSEvent["type"], payload: Record<string, unknown>): void {
    const event: WSEvent = { type, payload, timestamp: new Date() };
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch {
        // don't let listener errors break orchestration
      }
    }
  }

  async run(specPath: string): Promise<ProjectResult> {
    const startTime = Date.now();

    // 1. Parse spec
    const spec = await this.parser.parse(specPath);

    // Resolve repo path (expand ~ to home dir)
    this.repoPath = spec.repo.replace(/^~/, process.env.HOME || "~");

    // 2. Resume existing project or create new one
    let projectId: string;
    const existing = this.store.findProjectBySpec(specPath);

    if (existing) {
      // Resume: reuse the existing project and its milestones from the DB
      projectId = existing.id;
      this.store.updateProjectStatus(projectId, "active");

      const dbMilestones = this.store.getMilestonesByProject(projectId);

      // Rebuild spec.milestones from DB state so IDs are stable across runs
      // (LLM extractor may produce different IDs on re-parse)
      const dbGatesMap = new Map<string, typeof spec.milestones[0]["gates"]>();
      const dbTasksMap = new Map<string, typeof spec.milestones[0]["tasks"]>();

      // Try to match DB milestones to spec milestones by name for task/gate info
      const specByName = new Map(spec.milestones.map((m) => [m.name, m]));

      spec.milestones = dbMilestones.map((dbm) => {
        const specMatch = specByName.get(dbm.name);
        return {
          id: dbm.id,
          name: dbm.name,
          description: dbm.description || "",
          dependsOn: dbm.dependsOn,
          gates: specMatch?.gates ?? this.store.getGatesByMilestone(dbm.id),
          tasks: specMatch?.tasks ?? [],
          status: dbm.status === "passed" ? "passed" as const : "pending" as const,
        };
      });

      // Reset non-passed milestones in DB
      const passedCount = dbMilestones.filter((m) => m.status === "passed").length;
      for (const dbm of dbMilestones) {
        if (dbm.status !== "passed" && dbm.status !== "pending") {
          this.store.updateMilestoneStatus(dbm.id, "pending");
        }
      }

      this.emit("milestone_updated", {
        projectId,
        resumed: true,
        passedMilestones: passedCount,
        totalMilestones: dbMilestones.length,
      });
    } else {
      // Fresh run: create project, milestones, gates
      projectId = this.store.createProject({
        name: spec.project,
        specPath,
        repoPath: spec.repo,
      });

      this.store.createMilestones(projectId, spec.milestones);
      for (const milestone of spec.milestones) {
        if (milestone.gates.length > 0) {
          this.store.createGates(milestone.id, milestone.gates);
        }
      }
    }

    // 3. Execute milestones (already-passed milestones are skipped)
    const milestoneResults: MilestoneResult[] = [];

    if (this.config.parallelMilestones) {
      await this.executeParallel(projectId, spec, milestoneResults);
    } else {
      await this.executeSequential(projectId, spec, milestoneResults);
    }

    // 4. Determine final status
    const allPassed = milestoneResults.every((r) => r.status === "passed");
    const anyEscalated = milestoneResults.some(
      (r) => r.status === "escalated",
    );
    const finalStatus = allPassed
      ? "completed"
      : anyEscalated
        ? "escalated"
        : "failed";

    this.store.updateProjectStatus(projectId, finalStatus);

    return {
      projectId,
      status: finalStatus,
      milestoneResults,
      totalDuration: Date.now() - startTime,
    };
  }

  private async executeSequential(
    projectId: string,
    spec: Spec,
    results: MilestoneResult[],
  ): Promise<void> {
    const completed = new Set<string>();
    const milestoneMap = new Map(spec.milestones.map((m) => [m.id, m]));
    const remaining = new Set<string>();

    // Seed completed set with already-passed milestones, only queue the rest
    for (const m of spec.milestones) {
      if (m.status === "passed") {
        completed.add(m.id);
        results.push({
          milestoneId: m.id,
          status: "passed",
          runs: 0,
          gateResults: [],
          duration: 0,
        });
      } else {
        remaining.add(m.id);
      }
    }

    while (remaining.size > 0) {
      // Find next milestone whose dependencies are all completed
      let next: Milestone | null = null;
      for (const id of remaining) {
        const m = milestoneMap.get(id)!;
        if (m.dependsOn.every((dep) => completed.has(dep))) {
          next = m;
          break;
        }
      }

      if (!next) {
        // All remaining milestones have unmet dependencies — blocked
        for (const id of remaining) {
          this.store.updateMilestoneStatus(id, "blocked");
          results.push({
            milestoneId: id,
            status: "blocked",
            runs: 0,
            gateResults: [],
            duration: 0,
          });
        }
        break;
      }

      const result = await this.executeMilestone(next, projectId);
      results.push(result);
      remaining.delete(next.id);

      if (result.status === "passed") {
        completed.add(next.id);
      } else {
        // If a milestone fails, block all dependents
        for (const id of remaining) {
          const m = milestoneMap.get(id)!;
          if (m.dependsOn.includes(next.id)) {
            this.store.updateMilestoneStatus(id, "blocked");
          }
        }
        // Continue with other independent milestones
      }
    }
  }

  private async executeParallel(
    projectId: string,
    spec: Spec,
    results: MilestoneResult[],
  ): Promise<void> {
    const completed = new Set<string>();
    const milestoneMap = new Map(spec.milestones.map((m) => [m.id, m]));
    const remaining = new Set<string>();

    for (const m of spec.milestones) {
      if (m.status === "passed") {
        completed.add(m.id);
        results.push({ milestoneId: m.id, status: "passed", runs: 0, gateResults: [], duration: 0 });
      } else {
        remaining.add(m.id);
      }
    }

    while (remaining.size > 0) {
      const ready: Milestone[] = [];
      for (const id of remaining) {
        const m = milestoneMap.get(id)!;
        if (m.dependsOn.every((dep) => completed.has(dep))) {
          ready.push(m);
        }
      }

      if (ready.length === 0) {
        for (const id of remaining) {
          this.store.updateMilestoneStatus(id, "blocked");
          results.push({
            milestoneId: id,
            status: "blocked",
            runs: 0,
            gateResults: [],
            duration: 0,
          });
        }
        break;
      }

      const batchResults = await Promise.all(
        ready.map((m) => this.executeMilestone(m, projectId)),
      );

      for (const result of batchResults) {
        results.push(result);
        remaining.delete(result.milestoneId);
        if (result.status === "passed") {
          completed.add(result.milestoneId);
        }
      }
    }
  }

  private async executeMilestone(
    milestone: Milestone,
    projectId: string,
  ): Promise<MilestoneResult> {
    const startTime = Date.now();
    let runNumber = 0;
    let allGateResults: GateResult[] = [];

    this.store.updateMilestoneStatus(milestone.id, "active");
    this.emit("milestone_updated", {
      milestoneId: milestone.id,
      status: "active",
    });

    for (
      let attempt = 0;
      attempt < this.config.maxRetriesPerMilestone;
      attempt++
    ) {
      runNumber = attempt + 1;
      this.store.updateMilestoneRun(milestone.id, runNumber);

      // --- PLANNING ---
      const plan = await this.planPhase(milestone, projectId, runNumber);

      if (this.config.dryRun) {
        this.store.updateMilestoneStatus(milestone.id, "passed");
        return {
          milestoneId: milestone.id,
          status: "passed",
          runs: runNumber,
          gateResults: [],
          duration: Date.now() - startTime,
        };
      }

      // --- IMPLEMENTING ---
      const implementResult = await this.implementPhase(
        milestone,
        projectId,
        plan,
      );

      // Check for broad change escalation
      const escalationCtx: EscalationContext = {
        milestone,
        attempt: runNumber,
        consecutiveSameErrors: 0,
        filesModified: implementResult.filesModified,
        llmConfidence: implementResult.confidence,
        requiresExternalAccess: false,
      };

      const preGateRule = checkEscalation(escalationCtx);
      if (preGateRule && preGateRule.id !== "review-gate") {
        const decision = await this.logger.log({
          projectId,
          milestoneId: milestone.id,
          type: "escalate",
          summary: `Escalation triggered: ${preGateRule.name}`,
          reasoning: `Rule ${preGateRule.id} matched before gate evaluation`,
          alternatives: [],
          evidence: [],
          confidence: escalationCtx.llmConfidence,
          model: "sonnet",
        });

        await this.logger.escalate({
          decision,
          rule: preGateRule,
          question: `Milestone "${milestone.name}" triggered escalation: ${preGateRule.name}. How should we proceed?`,
          options: ["continue", "modify_plan", "abort"],
          context: `Files modified: ${implementResult.filesModified.join(", ")}\nConfidence: ${implementResult.confidence}`,
        });

        // Wait for human decision
        const resolution = await this.waitForHumanDecision(milestone.id);
        if (resolution === "abort") {
          this.store.updateMilestoneStatus(milestone.id, "escalated");
          return {
            milestoneId: milestone.id,
            status: "escalated",
            runs: runNumber,
            gateResults: allGateResults,
            duration: Date.now() - startTime,
          };
        }
      }

      // --- TESTING + EVALUATING ---
      const gateResults = await this.evaluatePhase(milestone, runNumber);
      allGateResults = [...allGateResults, ...gateResults];

      // --- GATE CHECK ---
      const allPassed = gateResults.every((r) => r.passed);

      if (allPassed) {
        this.store.updateMilestoneStatus(milestone.id, "passed");
        this.emit("milestone_updated", {
          milestoneId: milestone.id,
          status: "passed",
        });
        return {
          milestoneId: milestone.id,
          status: "passed",
          runs: runNumber,
          gateResults: allGateResults,
          duration: Date.now() - startTime,
        };
      }

      // Some gates failed — check escalation rules
      const failedGates = gateResults.filter((r) => !r.passed);
      const consecutiveErrors = this.countConsecutiveSameErrors(
        milestone.id,
        failedGates,
      );

      for (const failedResult of failedGates) {
        const gate = milestone.gates.find((g) => g.id === failedResult.gateId);
        const gateEscCtx: EscalationContext = {
          milestone,
          gate,
          gateResult: failedResult,
          attempt: runNumber,
          consecutiveSameErrors: consecutiveErrors,
          filesModified: implementResult.filesModified,
          llmConfidence: implementResult.confidence,
          requiresExternalAccess: false,
        };

        const rule = checkEscalation(gateEscCtx);
        if (rule) {
          const decision = await this.logger.log({
            projectId,
            milestoneId: milestone.id,
            type: "escalate",
            summary: `Gate "${gate?.description}" failed, escalation: ${rule.name}`,
            reasoning: `Gate actual=${failedResult.actual} vs target=${failedResult.target}. Rule ${rule.id} triggered.`,
            alternatives: [
              {
                description: "Retry automatically",
                reasonRejected: `Escalation rule "${rule.name}" requires human input`,
              },
            ],
            evidence: [
              {
                type: "gate_result",
                summary: failedResult.details,
                data: {
                  actual: failedResult.actual,
                  target: failedResult.target,
                },
              },
            ],
            confidence: implementResult.confidence,
            model: "sonnet",
          });

          await this.logger.escalate({
            decision,
            rule,
            question: `Gate "${gate?.description}" failed for milestone "${milestone.name}". ${rule.name}. How should we proceed?`,
            options: ["retry", "skip_gate", "abort"],
            context: `Actual: ${failedResult.actual}\nTarget: ${failedResult.target}\nDetails: ${failedResult.details}\nAttempt: ${runNumber}/${this.config.maxRetriesPerMilestone}`,
          });

          const resolution = await this.waitForHumanDecision(milestone.id);
          if (resolution === "abort") {
            this.store.updateMilestoneStatus(milestone.id, "escalated");
            return {
              milestoneId: milestone.id,
              status: "escalated",
              runs: runNumber,
              gateResults: allGateResults,
              duration: Date.now() - startTime,
            };
          }
          if (resolution === "skip_gate") {
            continue; // skip to next attempt which will re-evaluate
          }
        }
      }

      // Log retry decision
      if (attempt < this.config.maxRetriesPerMilestone - 1) {
        await this.logger.log({
          projectId,
          milestoneId: milestone.id,
          type: "retry",
          summary: `Retrying milestone (attempt ${runNumber + 1}/${this.config.maxRetriesPerMilestone})`,
          reasoning: `${failedGates.length} gate(s) failed, no escalation rules triggered, retries remaining`,
          alternatives: [],
          evidence: failedGates.map((r) => ({
            type: "gate_result" as const,
            summary: r.details,
            data: { actual: r.actual, target: r.target },
          })),
          confidence: 0.8,
          model: "sonnet",
        });
      }
    }

    // Max retries exceeded
    this.store.updateMilestoneStatus(milestone.id, "failed");
    this.emit("milestone_updated", {
      milestoneId: milestone.id,
      status: "failed",
    });

    return {
      milestoneId: milestone.id,
      status: "failed",
      runs: runNumber,
      gateResults: allGateResults,
      duration: Date.now() - startTime,
    };
  }

  private async planPhase(
    milestone: Milestone,
    projectId: string,
    _runNumber: number,
  ): Promise<string> {
    this.emit("milestone_updated", {
      milestoneId: milestone.id,
      phase: "planning",
    });

    const prompt = this.promptBuilder.buildPlanPrompt(
      {
        name: milestone.name,
        description: milestone.description,
        tasks: milestone.tasks,
      },
      `Project: ${projectId}`,
    );

    const response = await this.router.execute("implementation_planning", prompt);

    const decision = await this.logger.log({
      projectId,
      milestoneId: milestone.id,
      type: "plan",
      summary: `Implementation plan for "${milestone.name}"`,
      reasoning: response.content.slice(0, 500),
      alternatives: [],
      evidence: [
        {
          type: "spec_reference",
          summary: milestone.description,
          data: { tasks: milestone.tasks },
        },
      ],
      confidence: response.confidence,
      model: response.model,
    });

    this.emit("decision_logged", { decisionId: decision.id, type: "plan" });

    return response.content;
  }

  private async implementPhase(
    milestone: Milestone,
    projectId: string,
    plan: string,
  ): Promise<{ filesModified: string[]; confidence: number }> {
    this.emit("milestone_updated", {
      milestoneId: milestone.id,
      phase: "implementing",
    });

    const allFilesModified: string[] = [];
    let avgConfidence = 0;

    for (const task of milestone.tasks) {
      const taskId = uuidv4();
      const workerTask: WorkerTask = {
        id: taskId,
        milestoneId: milestone.id,
        description: task.description,
        files: task.files,
        context: task.context,
        prompt: this.promptBuilder.buildImplementationPrompt(
          {
            id: taskId,
            milestoneId: milestone.id,
            description: task.description,
            files: task.files,
            context: task.context,
            prompt: "",
          },
          plan,
        ),
      };

      this.store.createTask({
        id: taskId,
        milestoneId: milestone.id,
        description: task.description,
        files: task.files,
        context: task.context,
      });

      this.emit("task_updated", { taskId, status: "running" });
      this.store.updateTaskStatus(taskId, "running");

      const result = this.repoPath
        ? await this.worker.executeInRepo(workerTask, this.repoPath)
        : await this.worker.execute(workerTask);

      this.store.updateTaskResult(taskId, {
        output: result.output,
        filesModified: result.filesModified,
        llmConfidence: result.llmConfidence,
        durationMs: result.duration,
        status: result.status,
      });

      this.emit("task_updated", { taskId, status: result.status });

      allFilesModified.push(...result.filesModified);
      avgConfidence += result.llmConfidence;

      await this.logger.log({
        projectId,
        milestoneId: milestone.id,
        taskId,
        type: "implement",
        summary: `Implemented: ${task.description.slice(0, 100)}`,
        reasoning: result.output.slice(0, 500),
        alternatives: [],
        evidence: [
          {
            type: "code_analysis",
            summary: `Modified ${result.filesModified.length} files`,
            data: { files: result.filesModified },
          },
        ],
        confidence: result.llmConfidence,
        model: "sonnet",
      });
    }

    return {
      filesModified: [...new Set(allFilesModified)],
      confidence:
        milestone.tasks.length > 0
          ? avgConfidence / milestone.tasks.length
          : 0.8,
    };
  }

  private async evaluatePhase(
    milestone: Milestone,
    runNumber: number,
  ): Promise<GateResult[]> {
    this.emit("milestone_updated", {
      milestoneId: milestone.id,
      phase: "evaluating",
    });

    const results = await this.evaluator.evaluateAll(
      milestone.id,
      milestone.gates,
      runNumber,
    );

    for (const result of results) {
      this.emit("gate_evaluated", {
        gateId: result.gateId,
        milestoneId: milestone.id,
        passed: result.passed,
        actual: result.actual,
        target: result.target,
      });
    }

    return results;
  }

  private countConsecutiveSameErrors(
    milestoneId: string,
    _currentFailures: GateResult[],
  ): number {
    // Check recent gate results for repeated same-error pattern
    // For simplicity, count consecutive failed runs
    try {
      const milestone = this.store.getMilestone(milestoneId);
      if (!milestone) return 0;
      let count = 0;
      for (let run = milestone.runNumber; run > 0; run--) {
        const results = this.store.getGateResults(milestoneId, run);
        const anyFailed = results.some(
          (r: { passed: boolean | number }) => !r.passed,
        );
        if (anyFailed) {
          count++;
        } else {
          break;
        }
      }
      return count;
    } catch {
      return 0;
    }
  }

  private async waitForHumanDecision(
    _milestoneId: string,
  ): Promise<string> {
    // Poll for human decision resolution
    // In production, this would use WebSocket events or similar
    const pollInterval = 5000; // 5 seconds
    const maxWait = 24 * 60 * 60 * 1000; // 24 hours
    const start = Date.now();

    while (Date.now() - start < maxWait) {
      const pending = this.store.getPendingHumanDecisions();
      if (pending.length === 0) {
        return "continue";
      }

      // Check if any have been resolved
      const allResolved = pending.every(
        (d: { status: string }) => d.status === "resolved",
      );
      if (allResolved) {
        const latest = pending[pending.length - 1];
        return latest.resolution || "continue";
      }

      await new Promise((resolve) => setTimeout(resolve, pollInterval));
    }

    return "abort"; // timeout
  }
}
