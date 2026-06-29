# Prompt: Onboard Me To Project Memory

Use when a new teammate or agent needs an overview of a project from approved team memory.

```text
Use approved team memory to onboard me to this project.

Retrieve relevant approved memories and produce a concise onboarding brief.

Do not use draft, rejected, deprecated, expired, superseded, or unauthorized memory.

Project:

---
PROJECT NAME OR ID
---

Focus areas, if any:

---
FOCUS AREAS
---

Return:

{
  "project_overview": "",
  "key_decisions": [],
  "important_procedures": [],
  "coding_conventions": [],
  "known_failure_lessons": [],
  "open_questions": [],
  "skills_to_use": [],
  "risks_or_conflicts": [],
  "source_memory_ids": []
}
```
