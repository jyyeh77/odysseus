// ============================================================
// Odysseus Platform — Worker Agent
// Executes tasks via Claude Code CLI with Ralph-style iterative loops
// ============================================================

import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { WorkerConfig, WorkerTask, WorkerResult } from "../types/index.js";

export interface RalphLoopConfig {
  /** Max iterations per task (default: 5) */
  maxIterations: number;
  /** Command to validate between iterations (if exit 0, task is done) */
  validationCommand?: string;
  /** Stop iterating on first success */
  stopOnSuccess: boolean;
}

const DEFAULT_RALPH_CONFIG: RalphLoopConfig = {
  maxIterations: 5,
  stopOnSuccess: true,
};

export class WorkerAgent {
  private config: WorkerConfig;
  private ralphConfig: RalphLoopConfig;

  constructor(config: WorkerConfig, ralphConfig?: Partial<RalphLoopConfig>) {
    this.config = config;
    this.ralphConfig = { ...DEFAULT_RALPH_CONFIG, ...ralphConfig };
  }

  async execute(task: WorkerTask): Promise<WorkerResult> {
    return this.runRalphLoop(task, this.config.workingDirectory);
  }

  async executeInRepo(
    task: WorkerTask,
    repoPath: string,
  ): Promise<WorkerResult> {
    return this.runRalphLoop(task, repoPath);
  }

  /**
   * Ralph-style iterative loop:
   * 1. Run Claude Code with the task prompt
   * 2. Check validation command (if provided)
   * 3. If validation passes or max iterations reached, return
   * 4. Otherwise, feed context of previous attempt back and iterate
   */
  private async runRalphLoop(
    task: WorkerTask,
    workingDir: string,
  ): Promise<WorkerResult> {
    const startTime = Date.now();
    let lastOutput = "";
    let allFilesModified: string[] = [];
    let lastConfidence = 0;
    let iteration = 0;

    // Write task context to a tracking file so iterations can see prior work
    const trackingDir = join(workingDir, ".odysseus");
    try {
      await mkdir(trackingDir, { recursive: true });
    } catch {
      // ignore
    }

    for (
      iteration = 1;
      iteration <= this.ralphConfig.maxIterations;
      iteration++
    ) {
      // Build prompt with iteration context
      const iterationPrompt = this.buildIterationPrompt(
        task,
        iteration,
        lastOutput,
      );

      // Write iteration state for debugging
      try {
        await writeFile(
          join(trackingDir, `task-${task.id}-iter-${iteration}.md`),
          `# Iteration ${iteration}\n\n## Prompt\n${iterationPrompt.slice(0, 2000)}\n`,
        );
      } catch {
        // ignore tracking write failures
      }

      // Run Claude Code
      const result = await this.runOnce(iterationPrompt, workingDir);
      lastOutput = result.output;
      lastConfidence = result.confidence;
      allFilesModified = [
        ...new Set([...allFilesModified, ...result.filesModified]),
      ];

      // If Claude errored out (not just task failure), stop
      if (result.status === "error" || result.status === "timeout") {
        return {
          taskId: task.id,
          status: result.status,
          output: `[iteration ${iteration}/${this.ralphConfig.maxIterations}] ${result.output}`,
          filesModified: allFilesModified,
          duration: Date.now() - startTime,
          llmConfidence: lastConfidence,
        };
      }

      // Check validation command if provided
      if (this.ralphConfig.validationCommand) {
        const valid = await this.runValidation(
          this.ralphConfig.validationCommand,
          workingDir,
        );
        if (valid) {
          return {
            taskId: task.id,
            status: "success",
            output: `[completed at iteration ${iteration}/${this.ralphConfig.maxIterations}] ${lastOutput}`,
            filesModified: allFilesModified,
            duration: Date.now() - startTime,
            llmConfidence: Math.max(lastConfidence, 0.9),
          };
        }
      } else if (result.status === "success" && this.ralphConfig.stopOnSuccess) {
        // No validation command — trust Claude's exit code
        return {
          taskId: task.id,
          status: "success",
          output: `[completed at iteration ${iteration}/${this.ralphConfig.maxIterations}] ${lastOutput}`,
          filesModified: allFilesModified,
          duration: Date.now() - startTime,
          llmConfidence: lastConfidence,
        };
      }
    }

    // Max iterations reached
    return {
      taskId: task.id,
      status: lastConfidence > 0.7 ? "success" : "failure",
      output: `[max iterations ${this.ralphConfig.maxIterations} reached] ${lastOutput}`,
      filesModified: allFilesModified,
      duration: Date.now() - startTime,
      llmConfidence: lastConfidence,
    };
  }

