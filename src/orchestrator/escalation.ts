import type { EscalationRule, EscalationContext } from "../types/index.js";

/**
 * Deterministic escalation rules — checked in priority order.
 * These are NOT LLM-decided. They are hard-coded, auditable conditions.
 */
export const ESCALATION_RULES: EscalationRule[] = [
  {
    id: "review-gate",
    name: "Review gate always escalates",
    check: (ctx: EscalationContext) => ctx.gate?.type === "review",
    priority: 1,
  },
  {
    id: "repeated-failure",
    name: "3 consecutive same-error failures",
    check: (ctx: EscalationContext) => ctx.consecutiveSameErrors >= 3,
    priority: 2,
  },
  {
    id: "broad-change",
    name: "Architectural change (>5 files)",
    check: (ctx: EscalationContext) => ctx.filesModified.length > 5,
    priority: 3,
  },
  {
    id: "low-confidence",
    name: "LLM confidence below threshold",
    check: (ctx: EscalationContext) => ctx.llmConfidence < 0.7,
    priority: 4,
  },
  {
    id: "external-access",
    name: "External access required",
    check: (ctx: EscalationContext) => ctx.requiresExternalAccess,
    priority: 5,
  },
];

/**
 * Check all escalation rules against the current context.
 * Returns the first triggered rule, or null if none triggered.
 */
export function checkEscalation(
  context: EscalationContext,
): EscalationRule | null {
  const sorted = [...ESCALATION_RULES].sort((a, b) => a.priority - b.priority);
  for (const rule of sorted) {
    if (rule.check(context)) {
      return rule;
    }
  }
  return null;
}
