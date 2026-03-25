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

export class CoverageStrategy {
  async evaluate(
    gate: Gate,
  ): Promise<{ passed: boolean; actual: string | number; details: string }> {
    if (!gate.command) {
      return { passed: false, actual: 0, details: 'No coverage command specified' };
    }

    const { stdout, stderr } = await runCommand(gate.command);
    const output = stdout + stderr;

    // Look for patterns like "85.5%" or standalone numbers
    const percentMatch = output.match(/([\d.]+)\s*%/);
    const actual = percentMatch ? parseFloat(percentMatch[1]) : 0;

    const target = typeof gate.target === 'number' ? gate.target : parseFloat(String(gate.target));
    const passed = actual >= target;

    return {
      passed,
      actual,
      details: output.slice(0, 5000),
    };
  }
}
