# Onboarding friction report — exported-tree viewer feature

A fresh-contributor account of shipping the read-only exported-tree viewer with
import-to-top-level, using **only** this repo's committed docs + source (no memory, no
out-of-repo knowledge). Left intentionally uncommitted.

TL;DR verdict up front: **Yes, a competent newcomer can ship this from the docs alone.** The
self-describing scaffolding gets you ~80% of the way — to the right doc cluster, the layering
rules, the gates, and the workflow — fast and reliably. The last ~20% (the exact code sites to
touch, the test harness, the export-format internals) is grep-and-read. The repo compensates
with strong compile-time guards and a clear "mirror an existing feature" pattern, so the
reverse-engineering is fast and *safe* — but it is reverse-engineering, not doc-reading.

---

## 1. The path I actually took

The trail was well-marked and linear for orientation:

1. **CLAUDE.md** (auto-loaded project instructions) → "Start at AGENTS.md and REPO_MAP.md."
2. **AGENTS.md** → working agreements (feature branch, red-green TDD, Playwright for UI), the
   perf-guard rules, and the "add a doc → register in REPO_MAP.md (enforced)" rule. Pointed
   onward to ARCHITECTURE / INVARIANTS / PERFORMANCE_NOTES / runbooks.
3. **REPO_MAP.md** → the single most useful artifact: the **gate table** (`pnpm test`,
   `typecheck:test`, `perf:*-guard`, `test:soak`, `oracle:build`, `test:playwright`) and the
   doc clusters. Pointed to PROJECT_STATE.
4. **ARCHITECTURE.md** → surfaces (background/sidebar/options), the data model, the **commands
   list** (where I learned `importTree` and `openSidebarWindow` *already exist*), persistence,
   and the **"Adding Or Changing Features"** 6-step layer recipe. This is what told me my
   feature was a model-op + command + UI-surface, not a rewrite.
5. **INVARIANTS.md** → **I-16** (the module-boundary lint) decided where the viewer could live;
   I-15 (sparse-snapshot gating) told me it didn't apply to my separate surface.
