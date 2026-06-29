# Prompt: Convert Decision To ADR-Style Memory

Use when a team decision should be captured in a structured, ADR-like memory.

```text
Convert this decision into a draft ADR-style memory for the team context engine.

Do not approve or index it yet.

Decision:

---
PASTE DECISION
---

Context:

---
PASTE CONTEXT
---

Options considered:

---
PASTE OPTIONS
---

Reasoning:

---
PASTE REASONING
---

Consequences:

---
PASTE CONSEQUENCES
---

Return:

{
  "candidate_memory": {
    "type": "decision",
    "title": "",
    "summary": "",
    "body": {
      "context": "",
      "decision": "",
      "options_considered": [],
      "rationale": "",
      "consequences": [],
      "scope": ""
    },
    "visibility": "private | team | org",
    "project": "",
    "confidence": "low | medium | high",
    "status": "draft",
    "possible_conflicts": [],
    "review_notes": []
  }
}
```
