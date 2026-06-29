# Prompt: Report Memory Conflict

Use when a team member finds two or more memories that appear contradictory.

```text
Analyze this possible memory conflict.

Do not silently choose one memory.
Determine whether this is a real contradiction, a scope difference, a stale-memory issue, or an ambiguity.

Memory A:

---
PASTE MEMORY A
---

Memory B:

---
PASTE MEMORY B
---

Optional additional memories:

---
PASTE OTHER MEMORIES
---

Return:

{
  "conflict_type": "contradictory_decision | superseded_memory | scope_mismatch | stale_memory | ambiguous_guidance | not_a_conflict",
  "severity": "low | medium | high",
  "explanation": "",
  "recommended_action": "keep_both | deprecate_one | request_human_review | clarify_scope | merge | create_new_decision",
  "proposed_review_note": "",
  "proposed_memory_updates": []
}
```
