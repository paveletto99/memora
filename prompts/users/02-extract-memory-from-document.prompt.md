# Prompt: Extract Memory From Document

Use when converting documentation, meeting notes, ADRs, markdown files, or project notes into draft memory candidates.

```text
Extract durable team memory from the document below.

The goal is to create draft memory candidates for the team context engine.

Only extract knowledge that is reusable by future humans or agents.

Good candidates include:
- decisions
- procedures
- project facts
- coding conventions
- failure lessons
- prompt patterns
- skill candidates
- open questions

Exclude:
- temporary discussion
- duplicated content
- unsupported claims
- secrets
- credentials
- sensitive personal data
- sensitive customer data
- content that should not be shared

Return JSON:

{
  "artifact": {
    "title": "",
    "source_type": "document",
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
  "rejected_content": [],
  "review_notes": []
}

Document follows:

---
PASTE DOCUMENT HERE
---
```
