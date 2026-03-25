# Odysseus

**Spec-driven autonomous development platform** that orchestrates AI-powered development workflows end-to-end. Odysseus ingests project specifications written in markdown, decomposes them into milestones with measurable gates, and drives autonomous Plan-Implement-Test-Evaluate cycles using Claude as the underlying engine.

## What It Does

Odysseus bridges the gap between a high-level project spec and fully autonomous execution:

1. **Spec Ingestion** — Parse markdown specs (with optional YAML frontmatter) into structured milestone DAGs with dependencies, gates, and tasks.
2. **Autonomous Orchestration** — Execute milestones through iterative Plan → Implement → Test → Evaluate → Gate Check cycles without human intervention.
3. **Intelligent Model Routing** — Route tasks to the optimal Claude model tier (Opus for architecture/planning, Sonnet for implementation, Haiku for quick validation).
4. **Gate Evaluation** — Validate milestone completion against quantitative criteria (test pass rates, coverage thresholds, benchmarks) and qualitative criteria (human review).
5. **Deterministic Escalation** — Surface decisions to humans only when hard-coded rules trigger (e.g., 3+ consecutive failures, architectural scope changes, low confidence scores).
6. **Structured Explainability** — Log every LLM decision with reasoning, alternatives considered, confidence scores, and evidence.
7. **Real-Time Dashboard** — Visualize progress, gate results, and pending decisions via a web UI with WebSocket updates.

## Architecture

```
┌─────────────────────────────────────┐
│         Web Dashboard               │
│     (React + Express + WebSocket)   │
│         localhost:3456              │
└──────────────┬──────────────────────┘
               │
┌──────────────▼──────────────────────┐
│         Odysseus Core               │
│                                     │
│  ┌───────────┐  ┌────────────────┐  │
│  │ Spec      │  │ Orchestrator   │  │
│  │ Parser    │──│ (State Machine)│  │
│  └───────────┘  └───────┬────────┘  │
│                         │           │
│  ┌───────────┐  ┌───────▼────────┐  │
│  │ LLM       │  │ Gate           │  │
│  │ Router    │  │ Evaluator      │  │
│  └───────────┘  └────────────────┘  │
│                                     │
│  ┌───────────┐  ┌────────────────┐  │
│  │ Decision  │  │ State Store    │  │
│  │ Logger    │  │ (SQLite + WAL) │  │
│  └───────────┘  └────────────────┘  │
└──────────────┬──────────────────────┘
               │
┌──────────────▼──────────────────────┐
│       Worker Agent (Ralph)          │
│     (Claude Code CLI subprocess)    │
└─────────────────────────────────────┘
```

## Core Components

### Spec Parser (`src/parser/`)
Parses markdown specs into structured milestone trees. Supports two modes:
- **Structured mode** — specs with YAML frontmatter containing explicit milestone/gate definitions
- **LLM-assisted mode** — plain markdown specs sent to Claude for automatic milestone extraction

### Orchestrator (`src/orchestrator/`)
The main execution engine that manages the full run lifecycle. Supports sequential and parallel milestone execution with configurable retry logic. Implements a state machine governing phase transitions: `planning → implementing → testing → evaluating → gate_check → planning`.

### Worker Agent (`src/worker/`)
Executes tasks via Claude Code CLI with Ralph-style iterative loops (up to 5 iterations per task). Builds context-aware prompts that include previous iteration results for recovery and improvement.

### Gate Evaluator (`src/gates/`)
Evaluates milestone criteria using a strategy pattern with 5 gate types:
- **Test** — shell command pass/fail
- **Coverage** — code coverage percentage extraction
- **Benchmark** — performance metric extraction
- **Review** — human review gate (always escalates)
- **Custom** — arbitrary shell command evaluation

Each gate captures before/after snapshots for comparison.

### LLM Router (`src/router/`)
Routes tasks to the optimal Claude model tier:

| Task Category | Model Tier | Rationale |
|---|---|---|
| Spec decomposition | Opus | Architecture-level reasoning |
| Implementation planning | Opus | Multi-file coordination |
| Code implementation | Sonnet | Best throughput/quality balance |
| Test writing | Sonnet | Pattern-following |
| Quick validation | Haiku | Fast checks |
| Error diagnosis | Sonnet | Pattern matching |
| Gate evaluation | Haiku | Structured parsing |

### State Store (`src/store/`)
SQLite-backed persistence with WAL mode for concurrency. Manages projects, milestones, gates, gate results, tasks, decisions, human decisions, and snapshots across 8 tables.

### Decision Logger (`src/logger/`)
Logs all LLM decisions with structured metadata including decision type, reasoning, alternatives considered, evidence, confidence scores, and model tier used.

