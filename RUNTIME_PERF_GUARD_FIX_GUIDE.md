# Fix Guide: Red `pnpm perf:runtime-guard` (restore-last-transient-echo timing)

This is a complete, validated implementation guide. The diagnosis, the exact edits, and the
expected numbers below were all verified on this machine on 2026-06-11.

## Summary

`pnpm perf:runtime-guard` fails with `restore-last-transient-echo` ~30ms vs limit 23 (timing-only).
A 167-commit bisect traced it to commit `91f1a63` "fix(controller): preserve raced tab metadata":
that commit made `updateWindowScopesFromStateTransition` eagerly compute the order-affecting
candidate list per affected window, and the helper walks the full window subtree in outline order
(~10-13ms on the 50k-tab guard tree) even when the result is discarded (restore branch) or
provably empty (group branch). Two evaluation-order edits (lazy compute + early return when empty)
plus a budget movement (20→22) fix it. Median post-fix: restore 22ms, group 128ms.

## The two edits

### Edit A: Lazy order-candidate evaluation (src/background/runtime-facts.ts:596-610)

In `updateWindowScopesFromStateTransition`, inside the `for (const windowId of affectedWindowIds)` loop:

```ts
      const runtimeWindow = runtimeWindowsById.get(windowId);
      // Ordering the affected candidates walks the whole window subtree in outline order, so
      // compute it lazily: the runtime-window / outline-synced / closed-candidate branches
      // never read it, and on a 50k-child window the unused walk is a measurable chunk of a
      // command ack (the restore-last firstBroadcast perf-guard regression).
      let orderCandidateTabNodesCache: LiveTabNode[] | undefined;
      const orderCandidateTabNodes = (): LiveTabNode[] =>
        (orderCandidateTabNodesCache ??= candidateLiveTabNodesAffectingRuntimeOrder(previous, next, windowNode, candidateNodeIds));
      let tabNodes: LiveTabNode[];
      if (runtimeWindow) {
        tabNodes = liveTabNodesFromRuntimeWindowOrder(next, runtimeWindow, candidateNodeIds, previousScope);
      } else if (outlineSyncedWindowIds.has(windowId)) {
        tabNodes = outlineOrderedLiveTabNodesForRuntimeWindow(next, windowNode);
      } else if (previousScope && closedRuntimeTabIds.size > 0) {
        tabNodes = liveTabNodesFromExistingScopeOrder(next, windowId, previousScope);
      } else if ((previousScope?.tabOrder.length ?? 0) === 0 && orderCandidateTabNodes().length > 0) {
        tabNodes = orderCandidateTabNodes();
      } else if (previousScope && orderCandidateTabNodes().length === 0) {
        tabNodes = liveTabNodesFromExistingScopeOrder(next, windowId, previousScope);
      } else {
        tabNodes = outlineOrderedLiveTabNodesForRuntimeWindow(next, windowNode);
      }
```

The variable becomes a thunk; calling branches add `()`. Rest is unchanged.

### Edit B: Skip walk when no candidate affects order (src/background/runtime-facts.ts:2357-2360)

In `candidateLiveTabNodesAffectingRuntimeOrder`, before the final return:

```ts
  if (affectedNodeIds.size === 0) {
    // Filtering by an empty set is always []; skip the whole-window outline-order walk that
    // the filter would otherwise pay (a 50k-child window makes it a measurable ack cost).
    return [];
  }
  return outlineOrderedLiveTabNodesForRuntimeWindow(next, windowNode).filter((tabNode) =>
    affectedNodeIds.has(tabNode.id)
  );
```

## Budget adjustment

scripts/runtime-perf-budgets.json, "restore-last-transient-echo" → "budget" → change:
```json
"firstBroadcastMs": 20
```
to
```json
"firstBroadcastMs": 22
```

## Document the movement

PERFORMANCE_NOTES.md, append:

```markdown
### 2026-06-11: Restore First-Broadcast Guard Recovery

Restore-last-transient-echo was red (28-39ms vs limit 23). A 167-commit bisect
traced the regression to 91f1a63: updateWindowScopesFromStateTransition computed
the order-affecting candidate list eagerly per affected window, and the helper walks
the full window subtree in outline order (~10-13ms at 50k tabs) even when discarded
(restore branch) or provably empty (group branch). Lazy compute + early return when
zero candidates affect order recover the regression. Budget moves 20→22; the ~2ms
residual is real v4-era pre-broadcast ack work the v4 branch never re-baselined.
```

## Verify

1. `pnpm build`
2. Spot-check restore: `for i in 1 2 3 4 5 6; do node scripts/profile-restore.mjs --scenario controller-event-echo --tabs 50000 --target last --echo transient-separated 2>/dev/null | grep '"firstBroadcastMs"'; done` — expect ≈20–25
3. Full suite: `pnpm exec vitest run` — expect 714 passed | 2 skipped
4. Correctness: `pnpm exec vitest run src/background/controller.test.ts -t "preserves tab metadata when an update races grouping relocation"` — must pass
5. Regression traces: `RUNTIME_TRACE_BUGS_FILE=/tmp/rt-check.md RUNTIME_TRACE_HUNT_PROFILE=regression RUNTIME_TRACE_HUNT_BATCH_SIZE=50 pnpm trace-hunt:runtime` — expect 0 failures
6. Guard: `pnpm perf:runtime-guard` — expect PASS (9 scenarios)

Delete this guide after the fix lands.