  private buildIterationPrompt(
    task: WorkerTask,
    iteration: number,
    previousOutput: string,
  ): string {
    if (iteration === 1) {
      return task.prompt;
    }

    // Subsequent iterations include context from previous attempt
    return `# Iteration ${iteration} — Continue Previous Work

## Original Task
${task.description}

## Previous Iteration Output
The previous iteration produced this output:
\`\`\`
${previousOutput.slice(-3000)}
\`\`\`

## Instructions
Continue working on the task. Review what was accomplished in the previous iteration.
If files were created or modified, verify they are correct. Fix any issues found.
If the task is complete, verify all requirements are met.

## Files to work with
${task.files.map((f) => `- ${f}`).join("\n")}

## Context files
${task.context.map((f) => `- ${f}`).join("\n")}
`;
  }

  private async runOnce(
    prompt: string,
    workingDir: string,
  ): Promise<{
    status: "success" | "failure" | "timeout" | "error";
    output: string;
    filesModified: string[];
    confidence: number;
  }> {
    const timeoutMs = this.config.timeoutMinutes * 60 * 1000;

    // Pass prompt directly as argument — spawn() bypasses shell arg limits
    const args = ["-p", "--output-format", "text", "--bare"];

    if (this.config.allowedTools.length > 0) {
      for (const tool of this.config.allowedTools) {
        args.push("--allowedTools", tool);
      }
    }

    args.push(prompt);

    return new Promise((resolve) => {
      const child = spawn(this.config.claudeCodeCmd, args, {
        cwd: workingDir,
        timeout: timeoutMs,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (data: Buffer) => {
        stdout += data.toString();
      });

      child.stderr.on("data", (data: Buffer) => {
        stderr += data.toString();
      });

      child.on("close", (code) => {
        const output = stdout || stderr;

        if (code === null) {
          resolve({
            status: "timeout",
            output: `Process timed out after ${this.config.timeoutMinutes} minutes.\n${output}`,
            filesModified: this.extractFilesModified(output),
            confidence: 0,
          });
          return;
        }

        resolve({
          status: code === 0 ? "success" : "failure",
          output,
          filesModified: this.extractFilesModified(output),
          confidence: this.extractConfidence(output),
        });
      });

      child.on("error", (err) => {
        resolve({
          status: "error",
          output: `Failed to spawn process: ${err.message}`,
          filesModified: [],
          confidence: 0,
        });
      });
    });
  }

  private async runValidation(
    command: string,
    cwd: string,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const proc = spawn("sh", ["-c", command], { cwd, timeout: 60000 });
      proc.on("close", (code) => resolve(code === 0));
      proc.on("error", () => resolve(false));
    });
  }

  private extractConfidence(output: string): number {
    const confidencePatterns = [
      /confidence:\s*([\d.]+)/i,
      /confidence\s+level:\s*([\d.]+)/i,
      /(\d+)%\s*confident/i,
    ];

    for (const pattern of confidencePatterns) {
      const match = output.match(pattern);
      if (match) {
        const value = parseFloat(match[1]);
        if (value > 1) {
          return Math.min(value / 100, 1);
        }
        return Math.min(value, 1);
      }
    }

    return 0.8;
  }

  private extractFilesModified(output: string): string[] {
    const files = new Set<string>();

    const patterns = [
      /(?:created|modified|updated|wrote|changed|edited)\s+(?:file\s+)?[`"']?([^\s`"']+\.\w+)[`"']?/gi,
      /(?:writing to|saving)\s+[`"']?([^\s`"']+\.\w+)[`"']?/gi,
      /^\s*[-+]{3}\s+[ab]\/(.+)$/gm,
    ];

    for (const pattern of patterns) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(output)) !== null) {
        const filePath = match[1].trim();
        if (
          filePath &&
          !filePath.startsWith("http") &&
          filePath.includes(".")
        ) {
          files.add(filePath);
        }
      }
    }

    return Array.from(files);
  }
}
