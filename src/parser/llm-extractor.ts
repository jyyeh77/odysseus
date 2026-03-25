// ============================================================
// Odysseus Platform — LLM-based Spec Extractor (Fallback)
// ============================================================

import type { Milestone, Gate, GateType } from '../types/index.js';

const EXTRACTION_PROMPT = `You are a project planning assistant. Analyze the following markdown specification and decompose it into milestones.

Return a JSON array of milestones in this exact format:

\`\`\`json
[
  {
    "id": "milestone-1",
    "name": "Short milestone name",
    "description": "What this milestone accomplishes",
    "dependsOn": [],
    "gates": [
      {
        "type": "test | coverage | benchmark | review | custom",
        "target": "number or string target",
        "command": "optional shell command to evaluate the gate",
        "description": "What this gate checks"
      }
    ],
    "tasks": [
      {
        "description": "What needs to be done",
        "files": ["src/path/to/file.ts"],
        "context": ["any relevant context or references"]
      }
    ]
  }
]
\`\`\`

Rules:
- Each milestone must have a unique id (kebab-case, e.g. "setup-database", "add-auth")
- dependsOn references other milestone ids — use an empty array if there are none
- Every milestone must have at least one gate
- Gate types must be one of: test, coverage, benchmark, review, custom
- Tasks should be concrete and reference specific files where possible
- Order milestones logically; use dependsOn to express ordering constraints

Markdown specification:
`;

export class LLMExtractor {
  constructor(private router: any) {}

  async extract(markdown: string): Promise<Milestone[]> {
    const prompt = EXTRACTION_PROMPT + markdown;

    const response = await this.router.execute('spec_decomposition', prompt);

    const content: string = typeof response === 'string' ? response : response.content;
    const milestones = this.parseResponse(content);
    return this.normalize(milestones);
  }

  private parseResponse(content: string): any[] {
    // Try to extract from ```json fenced block first
    const fencedMatch = content.match(/```json\s*([\s\S]*?)```/);
    if (fencedMatch) {
      return JSON.parse(fencedMatch[1].trim());
    }

    // Try to find a raw JSON array
    const arrayMatch = content.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      return JSON.parse(arrayMatch[0]);
    }

    throw new Error('LLMExtractor: could not find JSON array in LLM response');
  }

  private normalize(raw: any[]): Milestone[] {
    if (!Array.isArray(raw)) {
      throw new Error('LLMExtractor: expected an array of milestones');
    }

    return raw.map((m, mIdx) => {
      const id = typeof m.id === 'string' && m.id.length > 0
        ? m.id
        : `milestone-${mIdx + 1}`;

      const gates: Gate[] = Array.isArray(m.gates)
        ? m.gates.map((g: any, gIdx: number) => ({
            id: `${id}-gate-${gIdx}`,
            milestoneId: id,
            type: this.validateGateType(g.type),
            target: g.target ?? '',
            command: g.command,
            description: typeof g.description === 'string' ? g.description : '',
          }))
        : [];

      const tasks = Array.isArray(m.tasks)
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
        dependsOn: Array.isArray(m.dependsOn) ? m.dependsOn : [],
        gates,
        tasks,
        status: 'pending' as const,
      };
    });
  }

  private validateGateType(type: unknown): GateType {
    const valid: GateType[] = ['test', 'coverage', 'benchmark', 'review', 'custom'];
    if (typeof type === 'string' && valid.includes(type as GateType)) {
      return type as GateType;
    }
    return 'custom';
  }
}
