import { v4 as uuidv4 } from 'uuid';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import type { Gate, Snapshot } from '../types/index.js';

const execFileAsync = promisify(execFile);

export class SnapshotCapture {
  async capture(gate: Gate, phase: 'before' | 'after'): Promise<Snapshot> {
    const data = await this.captureData(gate);

    return {
      id: uuidv4(),
      gateResultId: '', // filled in by the caller
      type: this.mapGateType(gate.type),
      phase,
      data,
      capturedAt: new Date(),
    };
  }

  private mapGateType(
    gateType: string,
  ): 'test' | 'coverage' | 'benchmark' | 'files' {
    switch (gateType) {
      case 'test':
        return 'test';
      case 'coverage':
        return 'coverage';
      case 'benchmark':
        return 'benchmark';
      default:
        return 'files';
    }
  }

  private async captureData(gate: Gate): Promise<Record<string, unknown>> {
    switch (gate.type) {
      case 'test':
        return this.captureTestData(gate);
      case 'coverage':
        return this.captureCoverageData(gate);
      case 'benchmark':
        return this.captureBenchmarkData(gate);
      default:
        return this.captureFileData(gate);
    }
  }

  private async captureTestData(gate: Gate): Promise<Record<string, unknown>> {
    if (!gate.command) {
      return { tests: [], error: 'No command specified' };
    }

    try {
      const { stdout } = await execFileAsync('sh', [
        '-c',
        `${gate.command} --list-tests 2>/dev/null || ${gate.command} --listTests 2>/dev/null || echo "unable to list tests"`,
      ]);
      const tests = stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      return { tests, count: tests.length };
    } catch {
      return { tests: [], error: 'Failed to list tests' };
    }
  }

  private async captureCoverageData(
    gate: Gate,
  ): Promise<Record<string, unknown>> {
    if (!gate.command) {
      return { coverage: 0, error: 'No command specified' };
    }

    try {
      const { stdout } = await execFileAsync('sh', ['-c', gate.command]);
      const match = stdout.match(/([\d.]+)\s*%/);
      const coverage = match ? parseFloat(match[1]) : 0;
      return { coverage, raw: stdout.slice(0, 2000) };
    } catch {
      return { coverage: 0, error: 'Failed to capture coverage' };
    }
  }

  private async captureBenchmarkData(
    gate: Gate,
  ): Promise<Record<string, unknown>> {
    if (!gate.command) {
      return { metrics: {}, error: 'No command specified' };
    }

    try {
      const { stdout } = await execFileAsync('sh', ['-c', gate.command]);
      return { raw: stdout.slice(0, 2000) };
    } catch {
      return { metrics: {}, error: 'Failed to capture benchmark' };
    }
  }

  private async captureFileData(gate: Gate): Promise<Record<string, unknown>> {
    const files: Record<
      string,
      { size: number; modifiedAt: string }
    > = {};

    const relatedFiles = gate.command
      ? gate.command.split(/\s+/).filter((f) => f.includes('/') || f.includes('.'))
      : [];

    for (const filePath of relatedFiles) {
      try {
        const stats = await stat(filePath);
        files[filePath] = {
          size: stats.size,
          modifiedAt: stats.mtime.toISOString(),
        };
      } catch {
        files[filePath] = { size: 0, modifiedAt: 'not_found' };
      }
    }

    return { files };
  }
}
