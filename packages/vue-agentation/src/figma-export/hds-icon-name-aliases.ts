// =============================================================================
// HDS icon name aliases — codebase/catalog name → literal Figma component name.
//
// HDS_ICON_LIBRARY is keyed by the Figma component's literal name (preserving
// spaces around slashes, capitalization, and any legacy spellings). The
// codebase passes <HIcon name="..."> values matching the consumer-friendly
// catalog convention from `.claude/skills/holistics-ds/references/icon-catalog.md`.
//
// This table reconciles the two. When `findRegisteredMapping` resolves an
// HIcon node, it first checks this map; if a hit is found, the aliased name
// is what it looks up in HDS_ICON_LIBRARY. Falls through to the raw library
// lookup if no alias matches.
//
// Sources of truth used to verify each entry:
//   - Figma file: Design System: Components (RrumCUwk03DcAj8EFQon7av9)
//   - `@holistics/icon` package: `node_modules/@holistics/icon/src/constants/icons.ts`
//   - Catalog: `.claude/skills/holistics-ds/references/icon-catalog.md`
//
// Categories of mismatch handled below:
//   1. Spaces around slashes — Figma uses `"foo / bar / solid"`, catalog uses `foo/bar/solid`.
//   2. Namespace remap — catalog `ds/*` → Figma `data-source / *`.
//   3. Capitalization — catalog `onboarding/chat` → Figma `onboarding / Chat`.
//   4. Legacy renames — `chart/heatmap` → `chart/heat-map`, etc.
//   5. Semantic fallbacks — `warning` → `alert / warning / solid`.
// =============================================================================

export const HDS_ICON_NAME_ALIASES: Record<string, string> = {
  // ── Spaces around slashes ───────────────────────────────────────────────
  // Figma names with `" / "` separators; catalog uses tight slashes.
  'ai/solid': 'ai / solid',
  'ai/sparkle-solid': 'ai / solid',
  'alert/info/solid': 'alert / info / solid',
  'alert/warning/solid': 'alert / warning / solid',
  'ban/light': 'ban / light',
  'bolt/filled/solid': 'bolt / filled / solid',
  'brush-filled/solid': 'brush-filled / solid',
  'building/light': 'building / light',
  'custom-view/light': 'custom-view / light',
  'custom-view-disabled/light': 'custom-view-disabled / light',
  'filter/solid': 'filter / solid',
  'minus-circle/solid': 'minus-circle / solid',
  'pause-circle/solid': 'pause-circle / solid',
  'play-circle/solid': 'play-circle / solid',
  'slack/color': 'slack / color',
  'star/solid': 'star / solid',
  'stop-circle/solid': 'stop-circle / solid',

  // ── Catalog short forms for the same `… / solid` icons ─────────────────
  // The catalog frequently uses `foo-solid` shorthand for `foo / solid`.
  'bolt-filled': 'bolt / filled / solid',
  'brush-filled': 'brush-filled / solid',
  'pause-solid': 'pause-circle / solid',
  'minus-solid': 'minus-circle / solid',
  'favorite-solid': 'star / solid',
  'slack-colored': 'slack / color',
  'custom-view': 'custom-view / light',
  'no-custom-view': 'custom-view-disabled / light',
  'building': 'building / light',

  // ── AI mascot color ────────────────────────────────────────────────────
  // Catalog: `ai/mascot-color-smile`. Figma stores it un-namespaced as
  // `ai-mascot-color` (root-level entry in the library).
  'ai/mascot-color': 'ai-mascot-color',
  'ai/mascot-color-smile': 'ai-mascot-color',

  // ── Data sources ───────────────────────────────────────────────────────
  // Catalog `ds/*` namespace → Figma `data-source / *` namespace.
  'ds/airtable': 'data-source / Airtable',
  'ds/aws-athena': 'data-source / Aws-athena',
  'ds/azure': 'data-source / Azure',
  'ds/bigquery': 'data-source / Big query',
  'ds/clickhouse': 'data-source / Click house',
  'ds/csv': 'data-source / csv',
  'ds/databricks': 'data-source / databricks',
  'ds/druid': 'data-source / Druid',
  'ds/enterprisedb': 'data-source / EDBpostgres',
  'ds/excel': 'data-source / Excel',
  'ds/fb-ads': 'data-source / FB',
  'ds/google-analytics': 'data-source / GG Analytics',
  'ds/google-sheet': 'data-source / gg spreadsheet',
  'ds/mongodb': 'data-source / MongoDB',
  'ds/motherduck': 'motherduck',
  'ds/mysql': 'data-source / mySQL',
  'ds/oracledb': 'data-source / Oracle',
  'ds/pipedrive': 'data-source / Pipedrive',
  'ds/postgresql': 'data-source / Postgre',
  'ds/prestodb': 'data-source / PrestoDB',
  'ds/qubole': 'data-source / Quble',
  'ds/redshift': 'data-source / Amazon redshift',
  'ds/sftp': 'sftp',
  'ds/snowflake': 'data-source / Snowflake',
  'ds/sqlserver': 'data-source / SQL server',
  'ds/voltdb': 'data-source / Voltdb',
  'ds/zendesk': 'data-source / zendesk',
  // ds/google-folder already keyed literally in the library — no alias needed.

  // ── Onboarding ─────────────────────────────────────────────────────────
  // Catalog `onboarding/foo-bar` → Figma `onboarding / TitleCase` with spaces.
  'onboarding/call-us': 'onboarding / Call',
  'onboarding/chat': 'onboarding / Chat',
  'onboarding/document': 'onboarding / Document',
  'onboarding/metrics': 'onboarding / Metrics',
  'onboarding/private-workspace': 'onboarding / Private',
  'onboarding/public-workspace': 'onboarding / Workspace',
  'onboarding/schedule': 'onboarding / Schedule',
  'onboarding/shared-with-me': 'onboarding / Shared with me',
  // onboarding/rocket is keyed literally — no alias needed.

  // ── Charts ─────────────────────────────────────────────────────────────
  // Naming drift between catalog and Figma.
  'chart/heatmap': 'chart/heat-map',
  'chart/metric-sheet': 'chart/metric-sheets',
  'chart/conversion-funnel': 'chart/conversion',

  // ── Misc renames / canonical fallbacks ─────────────────────────────────
  'not-equal': 'equal-not',
  'user-heart-light': 'user-heart',
  'search-minus-light': 'search-minus',
  'search-plus-light': 'search-plus',
  'match-whole-word': 'match-word',
  'doc-seach': 'doc-search',                 // catalog typo → real name
  'metric-folder': 'type/metric-folder',
  'grid-line': 'grid',
  'send': 'paper-plane',
  'image': 'file/image',
  'stop': 'stop-circle / solid',
  'function': 'formula',                     // archived in Figma; closest live equivalent
  'warning': 'alert / warning / solid',      // no top-level `warning` in Figma
  'bookmark': 'favorite',                    // catalog explicitly: "use favorite"

  // ── Data-type catalog drift ────────────────────────────────────────────
  // Catalog uses generic names; Figma uses internal storage names.
  'type/boolean': 'type/truefalse',
  'type/timestamp': 'type/datetime',
}
