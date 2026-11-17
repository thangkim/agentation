# Output Conventions

## Slug

For a pathname:
- `/` → `index`
- `/examples/reporting` → `examples__reporting`
- lowercase all segments
- replace non `[a-z0-9-]` with `-`
- strip leading/trailing dashes per segment
- join route segments with `__`

## Canonical Files

Write human-owned files under:

```text
docs/handoff/{date}-{pathname-slug}.md
docs/handoff/.packets/{pathname-slug}.json
```

Use `YYMMDD` or project-standard date format for `{date}`.

## Runtime Mirror

Mirror browser-readable files under:

```text
public/handoff/{pathname-slug}.md           ← NO date prefix
public/handoff/.packets/{pathname-slug}.json
```

> [!IMPORTANT]
> The runtime path helper (`packages/vue-agentation/src/handoff/prod-paths.ts → handoffMarkdownUrlForSlug`) fetches `/handoff/{slug}.md` — **slug only, no date**. Adding `{date}-` to the public mirror breaks the toolbar's handoff-detection (`hasProdHandoffDocForPathname`) and the page silently shows "No handoff docs on this page". Any public file matching `^\d{4}-\d{2}-\d{2}-.*\.md$` is incorrect — rename to drop the date prefix.

**Common mistake:** copying the canonical filename (which IS dated) into the public mirror. The canonical and mirror filenames differ — only the canonical gets dated.

The prod toolbar opens:

```text
/handoff-docs/{pathname-slug}
```

The markdown page fetches:

```text
/handoff/{pathname-slug}.md
```

The read-only overlay fetches:

```text
/handoff/.packets/{pathname-slug}.json
```

## Safety

Before writing:
- Resolve output path against the project root.
- Assert canonical markdown stays inside `docs/handoff/`.
- Assert canonical packet stays inside `docs/handoff/.packets/`.
- Assert public markdown stays inside `public/handoff/`.
- Assert public packet stays inside `public/handoff/.packets/`.
- Reject path traversal instead of sanitizing after the fact.
