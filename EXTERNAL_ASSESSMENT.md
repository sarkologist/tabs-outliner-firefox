# External Codebase Assessment — Tab Session Outliner

*Prepared as an independent external review. Date: 2026-06-16. Reviewer: engaged consultant.
Method: read the architecture/invariant/state docs, ground every doc claim against the actual
source, run the toolchain (typecheck + full unit suite), and scan the code for quality signals.
Findings below cite measured evidence, not the project's own narrative.*

---

## 1. Executive summary

This is, by a wide margin, one of the most rigorously engineered solo codebases I have reviewed.
The correctness and performance *infrastructure* — an independent PureScript oracle, generated
trace hunts, numbered invariants wired to enforcing tests, CI-enforced perf budgets, one-way debt
ratchets — is at a level I normally see only in mature, well-staffed teams. The code itself is
unusually clean: zero `any`, zero `console.*`, zero `@ts-ignore`/`eslint-disable`, no swallowed
exceptions, all under TypeScript's strictest settings. The toolchain is green (785 unit tests pass
in ~8s; test typecheck clean).

The risks are therefore **not** the usual ones (no rot, no flakiness, no shortcuts). They are
structural and strategic:

1. **Bus factor of one.** ~35k LOC of genuinely subtle reconciliation/persistence logic, plus 60k
   LOC of tests and 15k LOC of docs, built by a single author with AI assistance in **one month**.
   The system's correctness rests on deep, non-obvious invariants that no second person has
   internalized. This is the dominant risk and everything else is secondary to it.
2. **Two "god files."** `controller.ts` (6,064 lines — a single ~5,300-line factory closure) and
   `sidebar.ts` (5,229 lines) concentrate most of the complexity and are the hardest surface to
   onboard onto or change safely.
3. **No linter/formatter.** Discipline is currently enforced by the author's habits and strict
   `tsc`, not by tooling — fine today, fragile the moment a second contributor or a careless agent
   run lands.
4. **Investment ratio vs. product maturity (resolved — not a defect).** This is a 0.1.0 extension
   installable only as a temporary add-on (`@example.local`, no AMO listing, no release pipeline).
   The engineering foundation is production-grade; the product is pre-alpha. Per the author, this is
   **intentional**: it is a personal tool today, with public release deferred until stability and
   performance satisfy the author. Under that goal the current investment ratio is *correct* — see
   §6. The release gap becomes a future checklist, not a present deficiency.

**Overall grade: A− on engineering, incomplete on product.** The minus is for maintainability
concentration and the missing linter, not correctness. The "incomplete" is a strategic question,
not a defect.

### Scorecard

| Dimension | Grade | One-line basis |
| --- | --- | --- |
| Architecture & layering | A | Clear ownership (background owns truth, sidebar projects); enforced module boundaries (I-16) |
| Code quality / discipline | A | 0 `any`/`console`/ts-ignore, strictest tsc, 4 non-null assertions in 35k LOC |
| Test strategy & depth | A+ | 785 unit tests, 1.7:1 test:code ratio, PureScript oracle, soak, generated traces, Playwright |
| Correctness infrastructure | A+ | Numbered invariants → enforcing tests, trace-hunt runbooks, recovery ladders |
| Performance engineering | A | CI-enforced budget guards, per-scenario autoresearch, decision log |
| Security surface | A | Minimal MV3 perms, no host perms, no content scripts, no deps, `data_collection: none` |
| Documentation | A−/B+ | Excellent and current, but heavy; meta-infra > product by volume |
| Maintainability (structure) | B− | Two 5–6k-line files; god-factory closure pattern; bus factor of 1 |
| Tooling completeness | B | Strict tsc + perf gates + ratchets, but **no linter/formatter** |
| Product / release maturity | C (by design) | 0.1.0, temp-add-on only, no AMO/release pipeline, Firefox-only — *intentionally* deferred; personal tool until stability/perf satisfy the author |

---

## 2. Evidence base (what I actually examined)

- **Volume.** 67 production `.ts` files / **34,994 LOC**; 46 test files / **59,734 LOC**; 38 docs /
  **15,359 LOC**; 25 scripts / **10,216 LOC**. 217 tracked files. 518 commits, single author,
  2026-05-15 → 2026-06-16 (318 commits in May, 200 in June).
- **Toolchain run live:** `pnpm run typecheck:test` → exit 0; `pnpm test` → **785 passed / 2
  skipped, 46 files, 8.4s**.
