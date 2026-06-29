# Prompt: Improve Memory Quality

Use when a memory exists but is too vague, too long, too raw, or hard for agents to use.

```text
Improve this memory candidate or approved memory for clarity and retrieval quality.

Do not change the meaning.
Do not remove important provenance.
Do not approve or publish anything.

Improve:
- title specificity
- summary clarity
- body structure
- memory type
- scope
- confidence
- retrieval-friendly wording
- source reference clarity

Memory:

---
PASTE MEMORY HERE
---

Return:

{
  "improved_memory": {
    "type": "",
    "title": "",
    "summary": "",
    "body": "",
    "scope": "private | team | org",
    "confidence": "low | medium | high"
  },
  "changes_made": [],
  "risks_or_uncertainties": [],
  "review_notes": []
}
```
