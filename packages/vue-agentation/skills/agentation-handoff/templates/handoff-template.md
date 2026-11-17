# {Page/Feature name} handoff

> **Prototype:** [{pathname}]({pathname}) · **Date:** {date}

## Measurements                                 <!-- ALL depths -->

![Spacing overview](url-or-path)

![Detail spacing](url-or-path)

<!-- Replace url-or-path with an image URL (Figma, uploaded screenshot, etc.) or a local path like ./assets/{slug}/spacing.png -->

## Component pick-list                          <!-- ALL depths -->

| Component | Usage | Props | Notes |
|---|---|---|---|
| `{HComponent}` | {usage} | `{key props}` | {notes or —} |

## What's new / non-standard                    <!-- ALL depths, when novel elements exist -->

### {Element name — readable, not CSS selector}

{annotation body — only what's NOT obvious from the prototype}

> 📷 Add screenshot: {element in context}

## New assets                                   <!-- ALL depths, when asset notes exist -->

| Asset | Type | Status | Notes |
|---|---|---|---|
| `{asset-name}` | Icon / Illustration | Export needed | {notes} |

<!-- ===== STANDARD + FULL only below this line ===== -->

## Main design flow, interactions & outcome     <!-- STANDARD + FULL -->

**Legend:** ➡️ = implementation spec (what to build). 🔍 = QA/QC rule (what to verify).

### Entry + eligibility

- [ ] ➡️ {When and where the flow starts; what must be true for it to start}
- [ ] 🔍 Verify the flow never starts when the trigger condition is false

### Step 1 — {Short name}

> 📷 Screenshot: {what the image shows}

**Content**

- [ ] ➡️
  > **{Title as rendered — sentence case, no `!`}**
  >
  > {Body as rendered}

**Layout**

- [ ] ➡️ {Dimensions, border radius, shadow token, spacing}

**Interactions**

- [ ] ➡️ {Primary CTA} → {outcome}
- [ ] ➡️ {ESC / click-outside behavior}

**Animation**

- [ ] ➡️ Entry: {duration + easing + what moves}

**QA**

- [ ] 🔍 Copy matches the design source exactly
- [ ] 🔍 {One verification assertion specific to this step}

### Terminal state

- [ ] ➡️ {What the user sees on success; any persisted state}
- [ ] 🔍 Verify {state persists / does not replay}

## Empty state                                  <!-- STANDARD (light) + FULL -->

> 📷 Screenshot: empty state

**Content**

- [ ] ➡️
  > **{Headline — sentence case, no `!`}**
  >
  > {1-2 sentence description}

**Trigger**

- [ ] ➡️ Shows when {condition}

**Interactions**

- [ ] ➡️ CTA: `{verb-first, ≤3 words}` → {outcome}

**QA**

- [ ] 🔍 Does not appear when {inverse condition}
- [ ] 🔍 No `please`, `sorry`, or `!` in the copy

## Error cases                                  <!-- STANDARD (light) + FULL -->

- [ ] ➡️ Failure: {what can go wrong}. Copy: `"{title — sentence case, no !}"`. Recovery: {action}
- [ ] ➡️ Required fields highlighted on submit; cursor placed on first error
- [ ] 🔍 Force each failure mode and confirm copy and recovery match this spec

## Edge cases                                   <!-- STANDARD + FULL, from edge-case notes -->

- [ ] ➡️ Long text: {truncation rule — ellipsis, tooltip, scroll}
- [ ] ➡️ Zero / one / many: {behavior per cardinality}
- [ ] ➡️ Overflow / scrolling: {horizontal? vertical?}
- [ ] ➡️ Stale data / concurrent edits: {refresh + conflict strategy}
- [ ] 🔍 Resize, overflow, and concurrency cases behave as specified

## UX Writing                                   <!-- STANDARD (standard checks) + FULL -->

- [ ] 🔍 Sentence case on all titles; no `!` anywhere
- [ ] 🔍 Contractions used where natural (`can't`, `don't`, `you're`)
- [ ] 🔍 No `please`, `sorry`, `oops`, `whoops`
- [ ] 🔍 Buttons are verb-first, ≤3 words
- [ ] 🔍 Tooltips and labels are sentence case, no trailing period

## Accessibility                                <!-- STANDARD + FULL, from accessibility notes -->

- [ ] ➡️ {aria-label / role / keyboard requirement}
- [ ] 🔍 {Contrast, focus, screen-reader verification}

<!-- ===== FULL only below this line ===== -->

## Permission                                   <!-- FULL -->

- [ ] ➡️ {Persona — Viewer}: {can / can't do}
- [ ] ➡️ {Persona — Editor}: {can / can't do}
- [ ] ➡️ Denied-access feedback: `"{message}"`
- [ ] ➡️ Disabled controls show hover tooltip explaining why
- [ ] 🔍 Each persona sees the specified affordances

## Performance                                  <!-- FULL -->

- [ ] ➡️ Loading state shown for async operations
- [ ] 🔍 No noticeable lag on user interactions
- [ ] 🔍 Initial load is acceptable

## ❓ Assumed (needs validation)                <!-- FULL -->

- [ ] {assumption 1}

## Coverage report                              <!-- FULL only -->

### Design checklist

| Heuristic | Status | Notes |
|---|---|---|
| 🧠 Recognition rather than recall | ✅ / ⚠️ / ❌ | {notes} |
| ▶️ Flexibility and efficiency | ✅ / ⚠️ / ❌ | {notes} |
| ✏️ Aesthetic and minimalist design | ✅ / ⚠️ / ❌ | {notes} |
| 🦴 Help users recognize, diagnose, recover from errors | ✅ / ⚠️ / ❌ | {notes} |
| 📋 Help and documentation | ✅ / ⚠️ / ❌ | {notes} |
| 🚀 Onboarding | ✅ / ⚠️ / ❌ | {notes} |
| ✏️ UX Writing | ✅ / ⚠️ / ❌ | {notes} |
| 🔍 Accessibility & Readability | ✅ / ⚠️ / ❌ | {notes} |
| 🖥️ Interaction | ✅ / ⚠️ / ❌ | {notes} |
| 🏛️ Layout & Hierarchy | ✅ / ⚠️ / ❌ | {notes} |
| 🧩 Design System | ✅ / ⚠️ / ❌ | {notes} |

### Writing guideline

| Rule | Status |
|---|---|
| Sentence case | ✅ / ⚠️ / ❌ |
| No `!` | ✅ / ⚠️ / ❌ |
| Contractions | ✅ / ⚠️ / ❌ |
| Word list adherence | ✅ / ⚠️ / ❌ |
| Message-type templates | ✅ / ⚠️ / ❌ / N/A |
| Active voice | ✅ / ⚠️ / ❌ |

### Summary

- ✅ Addressed: {count} · ⚠️ Partial: {count} · ❌ Missing: {count} · ❓ Assumed: {count}
