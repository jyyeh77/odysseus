import type { MilestonePhase, MilestoneStatus } from "../types/index.js";

/**
 * Valid phase transitions for a milestone run.
 */
const PHASE_TRANSITIONS: Record<MilestonePhase, MilestonePhase[]> = {
  planning: ["implementing"],
  implementing: ["testing"],
  testing: ["evaluating"],
  evaluating: ["gate_check"],
  gate_check: ["planning"], // retry loop
};

/**
 * Maps terminal gate_check outcomes to milestone statuses.
 */
const OUTCOME_TO_STATUS: Record<string, MilestoneStatus> = {
  passed: "passed",
  failed: "failed",
  escalated: "escalated",
};

export function canTransition(
  from: MilestonePhase,
  to: MilestonePhase,
): boolean {
  return PHASE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getNextPhase(current: MilestonePhase): MilestonePhase | null {
  const next = PHASE_TRANSITIONS[current];
  return next && next.length > 0 ? next[0] : null;
}

export function outcomeToStatus(outcome: string): MilestoneStatus {
  return OUTCOME_TO_STATUS[outcome] ?? "failed";
}