- **Config:** `strict: true` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` (the
  strictest practical tier). Zero production runtime dependencies.
- **CI:** unit+build+Playwright+perf-hard-counters on every PR; nightly generated-soak cron.
- **Quality scans (production code, test files excluded):** `any` = 0; `console.*` = 0;
  `@ts-ignore`/`@ts-expect-error`/`eslint-disable` = 0; empty/swallowed catches = 0; non-null
  assertions = 4; `try` blocks = 66.

---

## 3. Strengths (the parts to protect, not touch)

1. **A real independent oracle.** `oracle/purescript/src/TabsOutliner/Oracle.purs` is ~3,978 lines
   of PureScript implementing a second, independent invariant checker in a different language. This
   is a serious differential-testing investment almost never seen outside safety-critical work, and
   it is the single best bus-factor insurance the project has (it encodes intended behavior
   *outside* the author's head).
2. **Invariants as first-class, enforced artifacts.** `INVARIANTS.md` numbers I-1..I-16, each with
   an owner mechanism and the test/guard that defends it. Hunts and fix logs cite the IDs. This is
   how you keep correctness knowledge from evaporating.
3. **Performance treated as a contract.** Budgets live in `runtime-perf-budgets.json`; CI enforces
   hard counters; budget *loosening* requires a `budget:`-prefixed commit with a measured
   justification. Per-scenario "autoresearch" programs make perf work repeatable.
4. **Governance harness.** One-way debt ratchets (`debt-baseline.json`), a module-boundary test, a
   docs-index gate, and a doc-freshness gate mean "debt may not be added silently." The repo
   actively resists entropy.
5. **Persistence is the product of real root-cause work.** The v4 journal+shard design, the R0–R4
   recovery ladder, and the staged IndexedDB migration are a thoughtful response to a measured
   data-loss/latency problem — not speculative architecture.
6. **Errors surface deliberately.** No `console` spew; instead a structured `recordIncidentLog`
   visible on the options page — the right call for an extension where the console is hard to reach.
7. **Tight, honest security surface.** MV3, no host permissions, no content scripts, no remote code,
   no third-party dependencies (zero supply-chain attack surface), `incognito: not_allowed`,
   declared `data_collection: none`.

---

## 4. Findings & risks (ranked by impact)

### F1 — Bus factor of one *(critical)*
35k LOC of subtle concurrency/reconciliation logic + 60k test + 15k docs, authored solo with AI in
~30 days. The correctness model (fact ledger, scope index, shape-fact dominance, snapshot
confidence, recovery ladder) is intricate and largely lives in one person's head, mirrored in docs
and the oracle. **If the author becomes unavailable, no one can currently maintain this without
weeks of ramp.** The docs and oracle are strong mitigations — but mitigations that have *never been
tested by a second person actually using them*.

### F2 — Complexity concentrated in two files *(high)*
`controller.ts` is a single `createBackgroundController` factory spanning lines 389–5680 (~5,300
lines) that closes over ~40 pieces of mutable state (`let state`, `let lastPersistedState`,
`let historyState`, …) shared across **303 nested closures**. `sidebar.ts` is 5,229 lines. Both are
grandfathered in the debt ratchet and decomposition is underway, but the *closure-over-shared-state*
pattern means there is no type-enforced boundary between the internal pieces — every extraction has
to thread implicit captured state. The code is well-commented (the *why* is genuinely preserved
inline), which is what makes it tractable at all, but this is the maintainability epicenter.

### F3 — No linter or formatter *(medium, cheap to fix)*
No ESLint / Prettier / Biome anywhere. Today the smell scan is spotless, so the *current* cost of
absence is near zero — but that is exactly why adoption is free *now* and gets more expensive with
every line added. The codebase is heavily async; `no-floating-promises` / `no-misused-promises`
alone would be high-value standing protection that strict `tsc` does not provide.

### F4 — Meta-infrastructure outweighs the product *(medium; goal-dependent)*
Docs (15k) + tests (60k) + scripts (10k) + a second-language oracle (4k) vastly exceed the 35k of
product code. For a shipped, multi-maintainer system this ratio is healthy. For a 0.1.0 unreleased
extension it reads as foundation-gold-plating ahead of product delivery. Some docs are
search-catalogs (`RUNTIME_TRACE_BUGS.md` ~900 KB) and are fine as-is; the concern is the *aggregate
maintenance surface* one person must keep green.

### F5 — Product/release maturity gap *(medium; goal-dependent)*
Version 0.1.0, gecko id `@example.local`, install path = "Load Temporary Add-on." No AMO listing, no
release/versioning/changelog pipeline for users, Firefox-only. Enormous engine, no chassis. This is
only a *finding* if the goal includes users (see §6).

### F6 — Reconciliation is the next perf ceiling, and it's environment-bound *(low/medium; known)*
The project's own notes say app-side latency levers are "largely exhausted" and the remaining
dominant factor is `storage.local.set` variance — being lifted by the in-flight IDB migration
(Step 4, PR #21). But `getNormalWindows` on focus/activation (up to ~2.5s, per inline comments)
stays environment-bound and explicitly untouched by storage work. Once storage lands, this becomes
the dominant remaining latency and currently has no owner.

### F7 — Working-tree / gitignore hygiene *(low)*
`.gitignore` does not cover root-level export dumps (`tabs-outliner-*.json` — **27 MB** sitting
untracked right now, a near-miss for accidental commit), `.psc-ide-port`, or stray root guide docs.
`RUNTIME_PERF_GUARD_FIX_GUIDE.md` is an untracked doc that would *fail the docs-index gate* if
committed as-is (which, to the harness's credit, is the gate working).

---

## 5. Recommendations (prioritized)

| # | Recommendation | Effort | Impact | Addresses |
| --- | --- | --- | --- | --- |
| R1 | **Run a cold-start onboarding test.** Have a second person (or a fresh agent with no session memory) attempt one scoped change using *only* AGENTS.md → REPO_MAP.md → the runbooks. Fix whatever they trip on. The repo is *built* for this; validate it actually works end-to-end. | M | Critical | F1 |
| R2 | **Add ESLint (typescript-eslint) + Prettier, or Biome.** Start with `no-floating-promises`, `no-misused-promises`, `require-await`, exhaustive-switch, unused vars/imports, import ordering. Wire into the `check` script + CI. Near-zero adoption cost *today*. | S | High | F3 |
| R3 | **Continue god-file decomposition with an explicit context object.** Convert the controller's shared `let`s into a typed `ControllerContext`/state record passed to extracted modules, turning implicit closure capture into reviewable dependencies. Set a concrete target (e.g. `controller.ts` < 3,000 lines) and let the existing ratchet trend it down. Maps already exist (`controller-factory-map.md`, `sidebar-map.md`). | L | High | F2, F1 |
| R4 | **Make the goal explicit, then right-size the investment.** Decide: craft/research project vs. product for users (see §6). If users: prioritize an AMO release pipeline, changelog, and MV3/Chrome-portability scoping over more harness depth. If craft: no change — but record the decision so the ratio is intentional, not drift. | S | Medium | F4, F5 |
| R5 | **Hygiene quick wins.** Extend `.gitignore` (`*.json` exports / a `profiles/` dir, `.psc-ide-port`, stray root guides); move the 27 MB local dumps out of the worktree; either index or delete `RUNTIME_PERF_GUARD_FIX_GUIDE.md`. | S | Low | F7 |
| R6 | **Name an owner for the reconciliation ceiling.** After storage Step 4 lands, open an investigation on `getNormalWindows`/focus-activation latency — cache/scope the runtime snapshot harder, or stop blocking activation on a full `windows.getAll`. | M | Medium | F6 |

**If only two things get done:** R2 (linter — cheapest durable protection) and R1 (prove the
onboarding path works — the only real mitigation for the top risk).

---

## 6. Goal alignment (resolved)

The one question that re-weights everything here is whether the objective is shipping to users or
maintaining a craft/personal system. **The author has answered it:** this is a *personal tool today*,
with public release intended *later*, gated on the author being satisfied with stability and
performance.

That resolution is clarifying:

- **The current investment ratio is correct, not over-engineered.** Heavy correctness/perf
  infrastructure against a personal tool you intend to harden into a release is exactly the right
  sequencing. F4/F5 are *not* present defects.
- **The risks that remain goal-independent are F1, F2, F3** — bus factor, structural concentration,
  and the missing linter. These are worth paying down now regardless, because they are cheap today
  and only get more expensive, and because "satisfied with stability" is far easier to reach on a
  codebase a second party can verify and a linter can guard. R1/R2/R3 are the recommendations that
  survive the goal being "personal tool."
- **Release readiness becomes a future checklist, triggered by the author's stability bar**, not a
  backlog item now: AMO listing + signing, a real addon id (replace `@example.local`), a
  versioning/changelog discipline, an update/migration story for existing users' stored data, and a
  decision on Chrome/MV3 portability. Worth writing down so "satisfied → release" is a short, known
  path rather than a fresh project.

Net: proceed with R1 (in progress), R2, and R3. Treat the release checklist as the definition of
"done enough to ship" and revisit when the stability/perf bar is met.

---

## Appendix — metrics snapshot (2026-06-16)

```
Production:   67 files   34,994 LOC      (largest: controller.ts 6,064 · sidebar.ts 5,229 ·
                                          outline.ts 3,055 · runtime-facts.ts 2,511 · commands.ts 1,947)
Tests:        46 files   59,734 LOC      785 pass / 2 skip, 8.4s
Docs:         38 files   15,359 LOC      (largest: RUNTIME_TRACE_BUGS.md 7,425)
Scripts:      25 files   10,216 LOC
Oracle:       PureScript  3,978 LOC      (independent invariant checker)
Commits:      518 (single author, 1 month)   Deps: 0 production / 6 dev
TS strictness: strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes
Smells (prod): any=0 · console=0 · ts-ignore=0 · swallowed-catch=0 · non-null-assert=4
Linter:       none   ·   CI: unit+build+playwright+perf-hard-counters per PR + nightly soak
```
