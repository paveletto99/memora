# Prompt: Cleanup Duplicate Memories

Use when several memories seem redundant or overlapping.

```text
Analyze these memories for duplication or overlap.

Do not delete anything.
Recommend whether to keep all, merge, deprecate duplicates, or clarify scope.

Memories:

---
PASTE MEMORIES HERE
---

Return:

{
  "duplicate_assessment": "no_duplicates | partial_overlap | duplicates_found",
  "recommended_action": "keep_all | merge | deprecate_duplicates | clarify_scope | request_human_review",
  "canonical_memory": "",
  "memories_to_deprecate": [],
  "proposed_merged_memory": {
    "type": "",
    "title": "",
    "summary": "",
    "body": "",
    "confidence": "low | medium | high"
  },
  "review_notes": []
}
```
