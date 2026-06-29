# Prompt: Create Manual Memory

Use when a team member already knows the exact memory they want to save.

```text
Create a draft memory candidate for the team context engine.

Do not approve or index it yet.

Memory details:

- type:
  decision | procedure | project_fact | coding_convention | failure_lesson | prompt_pattern | skill_candidate | open_question

- title:
  SHORT TITLE

- summary:
  SHORT SUMMARY

- body:
  REUSABLE TEAM KNOWLEDGE

- team:
  TEAM NAME OR ID

- project:
  PROJECT NAME OR ID

- suggested visibility:
  private | team | org

- confidence:
  low | medium | high

- source:
  Explain where this memory came from.

Before creating the candidate, check whether it contains:
- secrets
- credentials
- sensitive personal data
- unsupported claims
- unclear authority
- temporary speculation

Return JSON:

{
  "candidate_memory": {
    "type": "",
    "title": "",
    "summary": "",
    "body": "",
    "team": "",
    "project": "",
    "scope": "private | team | org",
    "confidence": "low | medium | high",
    "source": "",
    "status": "draft",
    "risk_flags": [],
    "review_notes": []
  }
}
```
