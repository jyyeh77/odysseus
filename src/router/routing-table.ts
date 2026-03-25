// ============================================================
// Odysseus Platform — Routing Table
// Maps task categories to optimal model tiers
// ============================================================

import type { ModelTier } from '../types/index.js';

export const ROUTING_TABLE: Record<
  string,
  { primary: ModelTier; fallback: ModelTier; rationale: string }
> = {
  spec_decomposition: {
    primary: 'opus',
    fallback: 'sonnet',
    rationale: 'Architecture-level reasoning',
  },
  implementation_planning: {
    primary: 'opus',
    fallback: 'sonnet',
    rationale: 'Multi-file coordination',
  },
  code_implementation: {
    primary: 'sonnet',
    fallback: 'opus',
    rationale: 'Best throughput/quality balance',
  },
  test_writing: {
    primary: 'sonnet',
    fallback: 'opus',
    rationale: 'Pattern-following task',
  },
  quick_validation: {
    primary: 'haiku',
    fallback: 'sonnet',
    rationale: 'Fast, low-cost checks',
  },
  error_diagnosis: {
    primary: 'sonnet',
    fallback: 'opus',
    rationale: 'Pattern matching + reasoning',
  },
  gate_evaluation: {
    primary: 'haiku',
    fallback: 'sonnet',
    rationale: 'Structured output parsing',
  },
  decision_explanation: {
    primary: 'sonnet',
    fallback: 'opus',
    rationale: 'Clear reasoning articulation',
  },
};

export function getRoute(category: string): { primary: ModelTier; fallback: ModelTier } {
  const entry = ROUTING_TABLE[category];
  if (entry) {
    return { primary: entry.primary, fallback: entry.fallback };
  }
  return { primary: 'sonnet', fallback: 'opus' };
}
