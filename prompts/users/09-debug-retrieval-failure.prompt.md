# Prompt: Debug Retrieval Failure

Use when expected memory was not retrieved, irrelevant memory was retrieved, or ranking looked wrong.

```text
Debug this team-memory retrieval failure.

Expected behavior:

---
DESCRIBE WHAT SHOULD HAVE BEEN RETRIEVED
---

Actual behavior:

---
DESCRIBE WHAT WAS RETRIEVED OR MISSING
---

Query:

---
PASTE QUERY HERE
---

Scope:
- team:
- project:
- user/caller:
- memory types:
- freshness:
- include deprecated? yes/no

Available retrieval trace, if any:

---
PASTE RETRIEVAL TRACE HERE
---

Analyze:
1. Query intent.
2. Lexical retrieval behavior.
3. Dense retrieval behavior.
4. Fusion/reranking behavior.
5. Scope and authorization filtering.
6. Deduplication.
7. Context packing.
8. Possible index/chunking issue.

Return:

{
  "likely_failure_layer": "query_analysis | lexical | dense | fusion | reranking | scope | deduplication | context_packing | indexing | chunking",
  "evidence": [],
  "recommended_fix": "",
  "tests_to_add": [],
  "risk_notes": []
}
```
