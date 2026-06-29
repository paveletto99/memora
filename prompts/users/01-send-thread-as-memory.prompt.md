# Prompt: Send Thread as Team Memory

Use when a team member wants to submit an LLM thread, chat session, or work session as candidate team memory.

```text
I want to submit this thread as a candidate memory for the team context engine.

Analyze the thread and extract only durable, reusable team knowledge.

Do not treat the whole thread as memory.
Do not include temporary reasoning, irrelevant exploration, personal notes, secrets, credentials, or private information.
Do not create approved memory. Create draft memory candidates only.

Extract candidate memories using these types:

- decision
- procedure
- project_fact
- coding_convention
- failure_lesson
- prompt_pattern
- skill_candidate
- open_question

Return JSON with this shape:

{
  "artifact": {
    "title": "",
    "source_type": "llm_thread",
    "submitted_by": "",
    "team": "",
    "project": "",
    "suggested_visibility": "private | team | org"
  },
  "candidate_memories": [
    {
      "type": "",
      "title": "",
      "summary": "",
      "body": "",
      "scope": "private | team | org",
      "project": "",
      "confidence": "low | medium | high",
      "source_span": "",
      "reason_to_save": "",
      "possible_conflicts": [],
      "risk_flags": []
    }
  ],
  "rejected_content": [
    {
      "reason": "",
      "description": ""
    }
  ],
  "review_notes": []
}

Thread follows:

---
PASTE THREAD HERE
---
```
