import { v4 as uuidv4 } from 'uuid';
import type { Gate, GateResult, GateType } from '../types/index.js';
import { SnapshotCapture } from './snapshot.js';
import { TestStrategy } from './strategies/test.js';
import { CoverageStrategy } from './strategies/coverage.js';
import { BenchmarkStrategy } from './strategies/benchmark.js';
import { ReviewStrategy } from './strategies/review.js';
import { CustomStrategy } from './strategies/custom.js';

export class GateEvaluator {
  private strategies: Record<GateType, any>;

  constructor(
    private store: any,
    private snapshotCapture: SnapshotCapture,
  ) {
    this.strategies = {
      test: new TestStrategy(),
      coverage: new CoverageStrategy(),
      benchmark: new BenchmarkStrategy(),
      review: new ReviewStrategy(),
      custom: new CustomStrategy(),
    };
  }

  async evaluateAll(
    milestoneId: string,
    gates: Gate[],
    runNumber: number,
  ): Promise<GateResult[]> {
    const results: GateResult[] = [];

    for (const gate of gates) {
      const result = await this.evaluate(gate, runNumber);
      results.push(result);
    }

    return results;
  }

  async evaluate(gate: Gate, runNumber: number): Promise<GateResult> {
    const beforeSnapshot = await this.snapshotCapture.capture(gate, 'before');
    const strategy = this.strategies[gate.type];
    const { passed, actual, details } = await strategy.evaluate(gate);
    const afterSnapshot = await this.snapshotCapture.capture(gate, 'after');

    const resultId = uuidv4();

    // Assign the gate result ID to both snapshots
    beforeSnapshot.gateResultId = resultId;
    afterSnapshot.gateResultId = resultId;

    const result: GateResult = {
      id: resultId,
      gateId: gate.id,
      milestoneId: gate.milestoneId,
      runNumber,
      passed,
      actual,
      target: gate.target,
      beforeSnapshot,
      afterSnapshot,
      details,
      evaluatedAt: new Date(),
    };

    await this.store.recordGateResult(result);

    return result;
  }
}
