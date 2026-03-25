#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";
import { resolve } from "node:path";
import { StateStore } from "./store/state-store.js";
import { SpecParser } from "./parser/spec-parser.js";
import { LLMRouter } from "./router/llm-router.js";
import { WorkerAgent } from "./worker/worker-agent.js";
import { DecisionLogger } from "./logger/decision-logger.js";
import { GateEvaluator } from "./gates/gate-evaluator.js";
import { SnapshotCapture } from "./gates/snapshot.js";
import { Orchestrator } from "./orchestrator/orchestrator.js";

const DB_PATH = resolve(process.cwd(), ".odysseus.db");

const program = new Command();

program
  .name("odysseus")
  .description("Spec-driven autonomous development platform")
  .version("0.1.0");

program
  .command("run")
  .description("Ingest a spec and begin autonomous execution")
  .argument("<spec>", "Path to spec file (markdown with optional YAML frontmatter)")
  .option("--max-retries <n>", "Max retries per milestone", "3")
  .option("--parallel", "Execute independent milestones in parallel", false)
  .option("--dry-run", "Parse and plan only, do not execute", false)
  .option("--max-iterations <n>", "Max Ralph loop iterations per task", "5")
  .action(async (specPath: string, options) => {
    const absPath = resolve(specPath);
    console.log(chalk.blue("⟫ Odysseus") + " ingesting spec: " + chalk.cyan(absPath));

    const store = new StateStore(DB_PATH);
    const router = new LLMRouter({
      opusModel: "claude-opus-4-6",
      sonnetModel: "claude-sonnet-4-6",
      haikuModel: "claude-haiku-4-5-20251001",
      maxRetries: 2,
      timeoutMs: 300000,
    });
    const parser = new SpecParser(router);
    const worker = new WorkerAgent(
      {
        claudeCodeCmd: "claude",
        maxCallsPerHour: 100,
        timeoutMinutes: 15,
        workingDirectory: process.cwd(),
        allowedTools: [],
      },
      {
        maxIterations: parseInt(options.maxIterations || "5"),
        stopOnSuccess: true,
      },
    );
    const logger = new DecisionLogger(store);
    const snapshotCapture = new SnapshotCapture();
    const evaluator = new GateEvaluator(store, snapshotCapture);

    const orchestrator = new Orchestrator(
      {
        maxRetriesPerMilestone: parseInt(options.maxRetries),
        maxRetriesPerGate: 2,
        parallelMilestones: options.parallel,
        dryRun: options.dryRun,
      },
      store,
      parser,
      evaluator,
      router,
      worker,
      logger,
    );

    // Wire up event logging
    orchestrator.onEvent((event) => {
      const ts = event.timestamp.toISOString().slice(11, 19);
      switch (event.type) {
        case "milestone_updated":
          console.log(
            chalk.gray(`[${ts}]`) +
              ` Milestone ${chalk.yellow(String(event.payload.milestoneId))}` +
              ` → ${formatStatus(String(event.payload.status || event.payload.phase))}`,
          );
          break;
        case "gate_evaluated":
          console.log(
            chalk.gray(`[${ts}]`) +
              ` Gate ${chalk.yellow(String(event.payload.gateId))}:` +
              ` ${event.payload.passed ? chalk.green("PASSED") : chalk.red("FAILED")}` +
              ` (actual=${event.payload.actual}, target=${event.payload.target})`,
          );
          break;
        case "decision_logged":
          console.log(
            chalk.gray(`[${ts}]`) +
              ` Decision: ${chalk.magenta(String(event.payload.type))}`,
          );
          break;
        case "human_decision_created":
          console.log(
            chalk.gray(`[${ts}]`) +
              chalk.bgYellow.black(" HUMAN INPUT NEEDED ") +
              ` Use: odysseus resolve <id>`,
          );
          break;
        case "task_updated":
          console.log(
            chalk.gray(`[${ts}]`) +
              ` Task ${String(event.payload.taskId).slice(0, 8)}` +
              ` → ${formatStatus(String(event.payload.status))}`,
          );
          break;
      }
    });

    try {
      const result = await orchestrator.run(absPath);
      console.log("\n" + chalk.blue("⟫ Odysseus") + " execution complete");
      console.log(
        `  Status: ${formatStatus(result.status)}` +
          `  Duration: ${(result.totalDuration / 1000).toFixed(1)}s` +
          `  Milestones: ${result.milestoneResults.length}`,
      );

      for (const mr of result.milestoneResults) {
        console.log(
          `  ${formatStatus(mr.status)} ${mr.milestoneId} (${mr.runs} run(s), ${mr.gateResults.length} gate eval(s))`,
        );
      }

      process.exit(result.status === "completed" ? 0 : 1);
    } catch (err) {
      console.error(chalk.red("Error:"), err);
      process.exit(1);
    }
  });

