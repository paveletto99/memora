---
applyTo: "apps/api/**"
---

# API Copilot Instructions

For files under `apps/api/**`, follow:

1. Root `AGENTS.md`
2. `apps/api/AGENTS.md`
3. Existing API patterns in this directory

## Key reminders

- GraphQL is for UI/admin workflows, not agent workflows.
- Keep resolvers thin.
- Validate inputs.
- Resolve caller identity and scope before accessing memory.
- Enforce authorization in API/service code, not only in UI.
- Delegate domain rules to `packages/core`.
- Delegate persistence to `packages/db`.
- Delegate retrieval logic to `packages/retrieval`.
- Do not expose raw database rows.
- Do not create unscoped memory/artifact/search queries.
- Do not approve memory as a side effect of upload, preview, extraction, or search.

For non-trivial API changes, include tests and note API compatibility risks.