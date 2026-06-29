# Prompt: Generate Skill From Approved Memories

Use when the team wants to convert approved memories into a reusable skill.

```text
Generate a draft skill from approved team memories.

The skill should be reusable by agents and humans.

Do not publish the skill.
Create a draft only.

Use only approved, authorized, active memories.
Exclude deprecated, rejected, expired, superseded, stale, or conflicting memories unless needed for context.

Skill objective:

---
DESCRIBE THE OBJECTIVE HERE
---

Return:

{
  "skill": {
    "name": "",
    "version": "0.1.0",
    "status": "draft",
    "description": "",
    "trigger": "",
    "required_inputs": [],
    "procedure": [],
    "output_contract": {},
    "memory_usage_policy": "",
    "evaluation_notes": [],
    "source_memory_ids": []
  },
  "excluded_memories": [
    {
      "memory_id": "",
      "reason": ""
    }
  ],
  "review_notes": []
}
```
