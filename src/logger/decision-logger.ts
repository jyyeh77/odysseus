import { v4 as uuidv4 } from 'uuid';
import type { Decision, HumanDecision } from '../types/index.js';

export class DecisionLogger {
  private eventListeners: Array<(event: any) => void> = [];

  constructor(private store: any) {}

  onEvent(listener: (event: any) => void): void {
    this.eventListeners.push(listener);
  }

  private emit(type: string, payload: any): void {
    const event = { type, payload, timestamp: new Date() };
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  async log(
    decision: Omit<Decision, 'id' | 'timestamp'>,
  ): Promise<Decision> {
    const full: Decision = {
      ...decision,
      id: uuidv4(),
      timestamp: new Date(),
    };

    await this.store.recordDecision(full);
    this.emit('decision_logged', full);

    return full;
  }

  async escalate(params: {
    decision: Decision;
    rule: { id: string; name: string };
    question: string;
    options: string[];
    context: string;
  }): Promise<HumanDecision> {
    const humanDecision: HumanDecision = {
      id: uuidv4(),
      decisionId: params.decision.id,
      escalationRule: params.rule.name,
      question: params.question,
      options: params.options,
      context: params.context,
      status: 'pending',
    };

    await this.store.createHumanDecision(humanDecision);
    this.emit('human_decision_created', humanDecision);

    return humanDecision;
  }

  async resolve(
    humanDecisionId: string,
    resolution: string,
    resolvedBy: string,
  ): Promise<void> {
    await this.store.resolveHumanDecision(humanDecisionId, resolution, resolvedBy);
    this.emit('human_decision_resolved', {
      id: humanDecisionId,
      resolution,
      resolvedBy,
    });
  }

  async getChain(milestoneId: string): Promise<Decision[]> {
    return this.store.getDecisionChain(milestoneId);
  }
}
