# Prompt: Deprecate Stale Memory

Use when an approved memory may be outdated, superseded, or no longer safe to retrieve by default.

```text
Evaluate whether this memory should be deprecated.

Do not delete the memory.
Recommend whether it should remain active, be deprecated, or be superseded by a new memory.

Memory:

---
PASTE MEMORY HERE
---

Reason for review:

---
EXPLAIN WHY IT MAY BE STALE
---

Related newer memories or evidence:

---
PASTE RELATED EVIDENCE
---

Return:

{
  "recommendation": "keep_active | deprecate | supersede | request_more_evidence",
  "reason": "",
  "risk_if_kept_active": "",
  "risk_if_deprecated": "",
  "proposed_deprecation_note": "",
  "proposed_superseding_memory": {
    "type": "",
    "title": "",
    "summary": "",
    "body": "",
    "confidence": "low | medium | high"
  }
}
```
