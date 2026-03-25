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

export class CustomStrategy {
  async evaluate(
    gate: Gate,
  ): Promise<{ passed: boolean; actual: string | number; details: string }> {
    if (!gate.command) {
      return { passed: false, actual: 'fail', details: 'No custom command specified' };
    }

    const { exitCode, stdout, stderr } = await runCommand(gate.command);
    const passed = exitCode === 0;

    return {
      passed,
      actual: passed ? 'pass' : 'fail',
      details: (stdout + stderr).slice(0, 5000),
    };
  }
}
