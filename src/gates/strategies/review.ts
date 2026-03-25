import type { Gate } from '../../types/index.js';

export class ReviewStrategy {
  async evaluate(
    _gate: Gate,
  ): Promise<{ passed: boolean; actual: string | number; details: string }> {
    return {
      passed: false,
      actual: 'pending_review',
      details: 'Requires human review',
    };
  }
}
