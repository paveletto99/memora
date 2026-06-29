# Prompt: Audit Agent Memory Usage

Use when a team wants to inspect which memories an agent used and whether they were appropriate.

```text
Audit this agent's memory usage.

Check whether the retrieved memories were:
- authorized
- approved
- relevant
- current
- not expired
- not superseded
- not deprecated unless explicitly allowed
- not conflicting without mention
- used as context rather than instruction

Task:

---
PASTE AGENT TASK
---

Agent output:

---
PASTE AGENT OUTPUT
---

Retrieved ContextPacket or memory list:

---
PASTE RETRIEVED MEMORY CONTEXT
---

Retrieval trace, if available:

---
PASTE RETRIEVAL TRACE
---

Return:

{
  "overall_assessment": "pass | warning | fail",
  "issues": [
    {
      "severity": "low | medium | high",
      "type": "authorization | relevance | staleness | conflict | hallucination | instruction_confusion | missing_memory",
      "description": "",
      "evidence": "",
      "recommended_fix": ""
    }
  ],
  "memories_used_correctly": [],
  "memories_used_incorrectly": [],
  "tests_or_monitors_to_add": []
}
```
