import { describe, expect, it } from "vitest";
import { createSidebarWorkGate, type SidebarWorkGateClock } from "./sidebar-work-gate.js";

describe("createSidebarWorkGate", () => {
  it("defers advisory work while inactive and coalesces by work type", () => {
    const clock = new FakeClock({ focused: false, hidden: false });
    const gate = createSidebarWorkGate({ clock, eagerWindowMs: 2000 });

    expect(gate.request("diagnostics")).toBe(false);
    expect(gate.request("diagnostics")).toBe(false);
    expect(gate.request("sparseProjection")).toBe(false);

    expect(gate.flush()).toEqual([]);

    clock.focused = true;
    expect(gate.flush()).toEqual(["diagnostics", "sparseProjection"]);
    expect(gate.flush()).toEqual([]);
  });

  it("remote interactions do not make the sidebar eager", () => {
    const clock = new FakeClock({ focused: false, hidden: false });
    const gate = createSidebarWorkGate({ clock, eagerWindowMs: 2000 });

    gate.noteRemoteInteraction();

    expect(gate.request("diagnostics")).toBe(false);
    expect(gate.flush()).toEqual([]);
  });

  it("local interactions make the sidebar eager for the configured window", () => {
    const clock = new FakeClock({ focused: false, hidden: false });
    const gate = createSidebarWorkGate({ clock, eagerWindowMs: 2000 });

    gate.noteLocalInteraction();

    expect(gate.request("diagnostics")).toBe(true);
    clock.advance(1999);
    expect(gate.request("sparseProjection")).toBe(true);
    clock.advance(2);
    expect(gate.request("diagnostics")).toBe(false);
  });

  it("hidden sidebars are inactive even if the document reports focus", () => {
    const clock = new FakeClock({ focused: true, hidden: true });
    const gate = createSidebarWorkGate({ clock, eagerWindowMs: 2000 });

    expect(gate.request("diagnostics")).toBe(false);

    clock.hidden = false;
    expect(gate.request("diagnostics")).toBe(true);
  });
});

class FakeClock implements SidebarWorkGateClock {
  private currentNow = 0;
  focused: boolean;
  hidden: boolean;

  constructor(options: { focused: boolean; hidden: boolean }) {
    this.focused = options.focused;
    this.hidden = options.hidden;
  }

  now(): number {
    return this.currentNow;
  }

  hasFocus(): boolean {
    return this.focused;
  }

  isHidden(): boolean {
    return this.hidden;
  }

  advance(ms: number): void {
    this.currentNow += ms;
  }
}
