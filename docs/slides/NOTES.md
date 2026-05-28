# NOTES

## I - Talk about the Paper of how to use LLM and show the AGENTS.md files structure.

```text
AGENTS.md
  Root rules for all agents/Codex.

apps/api/AGENTS.md
  Detailed rules for agentic coding tools working inside apps/api.

.github/instructions/api.instructions.md
  Short Copilot-specific guidance for inline completions/chat in apps/api.
```

## Recommended use

Keep:

```text
apps/api/AGENTS.md
```

as the **source of truth** for API-specific agent behavior.

Make:

```text
.github/instructions/api.instructions.md
```

much shorter, like a Copilot hint file that points to the local `AGENTS.md`.


| File                                       | Purpose                      |         Size |
| ------------------------------------------ | ---------------------------- | -----------: |
| `AGENTS.md`                                | Repo-wide Codex/agent policy |       medium |
| `apps/api/AGENTS.md`                       | Detailed API agent rules     | medium/large |
| `.github/instructions/api.instructions.md` | Lightweight Copilot hints    |        short |




## II - explain the general idea and architecture


### Refs
https://arxiv.org/abs/2603.26524


## III - about retrieaval approach in general and in this project
## IV - talk about security microvm and observability
## V - show the project and show how to run the memory engine in small projects using the custom prompts
## VI - tips and tricks

