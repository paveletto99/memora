# MEMORA
Build a governed team-memory operating layer for agents and humans.

A shared memory control plane that turns valuable LLM work sessions into governed, versioned, retrievable context for humans, agents, and reusable skills.

For MCP setup and usage, see [packages/mcp/README.md](packages/mcp/README.md).

## Slide Deck Generator

This workspace includes a TypeScript/PptxGenJS generator for the Team Context Engine presentation.

Input:

```text
docs/slides/team_context_engine_deck.json
```

Output:

```text
docs/slides/output/deck.pptx
```

Install dependencies, build the TypeScript project, and generate the editable PowerPoint deck:

```bash
pnpm install
npm run build
npm run generate
```

The generator validates the deck JSON before writing the file and reports clear field-level errors when required theme settings, slide types, or template data are missing. The produced deck uses a 16:9 widescreen layout, reusable templates, speaker notes, theme colors, and automatic slide numbers after the title slide.

## Why MEMORA?

Teams are building agents that can read and write to shared memory, but the memory is often noisy, repetitive, private by accident, and contains outdated reasoning. MEMORA provides a control plane for teams to govern their shared memory, distill it into approved, typed, versioned memory objects, and make it safely retrievable for agents and humans.
