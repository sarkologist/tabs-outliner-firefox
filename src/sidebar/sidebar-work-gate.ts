export type SidebarDeferredWork = "diagnostics" | "sparseProjection";

export type SidebarWorkGateClock = {
  now(): number;
  hasFocus(): boolean;
  isHidden(): boolean;
};

export type SidebarWorkGate = {
  noteLocalInteraction(): void;
  noteRemoteInteraction(): void;
  request(work: SidebarDeferredWork): boolean;
  flush(): SidebarDeferredWork[];
  cancel(work: SidebarDeferredWork): void;
  hasDeferred(work: SidebarDeferredWork): boolean;
};

const WORK_FLUSH_ORDER: SidebarDeferredWork[] = ["diagnostics", "sparseProjection"];

export function createSidebarWorkGate(options: {
  clock: SidebarWorkGateClock;
  eagerWindowMs: number;
}): SidebarWorkGate {
  const deferredWork = new Set<SidebarDeferredWork>();
  let eagerUntil = Number.NEGATIVE_INFINITY;

  function isEager(): boolean {
    if (options.clock.isHidden()) {
      return false;
    }
    if (options.clock.hasFocus()) {
      return true;
    }
    return options.clock.now() <= eagerUntil;
  }

  function noteLocalInteraction(): void {
    eagerUntil = Math.max(eagerUntil, options.clock.now() + options.eagerWindowMs);
  }

  function noteRemoteInteraction(): void {
    // Remote sidebar activity should delay local advisory work without making this sidebar eager.
  }

  function request(work: SidebarDeferredWork): boolean {
    if (isEager()) {
      return true;
    }
    deferredWork.add(work);
    return false;
  }

  function flush(): SidebarDeferredWork[] {
    if (!isEager()) {
      return [];
    }

    const flushed = WORK_FLUSH_ORDER.filter((work) => deferredWork.delete(work));
    return flushed;
  }

  function cancel(work: SidebarDeferredWork): void {
    deferredWork.delete(work);
  }

  function hasDeferred(work: SidebarDeferredWork): boolean {
    return deferredWork.has(work);
  }

  return {
    noteLocalInteraction,
    noteRemoteInteraction,
    request,
    flush,
    cancel,
    hasDeferred
  };
}