6. **docs/PROJECT_STATE.md** → confirmed portable export/import already exist and that
   `feat/restore-tree-replace` (#20) is a *related but distinct* unmerged recovery command — a
   useful "don't confuse these" signal.

Then I left the docs and went into source (in this order): `portable-tree.ts`, `types.ts`,
`commands.ts`, `controller.ts`, `history.ts`, `runtime-state-index.ts`, `message-guards.ts`,
`options.ts`/`options.html`, `manifest.json`, `webextension.d.ts`, the build wiring
(`tsconfig.json` + `copy-static.mjs` + `check-docs-index.mjs`), and the Playwright harness
(`support/sidebar-runtime-harness.ts`) + `sidebar-runtime-integration.spec.ts` +
`options-page.spec.ts`.

## 2. Orientation cost vs. implementation cost

Roughly **40% orientation / 60% implementation**, but the split is misleading: orientation was
*cheap per step* (the docs are a clean linked graph) while implementation was *expensive per
step* precisely where the docs stopped — at the boundary between "which layers" (documented)
and "which exact lines" (not). Most of the implementation cost was **discovering the code sites
a new command must touch** and **reverse-engineering the Playwright harness**, not writing the
feature logic (which was small and mostly reused existing helpers).

## 3. Where the docs were missing / ambiguous / stale

- **MISSING — no "how to add a command" site list.** ARCHITECTURE's "Adding Or Changing
  Features" lists 6 *layers* but not the concrete touch-points. A new command that behaves
  identically to an existing one still requires **~9 in-sync edits across 4 files**:
  `commands.ts` (union + `BACKGROUND_COMMAND_TYPES` + `runCommand` switch), `history.ts`
  (`TrackableHistoryCommandType` union + `historyLabel` switch + `isTrackableHistoryCommandType`
  guard), `controller.ts` (`isStructuralCommand` + a **second, duplicated**
  `isTrackableHistoryCommandType`), and `runtime-state-index.ts` (candidate-id switch). I found
  these only by `grep -rn importTree src`. This is the single biggest gap.

- **MISSING/TRAP — the boolean predicate sites are NOT compiler-enforced.** The exhaustiveness
  guards are excellent where they exist (`Record<MissingBackgroundCommandTypes, never>`, the
  default-less `historyLabel` switch) and caught my omissions at build time. But
  `isStructuralCommand`, *both* copies of `isTrackableHistoryCommandType`, and the
  `runtime-state-index` switch (which has a `default: return []`) are plain booleans/defaults:
  a missed edit there is a **silent behavior bug**, not a compile error. Nothing documents that
  these must move together, and nothing documents that `isTrackableHistoryCommandType` is
  duplicated in `history.ts` (exported) and `controller.ts` (local).

- **MISSING — the Playwright harness contract.** `tests/playwright/support/sidebar-runtime-harness.ts`
  is the key to the *required* browser coverage, and it is undocumented. ARCHITECTURE's "Testing
  Strategy" says "Playwright tests drive the actual sidebar HTML" but never mentions that the
  harness runs the **real background controller in-process** against a fake runtime, that
  `attachPage` injects a `window.browser` mock exposing only a *subset* of APIs
  (`runtime.sendMessage`/`getURL`/`storage` — not `windows.create`), or that `load()` is
  hardcoded to the sidebar path (so a non-sidebar page must `goto()` itself). I learned all of
  this from the harness + integration spec. A one-page "writing a Playwright test" doc would be
  the highest-leverage addition after the command-site list.

- **MISSING — popup windows are invisible to reconciliation.** The load-bearing reason a
  separate viewer window is *safe* is that `getNormalWindows` filters to `windowTypes:["normal"]`
  (`runtime-snapshot.ts`), so a `type:"popup"` page never enters the outline or drives focus
  reconciliation. This, plus the `fullSizeOutlinerWindowIds` / `shouldIgnoreSidebarWindowFocus`
  focus-suppression dance behind `openSidebarWindow`, is undocumented; I verified it by reading
  source before trusting the popup approach.

- **AMBIGUOUS — perf-guard applicability for purely-additive changes.** AGENTS.md says any
  change touching broadcast/persistence/patch paths is "performance-relevant regardless of why."
  My command goes through those paths, so I ran both guards — but they measure **fixed scenarios
  that don't include the new command**, so a purely-additive command can't regress them. The
  rule doesn't say whether to run them anyway (I did, to be safe) or only when touching a
  measured hot path. One clarifying sentence would remove the doubt.

- **STALE/UNDOCUMENTED tooling quirks (minor but real).** `perf:runtime-guard` accepts
  `--hard-only`; `perf:sidebar-projection-guard` *errors* on it. And `pnpm perf:runtime-guard --
  --hard-only` fails — the `--` reaches the script as a literal arg ("Unknown argument --"); you
  must run `node scripts/perf-runtime-guard.mjs --hard-only` directly. AGENTS.md cites
  `--hard-only` as the CI gate but doesn't mention these invocation specifics.

- **NOT-a-doc-bug but a non-obvious model fact: the default window title is `"Group"`**
  (`outline.ts:68`) — the *same* string the whole-file import wrapper uses. My first model test
  asserted "no node titled Group" to prove "no wrapper node was inserted," and it failed because
  the bootstrapped **live** window is itself titled "Group." Zero docs on this; pure source
  read. (My final test uses a precise `rootIds`-slice identity check instead.)

## 4. What I had to reverse-engineer from source (no doc covered it)

- The exact command-registration sites (above).
- The portable-tree format internals, and crucially that `appendPortableTree` **wraps the whole
  file under one synthetic "Group" node** — so the feature needed a *new* model function
  (`appendPortableSubtreesAtTopLevel`) that appends the selected node *as* a top-level root,
  not the existing import.
- That the parse helpers (`parseImportTree`/`parsePortableTree`) were private; I exposed a
  `parsePortableImport` for the viewer to reuse instead of duplicating validation.
- The finalizer dispatch (`commandFinalizers[type] ?? finalizeBestEffort`) and that broad
  commands like `importTree` intentionally have *no* finalizer entry.
- The "controller request outside the command union" pattern (message-guard + a branch in
  `handleNonTraceMessage` + `windows.create`) used by `openSidebarWindow`/`exportTree`.
- The build wiring: `tsc` (src→dist) + `copy-static.mjs` (public→dist), so a new page is just
  `src/<name>/` + `public/<name>/`; and the ambient `browser` global in `webextension.d.ts`
  (why UI files call `browser.*` with no import).

## 5. The single biggest thing that would have made this faster

A short **`docs/adding-a-command.md`** (or an ARCHITECTURE subsection) reading roughly:

> To add a surface command, mirror an existing one (e.g. `importTree`) at these sites:
> `commands.ts` (union, `BACKGROUND_COMMAND_TYPES`, `runCommand`); `history.ts` (type union,
> `historyLabel`, `isTrackableHistoryCommandType`); `controller.ts` (`isStructuralCommand` and
> the second `isTrackableHistoryCommandType`); `runtime-state-index.ts` (candidate switch).
> The compiler enforces the union/label sites; the boolean predicates are *not* enforced —
> miss one and you get a silent behavior bug, so copy an existing command's grep footprint.
> For a new page: add `public/<name>/` + `src/<name>/`, open it via a controller request
> (message-guard + `handleNonTraceMessage` branch + `windows.create`), and register the layer
> in `architecture-boundaries.test.ts`. Browser tests: use `support/sidebar-runtime-harness.ts`
> (real controller, fake runtime, page-injected `browser` mock).

That one doc collapses essentially all of section 4.

## 6. Where the self-describing repo held up vs. leaked

**Held up (genuinely strong, and rare):**
- The CLAUDE → AGENTS → REPO_MAP → ARCHITECTURE/INVARIANTS/PROJECT_STATE chain is a clean,
  linked, no-dead-ends graph. I never wondered "where do I look next."
- The **REPO_MAP gate table** and the **mechanically-enforced docs index** (a new doc that
  isn't registered fails `check-docs-index.mjs`) are excellent — they make "definition of done"
  unambiguous and keep the map honest.
- **I-16 + `architecture-boundaries.test.ts`** told me exactly where a new UI layer may sit and
  let me lock the viewer's direction in the same idiom.
- The compile-time exhaustiveness guards turned "did I update every command list?" into a build
  error for the enforced sites — a great safety net.
- ARCHITECTURE's "Adding Or Changing Features" recipe and the explicit "openSidebarWindow is a
  controller request outside the command union" breadcrumb were the two highest-value sentences.

**Leaked:**
- No "task recipe" layer between high-level architecture and the code — the exact touch-points
  for the most common change (a new command) live only in the source's grep footprint.
- The **test harness**, which is mandatory for the required browser coverage, is undocumented.
- Several load-bearing facts (popup invisibility to reconciliation, the duplicated history
  predicate, the `"Group"` default title, perf-guard flag quirks) exist only in source.

Net: the docs are unusually good at *orientation and governance* and weak at *last-mile "how to
make this specific kind of change."* I shipped it with all gates green, but the green came from
reading code carefully and from the compiler, more than from any doc telling me the recipe.

## 7. Gate results observed

- `pnpm test` (vitest, incl. oracle build via pretest): **794 passed, 2 skipped**.
- `pnpm run typecheck:test`: pass. `pnpm run build`: pass.
- `node scripts/perf-runtime-guard.mjs --hard-only`: **PASS** (9 scenarios).
- `node scripts/perf-sidebar-projection-guard.mjs`: **PASS** (2 scenarios).
- `pnpm run check:docs`: pass (37 docs catalogued).
- `pnpm test:soak` (bounded `SOAK_SEED_COUNT=12`): **471 passed, 2 skipped**.
- `pnpm test:playwright`: **281 passed, 2 failed** — both verified **pre-existing / unrelated**:
  `sidebar-first-paint` "exports and imports through the background" **passes in isolation**
  (a full-suite-load flake, which the repo's own notes acknowledge), and
  `sidebar-projection-hunt psh-two-sidebars-...` **fails identically on clean `main`** with my
  changes stashed (a pre-existing red, 999-vs-1001 item count). My own viewer + options specs:
  all pass.
