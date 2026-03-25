// ============================================================
// Odysseus Platform — Prompt Builder
// Constructs structured prompts for worker agents
// ============================================================

import type { WorkerTask } from '../types/index.js';

export class PromptBuilder {
  buildImplementationPrompt(task: WorkerTask, plan: string): string {
    const filesSection = task.files.length > 0
      ? `## Files to Modify\n${task.files.map((f) => `- ${f}`).join('\n')}`
      : '## Files to Modify\nDetermine appropriate files based on the task.';

    const contextSection = task.context.length > 0
      ? `## Context Files to Read\nBefore making changes, read these files for context:\n${task.context.map((f) => `- ${f}`).join('\n')}`
      : '';

    return `# Implementation Task

## Description
${task.description}

${filesSection}

${contextSection}

## Implementation Plan
Follow this plan step by step:

${plan}

## Instructions
- Implement the changes described in the plan.
- Ensure all modifications are consistent with existing code style.
- Do not introduce breaking changes to existing interfaces.
- After making changes, verify the code compiles without errors.
`.trim();
  }

  buildTestPrompt(task: WorkerTask, commands: string[]): string {
    const commandsList = commands.map((cmd) => `  ${cmd}`).join('\n');

    return `# Test Execution Task

## Description
${task.description}

## Test Commands
Run the following commands and report results:

${commandsList}

## Instructions
- Execute each test command in order.
- Capture the full output of each command.
- Report whether each command succeeded or failed.
- If any test fails, include the failure details and relevant error messages.
- Summarize the overall test results at the end.
`.trim();
  }

  buildPlanPrompt(
    milestone: { name: string; description: string; tasks: Array<{ description: string; files: string[]; context: string[] }> },
    context: string,
  ): string {
    const taskList = milestone.tasks
      .map((t, i) => {
        const files = t.files.length > 0 ? ` (files: ${t.files.join(', ')})` : '';
        return `${i + 1}. ${t.description}${files}`;
      })
      .join('\n');

    return `# Implementation Planning

## Milestone: ${milestone.name}

### Description
${milestone.description}

### Tasks
${taskList}

### Project Context
${context}

## Instructions
Create a detailed implementation plan for this milestone. The plan should:

1. Specify the order of operations for completing each task.
2. Identify dependencies between tasks.
3. List the exact files to create or modify for each task.
4. Describe the changes needed in each file.
5. Note any potential risks or edge cases.
6. Include verification steps to confirm each task is complete.

Output the plan in a clear, numbered format that can be followed step by step.
`.trim();
  }
}
