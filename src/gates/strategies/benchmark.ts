import { spawn } from 'node:child_process';
import type { Gate } from '../../types/index.js';

function runCommand(
  command: string,
  cwd?: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn('sh', ['-c', command], { cwd });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => {
      stdout += d;
    });
    proc.stderr.on('data', (d) => {
      stderr += d;
    });
    proc.on('close', (code) => {
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

export class BenchmarkStrategy {
  async evaluate(
    gate: Gate,
  ): Promise<{ passed: boolean; actual: string | number; details: string }> {
    if (!gate.command) {
      return { passed: false, actual: 'no_command', details: 'No benchmark command specified' };
    }

    const { exitCode, stdout, stderr } = await runCommand(gate.command);
    const output = stdout + stderr;
    const passed = exitCode === 0;

    // Extract a summary from the output — look for timing or metric patterns
    const timingMatch = output.match(/([\d.]+)\s*(ms|s|ns|μs)/);
    const summary = timingMatch
      ? `${timingMatch[1]}${timingMatch[2]}`
      : (passed ? 'completed' : 'failed');

    return {
      passed,
      actual: summary,
      details: output.slice(0, 5000),
    };
  }
}
