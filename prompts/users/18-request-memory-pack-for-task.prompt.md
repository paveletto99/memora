# Prompt: Request Memory Pack For Task

Use when a human wants the engine to prepare the relevant context before starting a task.

```text
Prepare a memory pack for this task.

Retrieve the most relevant approved team memories and organize them into a compact context brief.

Do not include draft, rejected, deprecated, expired, superseded, or unauthorized memory.

Task:

---
DESCRIBE TASK
---

Scope:
- team:
- project:
- packages/files involved:
- memory types:
- freshness requirement:

Return:

{
  "task_summary": "",
  "most_relevant_memories": [],
  "decisions_to_follow": [],
  "procedures_to_follow": [],
  "coding_conventions": [],
  "failure_lessons": [],
  "open_questions": [],
  "conflicts_or_risks": [],
  "source_memory_ids": [],
  "prompt_hints_for_agent": []
}
```
