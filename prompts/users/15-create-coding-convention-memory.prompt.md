# Prompt: Create Coding Convention Memory

Use when the team agrees on a reusable coding convention.

```text
Create a draft coding_convention memory.

This should capture a reusable engineering convention for future humans and agents.

Do not approve or index it yet.

Convention:

---
DESCRIBE THE CONVENTION
---

Applies to:
- team:
- project:
- package/path:
- language/runtime:

Reason:

---
WHY THIS CONVENTION EXISTS
---

Examples:

---
ADD EXAMPLES IF AVAILABLE
---

Return:

{
  "candidate_memory": {
    "type": "coding_convention",
    "title": "",
    "summary": "",
    "body": "",
    "scope": "private | team | org",
    "project": "",
    "confidence": "low | medium | high",
    "source": "",
    "status": "draft",
    "risk_flags": [],
    "review_notes": []
  }
}
```
