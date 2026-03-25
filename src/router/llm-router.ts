// ============================================================
// Odysseus Platform — LLM Router
// Routes tasks to the appropriate Claude model tier
// ============================================================

import { spawn } from 'node:child_process';
import { writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type {
  ModelTier,
  RoutingDecision,
  LLMRouterConfig,
  LLMResponse,
} from '../types/index.js';
import { getRoute, ROUTING_TABLE } from './routing-table.js';

export class LLMRouter {
  private config: LLMRouterConfig;

  constructor(config: LLMRouterConfig) {
    this.config = config;
  }

  route(category: string): RoutingDecision {
    const { primary, fallback } = getRoute(category);
    const entry = ROUTING_TABLE[category];

    return {
      taskCategory: category,
      selectedModel: primary,
      reason: entry?.rationale ?? 'Default routing — unknown category',
      confidence: entry ? 0.9 : 0.6,
      fallbackChain: [fallback],
    };
  }

  async execute(
    category: string,
    prompt: string,
    options?: { maxTokens?: number; temperature?: number },
  ): Promise<LLMResponse> {
    const decision = this.route(category);
    const models: ModelTier[] = [decision.selectedModel, ...decision.fallbackChain];

    let lastError: Error | undefined;

    for (const tier of models) {
      try {
        const result = await this.runClaude(tier, prompt, options);
        return result;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw new Error(
      `All models failed for category "${category}": ${lastError?.message ?? 'unknown error'}`,
    );
  }

  getModelId(tier: ModelTier): string {
    switch (tier) {
      case 'opus':
        return this.config.opusModel;
      case 'sonnet':
        return this.config.sonnetModel;
      case 'haiku':
        return this.config.haikuModel;
    }
  }

  private async runClaude(
    tier: ModelTier,
    prompt: string,
    options?: { maxTokens?: number; temperature?: number },
  ): Promise<LLMResponse> {
    const modelId = this.getModelId(tier);

    // Write prompt to temp file, then pass file path as argument via shell
    const tmpDir = join(tmpdir(), 'odysseus-prompts');
    try { mkdirSync(tmpDir, { recursive: true }); } catch { /* ignore */ }
    const tmpFile = join(tmpDir, `prompt-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    writeFileSync(tmpFile, prompt);

    // Use "claude -p "$(cat file)"" approach — spawn directly with the prompt as arg
    const args = ['-p', '--model', modelId, '--output-format', 'text', '--bare', prompt];

    return new Promise((res, reject) => {
      const child = spawn('claude', args, {
        timeout: this.config.timeoutMs,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
      child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

      child.on('close', (code) => {
        try { unlinkSync(tmpFile); } catch { /* ignore */ }

        if (code === 0 && stdout.trim()) {
          res({
            content: stdout.trim(),
            model: tier,
            tokensUsed: this.estimateTokens(stdout),
            confidence: 0.85,
          });
        } else {
          reject(new Error(`Claude CLI failed for model ${modelId}: exit=${code} ${(stderr || stdout || 'empty output').slice(0, 500)}`));
        }
      });

      child.on('error', (err) => {
        try { unlinkSync(tmpFile); } catch { /* ignore */ }
        reject(new Error(`Claude CLI failed for model ${modelId}: ${err.message}`));
      });
    });
  }

  private estimateTokens(text: string): number {
    // Rough estimate: ~4 characters per token
    return Math.ceil(text.length / 4);
  }
}
