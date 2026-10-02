# Acceptance criteria Markdown contract v1

This is the canonical interchange contract shared by `design-handoff`, `design-qa`, and the
transitional `agentation-handoff` skill. It is ordinary Markdown so people can read, edit, review,
and paste it into Notion without a converter.

## Criteria block

Every handoff contains this marker and table:

```md
## Acceptance criteria

Contract: `holistics-acceptance-criteria:v1`

| ID | Criterion | Origin | Source | Approval |
|---|---|---|---|---|
| AC-001 | After confirmation, the saved view is removed and no longer appears in the list. | `sourced` | [Delete-view brief](docs/delete-view.md#behavior) | `approved` |
| AC-002 | If deletion fails, the view remains and an error explains how to retry. | `inferred` | Inferred from the failure state discussed during handoff | `proposed` |
```

### Field rules

- **ID:** unique within the handoff and formatted `AC-001`, `AC-002`, and so on. Keep an ID when
  wording becomes clearer without changing the behavior. Assign new IDs when one criterion is
  split or its behavior changes.
- **Criterion:** one observable behavior with enough context to test. Do not combine unrelated
  outcomes in one row.
- **Origin:** `sourced` when a provided source states the behavior; `inferred` when the handoff
  author derived it. Never present an inference as sourced.
- **Source:** any human-readable citation the user provides: conversation, interview answer, local
  file and heading, URL, Notion page, issue, screenshot, recording and timestamp, prototype,
  Figma node, Agentation note, or another source. Use multiple links or citations when needed.
- **Approval:** `proposed` or `approved`. New and changed inferences start as `proposed`.
  `design-qa` tests only `approved` rows.

The visible `Contract` line is the version identifier and survives Markdown import into Notion. A
consumer that does not support `v1` stops and reports the unsupported version instead of guessing.
Additive prose outside the table does not change the contract. A breaking table or vocabulary
change requires `v2`.

## QA results block

The QA report preserves criterion IDs and contains this marker and table:

```md
## Criterion results

Contract: `holistics-acceptance-results:v1`

| Criterion ID | Status | Evidence | Notes |
|---|---|---|---|
| AC-001 | `pass` | [Deletion recording](evidence/ac-001-delete-view.webm) | View disappeared after confirmation. |
| AC-002 | `blocked` | [Test notes](evidence/ac-002-notes.md) | No safe fixture can force the service failure. |
```

### Status vocabulary

- `pass`: observed behavior satisfies the criterion.
- `fail`: observed behavior contradicts the criterion.
- `blocked`: testing could not proceed because a prerequisite or reachable state was missing.
- `unavailable`: the requested source, environment, or capability could not be accessed.
- `untested`: no verification attempt was made.

Evidence is a human-readable link or citation to a screenshot, recording, log, trace, source, or
test note. A `pass` or `fail` result requires evidence. `blocked`, `unavailable`, and `untested`
must explain why in Notes. QA reports do not change the approval or wording of the source criteria.
