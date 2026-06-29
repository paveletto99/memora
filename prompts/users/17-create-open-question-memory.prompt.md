# Prompt: Create Open Question Memory

Use when the team identifies a decision or uncertainty that should be tracked.

```text
Create a draft open_question memory.

The memory should capture an unresolved question that future humans or agents should know about.

Question:

---
WRITE QUESTION
---

Context:

---
WHY THIS MATTERS
---

Known constraints:

---
LIST CONSTRAINTS
---

Possible options:

---
LIST OPTIONS IF KNOWN
---

Return:

{
  "candidate_memory": {
    "type": "open_question",
    "title": "",
    "summary": "",
    "body": "",
    "scope": "private | team | org",
    "project": "",
    "confidence": "low | medium | high",
    "source": "",
    "status": "draft",
    "review_notes": []
  }
}
```