program
  .command("status")
  .description("Show project status")
  .option("--db <path>", "Database path", DB_PATH)
  .action((options) => {
    const store = new StateStore(options.db);
    const projects = store.listProjects();

    if (projects.length === 0) {
      console.log(chalk.gray("No projects found."));
      return;
    }

    for (const project of projects) {
      console.log(
        `\n${chalk.blue("Project:")} ${chalk.bold(project.name)} (${project.id.slice(0, 8)})`,
      );
      console.log(`  Status: ${formatStatus(project.status)}`);
      console.log(`  Spec: ${project.spec_path}`);
      console.log(`  Repo: ${project.repo_path}`);

      const milestones = store.getMilestonesByProject(project.id);
      for (const m of milestones) {
        console.log(
          `  ${formatStatus(m.status)} ${m.name} (run ${m.runNumber})`,
        );
      }
    }
  });

program
  .command("decisions")
  .description("List pending human decisions")
  .option("--db <path>", "Database path", DB_PATH)
  .action((options) => {
    const store = new StateStore(options.db);
    const pending = store.getPendingHumanDecisions();

    if (pending.length === 0) {
      console.log(chalk.green("No pending decisions."));
      return;
    }

    for (const d of pending) {
      console.log(`\n${chalk.bgYellow.black(" DECISION ")} ${d.id.slice(0, 8)}`);
      console.log(`  Rule: ${d.escalation_rule}`);
      console.log(`  Question: ${d.question}`);
      console.log(`  Options: ${JSON.parse(d.options || "[]").join(", ")}`);
    }
  });

program
  .command("resolve")
  .description("Resolve a pending human decision")
  .argument("<id>", "Decision ID (or prefix)")
  .argument("<resolution>", "Your choice")
  .option("--by <name>", "Resolved by", "human")
  .option("--db <path>", "Database path", DB_PATH)
  .action((id: string, resolution: string, options) => {
    const store = new StateStore(options.db);
    const pending = store.getPendingHumanDecisions();

    const match = pending.find(
      (d: { id: string }) => d.id === id || d.id.startsWith(id),
    );
    if (!match) {
      console.error(chalk.red(`No pending decision found matching "${id}"`));
      process.exit(1);
    }

    store.resolveHumanDecision(match.id, resolution, options.by);
    console.log(chalk.green(`Resolved decision ${match.id.slice(0, 8)} → ${resolution}`));
  });

program
  .command("parse")
  .description("Parse a spec file and show extracted milestones (no execution)")
  .argument("<spec>", "Path to spec file")
  .action(async (specPath: string) => {
    const absPath = resolve(specPath);
    const router = new LLMRouter({
      opusModel: "claude-opus-4-6",
      sonnetModel: "claude-sonnet-4-6",
      haikuModel: "claude-haiku-4-5-20251001",
      maxRetries: 2,
      timeoutMs: 300000,
    });
    const parser = new SpecParser(router);

    try {
      const spec = await parser.parse(absPath);
      console.log(chalk.blue("⟫ Parsed spec:") + ` ${spec.project}`);
      console.log(`  Repo: ${spec.repo}`);
      console.log(`  Milestones: ${spec.milestones.length}\n`);

      for (const m of spec.milestones) {
        console.log(`  ${chalk.yellow(m.id)} — ${m.name}`);
        console.log(`    ${chalk.gray(m.description.slice(0, 120))}`);
        console.log(
          `    Dependencies: ${m.dependsOn.length > 0 ? m.dependsOn.join(", ") : "none"}`,
        );
        console.log(`    Gates: ${m.gates.length}`);
        for (const g of m.gates) {
          console.log(`      [${g.type}] ${g.description} (target: ${g.target})`);
        }
        console.log(`    Tasks: ${m.tasks.length}`);
        console.log();
      }
    } catch (err) {
      console.error(chalk.red("Parse error:"), err);
      process.exit(1);
    }
  });

function formatStatus(status: string): string {
  switch (status) {
    case "passed":
    case "completed":
    case "success":
      return chalk.green(status);
    case "failed":
    case "failure":
    case "error":
      return chalk.red(status);
    case "active":
    case "running":
    case "implementing":
    case "testing":
      return chalk.blue(status);
    case "pending":
    case "planning":
      return chalk.gray(status);
    case "escalated":
      return chalk.yellow(status);
    case "blocked":
      return chalk.red(status);
    default:
      return status;
  }
}

program.parse();