### Escalation Engine (`src/orchestrator/escalation.ts`)
Deterministic (non-LLM) escalation rules:
- Review gates always escalate
- 3+ consecutive identical failures
- Architectural changes (>5 files modified)
- LLM confidence below threshold (<0.7)
- External access required

## Execution Flow

```
odysseus run spec.md
        │
        ▼
  ┌─────────────┐
  │ Parse Spec   │──→ Extract milestones, gates, dependencies
  └──────┬──────┘
         ▼
  ┌─────────────┐
  │ Create/Resume│──→ SQLite project state
  │ Project      │
  └──────┬──────┘
         ▼
  ┌─────────────────────────────────────────────┐
  │ For each milestone (sequential or parallel): │
  │                                             │
  │   PLANNING ──→ Build plan via Claude        │
  │       │                                     │
  │   IMPLEMENTING ──→ Ralph loop (1-5 iters)   │
  │       │                                     │
  │   TESTING ──→ Run gate commands             │
  │       │                                     │
  │   EVALUATING ──→ Check actual vs target     │
  │       │                                     │
  │   GATE CHECK                                │
  │       ├── All pass ──→ Milestone complete   │
  │       ├── Escalate ──→ Human decision       │
  │       └── Retry ──→ Back to PLANNING        │
  └─────────────────────────────────────────────┘
         │
         ▼
  Project Result (completed | escalated | failed)
```

## Getting Started

### Prerequisites
- Node.js 22+
- Claude Code CLI installed and authenticated

### Install & Build

```bash
npm install
npm run build
```

### Run a Spec

```bash
# Run a spec through the full autonomous loop
odysseus run spec.md

# Parse and preview milestones without executing (dry run)
odysseus parse spec.md

# Run with options
odysseus run spec.md --max-retries 5 --parallel --max-iterations 10
```

### Dashboard

```bash
# Start the web dashboard on localhost:3456
npm run dashboard
```

### CLI Commands

```bash
odysseus run <spec>                  # Ingest spec and begin autonomous execution
odysseus status [--db path]          # Show project status
odysseus decisions [--db path]       # List pending human decisions
odysseus resolve <id> <choice>       # Resolve a human escalation
odysseus parse <spec>                # Parse spec and preview milestones
```

### CLI Options

| Option | Default | Description |
|---|---|---|
| `--max-retries` | 3 | Max retries per milestone before failing |
| `--parallel` | false | Execute independent milestones in parallel |
| `--dry-run` | false | Parse and plan only, no execution |
| `--max-iterations` | 5 | Max Ralph loop iterations per task |

## Writing Specs

Odysseus accepts markdown specs with optional YAML frontmatter for structured milestone definitions.

### Structured Spec Example

```markdown
---
project: my-feature
milestones:
  - id: setup
    name: Project Setup
    tasks:
      - description: Initialize project structure
    gates:
      - type: test
        command: npm test
        target: 100
  - id: core
    name: Core Implementation
    depends_on: [setup]
    tasks:
      - description: Implement core logic
    gates:
      - type: coverage
        command: npm run coverage
        target: 80
      - type: review
---

# My Feature Spec

Detailed description of what to build...
```

### Plain Markdown Spec
If no YAML frontmatter is provided, Odysseus uses Claude to automatically extract milestones and gates from the markdown content.

## Database

Odysseus uses SQLite with WAL mode for zero-config persistence. The database file (`.odysseus.db`) is auto-created in the project root.

### Schema (8 tables)
- **projects** — top-level project records
- **milestones** — decomposed phases with status tracking
- **gates** — success criteria per milestone
- **gate_results** — evaluation results with actual vs target values
- **tasks** — work units assigned to worker agent
- **decisions** — LLM decisions with full reasoning chains
- **human_decisions** — escalated decisions awaiting human input
- **snapshots** — before/after state captures for gate evaluation

## Non-Goals

- **Not replacing Ralph** — Odysseus orchestrates Ralph as a worker primitive
- **Not a CI/CD system** — focused on autonomous development, not deployment
- **Not multi-tenant** — local single-user development tool
- **Not fine-tuning LLMs** — uses Claude models as-is via Claude Code CLI

## Tech Stack

- **Runtime:** Node.js 22+ with ES2022 modules
- **Language:** TypeScript 5.7 (strict mode)
- **Database:** SQLite via better-sqlite3
- **Web:** Express + WebSocket (ws)
- **Frontend:** React (Vite build)
- **CLI:** Commander.js
- **Spec Parsing:** gray-matter (YAML frontmatter)
- **AI:** Claude (Opus / Sonnet / Haiku) via Claude Code CLI
