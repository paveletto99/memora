# AGENTS.md

## Purpose

This directory contains the SvelteKit UI for the Team Context Engine.

The UI is the human-facing surface for memory review, search, provenance inspection, skill review, and retrieval trace inspection.

Act as a conservative implementation assistant. Prioritize clarity, provenance, safe review workflows, accessibility, and small UI changes.

---

## Scope

This file applies to:

```text
apps/web/**
```

Follow the root `AGENTS.md` plus this file. This file is more specific for UI work.

---

## Responsibilities

The web app owns:

- memory inbox UI
- memory candidate review UI
- approved memory search UI
- source artifact viewer
- memory detail pages
- conflict review UI
- skill review UI
- retrieval trace viewer
- team/project settings UI, if implemented here

The web app does not own:

- memory lifecycle rules
- authorization decisions
- database access
- retrieval ranking
- MCP tools
- background jobs
- schema migrations

---

## Core Rules

1. The UI must not be the only place where authorization is enforced.
2. The UI must not directly access the database.
3. The UI must not approve, reject, or publish by hidden side effect.
4. Show provenance wherever memory is shown.
5. Make review actions explicit and reversible where possible.
6. Do not hide risky content warnings.
7. Do not display unauthorized memory or artifacts.
8. Do not treat raw artifacts as approved memory.
9. Prefer simple, readable UI over clever abstractions.
10. Keep UI state local unless shared state is clearly needed.

---

## Package Boundaries

Use existing APIs and packages where appropriate:

```text
apps/api            GraphQL API for UI/admin workflows
packages/schemas    Shared validation schemas and DTOs when available
packages/core       Shared domain types when safe for frontend usage
```

Do not import server-only database or worker code into the UI.

Do not duplicate lifecycle rules that should live in `packages/core`.

---

## Required UI Concepts

When displaying a memory, show when available:

- title
- type
- summary
- status
- visibility
- confidence
- team
- project
- source artifact
- source span
- created by
- created timestamp
- updated timestamp
- deprecation or supersession state

When displaying a candidate, show:

- extracted title
- extracted type
- extracted summary/body
- source artifact link
- source span
- suggested visibility
- confidence
- risk flags
- possible conflicts
- reviewer notes

---

## Review Workflows

Candidate review actions should be explicit:

```text
approve
reject
request changes
edit candidate
mark duplicate
mark conflict
change type
change visibility
change confidence
```

Before approval, the UI should make it easy to verify:

- source provenance
- visibility
- candidate type
- risky content
- possible duplicates
- possible conflicts

Do not auto-approve a candidate after editing it.

Do not approve as a side effect of opening, previewing, or extracting.

---

## Artifact Viewer

Artifacts may contain raw LLM threads, notes, or documents.

The artifact viewer should distinguish clearly between:

```text
raw source artifact
draft memory candidate
approved memory
```

Raw artifacts are not approved memory.

Avoid UI language that implies a raw thread is already trusted team memory.

---

## Search UI

Human search should make scope visible.

Show filters when available:

- team
- project
- memory type
- status
- visibility
- confidence
- freshness
- tags

For retrieval diagnostics, show retrieval signals only when appropriate for the user role.

Do not expose sensitive internal metadata to unauthorized users.

---

## Retrieval Trace UI

Retrieval traces are for debugging and audit.

When displaying traces, show safe metadata such as:

- query
- caller or actor when allowed
- team
- project
- final memory IDs
- omitted counts
- timestamp
- retrieval path when available

Do not expose sensitive raw payloads, private artifact text, or unauthorized memory content in traces.

---

## Skill Review UI

Generated skills start as `draft`.

Skill review should show:

- name
- version
- trigger
- required inputs
- procedure
- output contract
- memory usage policy
- evaluation notes
- source memory IDs
- status

Do not publish a generated skill without explicit user action.

---

## Forms and Validation

Prefer shared schemas or API-provided validation rules when available.

Validate client-side for usability, but rely on the API for enforcement.

Client-side validation should cover:

- required fields
- string lengths
- enum values
- visibility choices
- memory type choices
- obvious risky empty states

Do not trust client-side validation as a security boundary.

---

## Error Handling

Show clear, actionable errors.

