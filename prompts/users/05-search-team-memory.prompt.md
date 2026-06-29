# Prompt: Search Team Memory

Use when a team member wants to search approved team memory.

```text
Search approved team memory for the following question.

Use both semantic meaning and exact terms.

Return the most relevant memories with:
- memory ID
- title
- type
- summary
- relevant excerpt
- project
- confidence
- source reference
- updated timestamp
- whether there are conflicts or stale results

Do not return draft, rejected, deprecated, expired, superseded, or unauthorized memories unless I explicitly ask for them and have access.

Question:

---
WRITE QUESTION HERE
---

Scope:
- team:
- project:
- memory types, if any:
- freshness requirement, if any:
```
