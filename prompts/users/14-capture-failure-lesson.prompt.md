# Prompt: Capture Failure Lesson

Use after debugging an incident, failed implementation, broken retrieval, bad prompt, or wrong architectural choice.

```text
Create a draft failure_lesson memory from this experience.

The lesson should help future humans or agents avoid repeating the same mistake.

Do not approve or index it yet.

Incident or failure:

---
DESCRIBE WHAT HAPPENED
---

Root cause:

---
DESCRIBE ROOT CAUSE
---

Fix or mitigation:

---
DESCRIBE FIX
---

What future agents should know:

---
DESCRIBE REUSABLE LESSON
---

Return:

{
  "candidate_memory": {
    "type": "failure_lesson",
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