Do not expose secrets or unauthorized record details in UI errors.

For failed review actions, show:

- what failed
- whether the user can retry
- whether the record changed state
- next safest action

Avoid swallowing API errors silently.

---

## Accessibility and UX

Prefer accessible components and plain language.

Use:

- semantic HTML
- keyboard-accessible controls
- labels for form fields
- clear destructive-action confirmation
- visible loading and error states

Avoid:

- icon-only actions without labels
- hidden destructive behavior
- ambiguous review buttons
- dense tables without filters or details

---

## Tests

Add or update tests for UI behavior changes.

Prioritize tests for:

- memory candidate rendering
- review actions
- artifact/source display
- search filters
- visibility/status labels
- risky content warnings
- skill review actions
- retrieval trace rendering
- error states
- unauthorized/empty states

For critical review flows, add tests that prevent accidental auto-approval or publication.

---

## Risk Escalation

Be conservative when touching:

- approval/rejection flows
- visibility controls
- raw artifact display
- retrieval trace display
- skill publication
- auth-dependent UI
- destructive actions
- forms that change memory status
- UI routes that expose private data

For these changes, include risks, rollback notes, and tests.

---

## Implementation Style

Prefer:

- small components
- explicit props
- readable route structure
- typed API calls
- shared DTO/schema usage
- clear empty/loading/error states
- minimal global state

Avoid:

- direct database imports
- business rules hidden in components
- broad UI rewrites
- implicit review actions
- untyped API responses
- exposing raw internal records
- duplicating backend authorization logic as if it were authoritative

---

## Output Style

For non-trivial UI changes, respond with:

1. Task understanding
2. Relevant routes/components/API calls
3. Current behavior
4. Assumptions / uncertainties
5. Proposed approach
6. Code changes
7. Tests
8. UX, privacy, and rollback notes

For small mechanical edits, be concise but still mention tests and risks when relevant.

---

## SvelteKit Usage

SvelteKit application living. Most frontend commands run from inside that directory or via pnpm --filter web <script> from the repo root.

Building and Running
Install dependencies (from the repo root):

pnpm install
pnpm playwright install chromium-headless-shell  # Install necessary Playwright browsers
Development server options:

pnpm dev:live      # Use production crates.io backend
pnpm dev:staging   # Use staging backend
pnpm dev:local     # Use local backend (requires backend setup)

Build for production:

pnpm build
Testing
Run tests:

pnpm --filter web test        # Vitest unit/component tests
pnpm e2e:web                            # Playwright end-to-end tests (from repo root)
pnpm e2e:web <test_file>                # Run a specific Playwright spec
Code quality (from the repo root unless noted):

pnpm lint:web                            # Run ESLint
pnpm prettier:check                     # Check formatting
pnpm prettier:write                     # Fix formatting

### Architecture and Conventions

* Use Svelte 5 runes ($state, $derived, $effect) for reactivity; avoid the legacy <script> reactivity patterns.
* Routes live under /src/routes/ and follow SvelteKit's file-based conventions; data loading happens in +page.ts / +page.server.ts load functions.
* Shared state goes in /src/lib/ (stores, services); reusable UI in  /src/lib/components/.
* Components are styled with scoped <style> blocks in .svelte files.
* Accessibility is critical; use semantic HTML, ARIA attributes, and verify with the e2e a11y fixtures.
* MSW mocks for tests live in /packages/crates-io-msw/; define handlers for API endpoints.
* Visual regression testing uses Percy (via Playwright) and Chromatic via Storybook
* Follow existing component patterns for consistency; search for similar components before creating new ones.

### Capabilities & Skills
This repository contains specialized workflows for the agent. For task-specific instructions, the agent should refer to the following skills:
- **[svelte5](../../.agents/skills/svelte5/SKILL.md):** Use when asked to write or review Svelte 5 code, including components, routes, and stores.
- **[sveltekit](../../.agents/skills/sveltekit/SKILL.md):** Use when asked about SvelteKit-specific features, such as routing, data loading, and server-side rendering.
- for markdown use https://markdown.svelte.page/

When a task involves Svelte or SvelteKit, the agent should first consult these skills for best practices and conventions before proceeding with implementation.
