// ============================================================
// Odysseus Platform — Spec Parser
// ============================================================

import { readFile } from 'node:fs/promises';
import matter from 'gray-matter';
import type { Spec, Milestone, Gate, GateType, Task } from '../types/index.js';
import { LLMExtractor } from './llm-extractor.js';

export class SpecParser {
  private llmExtractor: LLMExtractor | null;

  constructor(router?: any) {
    this.llmExtractor = router ? new LLMExtractor(router) : null;
  }

  async parse(specPath: string): Promise<Spec> {
    const raw = await readFile(specPath, 'utf-8');
    const { data: frontmatter, content } = matter(raw);

    let spec: Spec;

    if (frontmatter && frontmatter.odysseus) {
      spec = this.parseStructured(frontmatter, raw);
    } else {
      if (!this.llmExtractor) {
        throw new Error(
          'SpecParser: no YAML frontmatter found and no LLM router provided for fallback extraction',
        );
      }
      const milestones = await this.llmExtractor.extract(content);
      this.validateDag(milestones);
      spec = {
        project: 'unknown',
        repo: 'unknown',
        milestones,
        raw,
      };
    }

    return spec;
  }

  private parseStructured(frontmatter: any, raw: string): Spec {
    const cfg = frontmatter.odysseus;

    const milestones: Milestone[] = Array.isArray(cfg.milestones)
      ? cfg.milestones.map((m: any) => {
          const id: string = m.id;

          const gates: Gate[] = Array.isArray(m.gates)
            ? m.gates.map((g: any, gIdx: number) => ({
                id: `${id}-gate-${gIdx}`,
                milestoneId: id,
                type: this.toGateType(g.type),
                target: g.target ?? '',
                command: g.command,
                description: typeof g.description === 'string' ? g.description : '',
              }))
            : [];

          const tasks: Task[] = Array.isArray(m.tasks)
            ? m.tasks.map((t: any) => ({
                description: typeof t.description === 'string' ? t.description : '',
                files: Array.isArray(t.files) ? t.files : [],
                context: Array.isArray(t.context) ? t.context : [],
              }))
            : [];

          return {
            id,
            name: typeof m.name === 'string' ? m.name : id,
            description: typeof m.description === 'string' ? m.description : '',
            dependsOn: Array.isArray(m.depends_on) ? m.depends_on : [],
            gates,
            tasks,
            status: 'pending' as const,
          } satisfies Milestone;
        })
      : [];

    this.validateDag(milestones);

    return {
      project: typeof cfg.project === 'string' ? cfg.project : 'unknown',
      repo: typeof cfg.repo === 'string' ? cfg.repo : 'unknown',
      milestones,
      raw,
    };
  }

  private validateDag(milestones: Milestone[]): void {
    const ids = new Set(milestones.map((m) => m.id));

    // Check that all dependsOn references point to existing milestones
    for (const m of milestones) {
      for (const dep of m.dependsOn) {
        if (!ids.has(dep)) {
          throw new Error(
            `SpecParser: milestone "${m.id}" depends on "${dep}", which does not exist`,
          );
        }
      }
    }

    // Topological sort to detect cycles (Kahn's algorithm)
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const m of milestones) {
      inDegree.set(m.id, 0);
      adjacency.set(m.id, []);
    }

    for (const m of milestones) {
      for (const dep of m.dependsOn) {
        adjacency.get(dep)!.push(m.id);
        inDegree.set(m.id, (inDegree.get(m.id) ?? 0) + 1);
      }
    }

    const queue: string[] = [];
    for (const [id, degree] of inDegree) {
      if (degree === 0) {
        queue.push(id);
      }
    }

    let visited = 0;
    while (queue.length > 0) {
      const current = queue.shift()!;
      visited++;
      for (const neighbor of adjacency.get(current)!) {
        const newDegree = inDegree.get(neighbor)! - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    if (visited !== milestones.length) {
      throw new Error(
        'SpecParser: milestone dependency graph contains a cycle',
      );
    }
  }

  private toGateType(type: unknown): GateType {
    const valid: GateType[] = ['test', 'coverage', 'benchmark', 'review', 'custom'];
    if (typeof type === 'string' && valid.includes(type as GateType)) {
      return type as GateType;
    }
    return 'custom';
  }
}
