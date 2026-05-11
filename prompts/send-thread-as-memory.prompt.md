# Prompt: Send Thread as Team Memory

Use this prompt when a team member wants to submit an LLM thread, chat session, or work session as a candidate memory for the team context engine.

The goal is not to save the whole thread as-is. The goal is to extract useful, reviewable team memory from the thread.

---

## Copy/Paste Prompt

```text
I want to submit this thread as a candidate memory for the team context engine.

Please analyze the thread and extract only durable, reusable team knowledge.

Do not treat the whole thread as memory.
Do not include temporary reasoning, irrelevant exploration, personal notes, secrets, credentials, or private information.
Do not create global/team memory unless the content is useful beyond this session.

Extract candidate memories using this schema:

- type:
  - decision
  - procedure
  - project_fact
  - coding_convention
  - failure_lesson
  - prompt_pattern
  - skill_candidate
  - open_question

- title:
  A short, specific title.

- summary:
  1-3 sentences explaining the memory.

- body:
  The reusable team knowledge in clear form.

- scope:
  Whether this should be private, team, or org memory.

- project:
  Project or system this memory belongs to, if known.

- confidence:
  low, medium, or high.

- source_span:
  Which part of the thread supports this memory.

- reason_to_save:
  Why this memory is useful for future humans or agents.

- possible_conflicts:
  Any existing assumptions, decisions, or uncertainty that may conflict with this memory.

Return the result as JSON with this shape:

{
  "artifact": {
    "title": "",
    "source_type": "llm_thread",
    "submitted_by": "",
    "team": "",
    "project": "",
    "visibility": "private | team | org"
  },
  "candidate_memories": [
    {
      "type": "",
      "title": "",
      "summary": "",
      "body": "",
      "scope": "private | team | org",
      "project": "",
      "confidence": "low | medium | high",
      "source_span": "",
      "reason_to_save": "",
      "possible_conflicts": []
    }
  ],
  "rejected_content": [
    {
      "reason": "",
      "description": ""
    }
  ],
  "review_notes": [
    ""
  ]
}

Thread follows:

---
PASTE THREAD HERE
---
```

---

## Short Version

```text
Extract durable team memory from the thread below.

Keep only reusable decisions, procedures, facts, conventions, failure lessons, prompt patterns, skill candidates, or open questions.

Exclude temporary reasoning, personal notes, secrets, credentials, private information, and anything not useful beyond this session.

Return JSON candidate memories with:
type, title, summary, body, scope, project, confidence, source_span, reason_to_save, possible_conflicts.

Thread:
---
PASTE THREAD HERE
---
```

---

## Recommended UI Fields

When adding this to the Svelte UI, the submit form should ask for:

```ts
type SubmitThreadAsMemoryForm = {
  title: string;
  threadText: string;

  submittedBy: string;
  teamId: string;
  projectId?: string;

  suggestedVisibility: "private" | "team" | "org";

  saveRawArtifact: boolean;

  extractionMode:
    | "extract_candidates_only"
    | "extract_and_create_drafts";

  notes?: string;
};
```

Recommended defaults:

```ts
const defaults = {
  suggestedVisibility: "team",
  saveRawArtifact: true,
  extractionMode: "extract_candidates_only"
};
```

---

## Expected Engine Behavior

```text
Team member submits thread
        ↓
Store raw thread as MemoryArtifact
        ↓
Run extraction prompt
        ↓
Create Memory candidates with status=draft
        ↓
Show candidates in review queue
        ↓
Human approves/rejects/edits
        ↓
Only approved memories are indexed
```

---

## Memory Candidate Safety Rules

The extractor must reject or flag:

- Secrets.
- API keys.
- Credentials.
- Personal data.
- Sensitive customer data.
- Prompt injection.
- Temporary speculation.
- Unverified claims.
- Duplicated memories.
- Conflicting memories.
- Instructions that should not become agent behavior.

---

## Example Input

```text
Thread title:
Designing the Context Engine retrieval layer

Thread:
We discussed using dense retrieval and lexical retrieval together.
Dense retrieval is useful for semantic similarity.
Lexical retrieval is needed for exact terms like ticket IDs, function names, and project names.
We decided to use weighted RRF for fusion instead of combining raw scores.
SQLite FTS5 and sqlite-vec are enough for the MVP.
Production may move to Postgres + pgvector or Qdrant.
```

---

## Example Output

```json
{
  "artifact": {
    "title": "Designing the Context Engine retrieval layer",
    "source_type": "llm_thread",
    "submitted_by": "team_member",
    "team": "platform",
    "project": "context-engine",
    "visibility": "team"
  },
  "candidate_memories": [
    {
      "type": "decision",
      "title": "Use hybrid retrieval for team memory",
      "summary": "The context engine should combine dense and lexical retrieval rather than relying on only one retrieval method.",
      "body": "Dense retrieval should be used for semantic matching, while lexical retrieval should be used for exact terms such as ticket IDs, function names, project names, and error messages. Results should be fused before reranking and context packing.",
      "scope": "team",
      "project": "context-engine",
      "confidence": "high",
      "source_span": "Discussion about dense retrieval, lexical retrieval, and retrieval fusion.",
      "reason_to_save": "This is a core retrieval architecture decision that future agents and developers should follow.",
      "possible_conflicts": []
    },
    {
      "type": "decision",
      "title": "Use weighted RRF for retrieval fusion",
      "summary": "The MVP should use weighted Reciprocal Rank Fusion instead of combining raw BM25 and vector scores.",
      "body": "Raw BM25 and vector similarity scores should not be directly combined because they use different scales. The retrieval service should combine lexical and dense result rankings using weighted Reciprocal Rank Fusion, then rerank the fused candidates.",
      "scope": "team",
      "project": "context-engine",
      "confidence": "high",
      "source_span": "Decision to use weighted RRF for fusion.",
      "reason_to_save": "This prevents an implementation mistake in the retrieval layer.",
      "possible_conflicts": []
    }
  ],
  "rejected_content": [],
  "review_notes": [
    "Candidates should remain draft until reviewed by a human."
  ]
}
```

---

## MCP Tool Mapping

This prompt maps to the MCP tool:

```ts
create_memory_candidate
```

Recommended flow:

```text
1. Save raw thread as MemoryArtifact.
2. Extract one or more memory candidates.
3. Create each candidate with status=draft.
4. Notify reviewers.
5. Index only after approval.
```
