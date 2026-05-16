import { describe, expect, it } from "vitest";
import type { NodeId, OutlineNode, OutlineState } from "../model/types.js";
import {
  moveNode,
  moveTabToNewLiveWindow
} from "../model/outline.js";
import {
  commandForDropPlacement,
  dropModeForPointer,
  dropPlacementForNode,
  dropPlacementForRoot
} from "./drop-target.js";

describe("dropModeForPointer", () => {
  it("maps top, middle, and bottom row thirds to drop modes", () => {
    expect(dropModeForPointer(4, 30)).toBe("before");
    expect(dropModeForPointer(15, 30)).toBe("inside");
    expect(dropModeForPointer(26, 30)).toBe("after");
  });
});

describe("dropPlacementForNode", () => {
  it("corrects the final index when moving an earlier sibling after a later sibling", () => {
    const state = outlineState(["tab:a", "tab:b", "tab:c", "tab:d"]);
    const placement = dropPlacementForNode(state, "tab:a", "tab:c", "after");

    expect(placement && commandForDropPlacement(placement)).toEqual({
      type: "moveNode",
      nodeId: "tab:a",
      parentId: "window:1",
      index: 2
    });
  });

  it("keeps the target index when moving a later sibling before an earlier sibling", () => {
    const state = outlineState(["tab:a", "tab:b", "tab:c", "tab:d"]);
    const placement = dropPlacementForNode(state, "tab:d", "tab:b", "before");

    expect(placement && commandForDropPlacement(placement)).toEqual({
      type: "moveNode",
      nodeId: "tab:d",
      parentId: "window:1",
      index: 1
    });
  });

  it("rejects self drops", () => {
    const state = outlineState(["tab:a", "tab:b"]);

    expect(dropPlacementForNode(state, "tab:a", "tab:a", "inside")).toBeUndefined();
  });

  it("rejects drops into a dragged node's own descendants", () => {
    const state = outlineState(["tab:a", "tab:b"]);
    state.nodes["tab:a"]!.childIds = ["tab:a-child"];
    state.nodes["tab:a-child"] = tabNode("tab:a-child", "tab:a");

    expect(dropPlacementForNode(state, "tab:a", "tab:a-child", "inside")).toBeUndefined();
  });

  it("rejects window drops inside the tab tree", () => {
    const state = outlineState(["tab:a", "tab:b"]);
    state.rootIds.push("window:2");
    state.nodes["window:2"] = {
      ...windowNode([]),
      id: "window:2",
      title: "Window",
      live: { windowId: 2 }
    };

    expect(dropPlacementForNode(state, "window:2", "tab:a", "inside")).toBeUndefined();
    expect(dropPlacementForNode(state, "window:2", "tab:a", "before")).toBeUndefined();
    expect(dropPlacementForNode(state, "window:2", "window:1", "inside")).toBeUndefined();
  });
});

describe("dropPlacementForRoot", () => {
  it("creates a new-window command for tab nodes", () => {
    const state = outlineState(["tab:a"]);
    const placement = dropPlacementForRoot(state, "tab:a");

    expect(placement && commandForDropPlacement(placement)).toEqual({
      type: "moveNodeToNewWindow",
      nodeId: "tab:a",
      index: 1
    });
  });

  it("creates a new-window command when a tab is dropped between root windows", () => {
    const state = outlineState(["tab:a"]);
    state.rootIds.push("window:2");
    state.nodes["window:2"] = {
      ...windowNode([]),
      id: "window:2",
      title: "Window",
      live: { windowId: 2 }
    };

    const placement = dropPlacementForNode(state, "tab:a", "window:2", "before");

    expect(placement && commandForDropPlacement(placement)).toEqual({
      type: "moveNodeToNewWindow",
      nodeId: "tab:a",
      index: 1
    });
  });

  it("creates a root move command for window nodes", () => {
    const state = outlineState(["tab:a"]);
    state.rootIds.push("window:2");
    state.nodes["window:2"] = {
      ...windowNode([]),
      id: "window:2",
      title: "Window",
      live: { windowId: 2 }
    };

    const placement = dropPlacementForRoot(state, "window:1");

    expect(placement && commandForDropPlacement(placement)).toEqual({
      type: "moveNode",
      nodeId: "window:1",
      index: 1
    });
  });

  it("round-trips generated drop placements through model moves", () => {
    let checkedPlacements = 0;

    for (let seed = 1; seed <= 48; seed += 1) {
      const rng = seededRandom(seed);
      const context: GeneratedDropContext = {
        state: generatedDropState(seed),
        rng,
        history: [`seed ${seed}`],
        nextWindowId: 1000
      };

      assertDropStructureInvariants(context.state, context.history);

      for (let step = 0; step < 24; step += 1) {
        const nodeIds = Object.keys(context.state.nodes).sort();
        if (nodeIds.length < 2) {
          break;
        }

        const sourceId = pickOne(context.rng, nodeIds);
        const placement = generatedDropPlacement(context, sourceId);
        if (!placement) {
          continue;
        }

        checkedPlacements += 1;
        const command = commandForDropPlacement(placement);
        const subtreeBefore = collectDropSubtreeIds(context.state, sourceId).sort();
        context.history.push(`step ${step + 1}: ${command.type} ${sourceId}`);
        context.state = applyDropCommand(context, command);

        assertDropStructureInvariants(context.state, context.history);
        assertMovedSubtreePreserved(context.state, subtreeBefore, context.history);
        assertDropCommandPosition(context.state, command, context.history);
      }
    }

    expect(checkedPlacements).toBeGreaterThan(0);
  });
});

function outlineState(tabIds: NodeId[]): OutlineState {
  return {
    version: 1,
    rootIds: ["window:1"],
    nodes: {
      "window:1": windowNode(tabIds),
      ...Object.fromEntries(tabIds.map((id) => [id, tabNode(id, "window:1")]))
    }
  };
}

function windowNode(childIds: NodeId[]): OutlineNode {
  return {
    id: "window:1",
    kind: "window",
    status: "live",
    childIds,
    title: "Window",
    collapsed: false,
    createdAt: 1,
    updatedAt: 1,
    live: { windowId: 1 }
  };
}

function tabNode(id: NodeId, parentId: NodeId): OutlineNode {
  return {
    id,
    kind: "tab",
    status: "live",
    parentId,
    childIds: [],
    title: id,
    collapsed: false,
    createdAt: 1,
    updatedAt: 1,
    live: { tabId: Number(id.replace(/\D/g, "")) || 1, windowId: 1 }
  };
}

type GeneratedDropContext = {
  state: OutlineState;
  rng: () => number;
  history: string[];
  nextWindowId: number;
};

type DropCommand = ReturnType<typeof commandForDropPlacement>;

function generatedDropState(seed: number): OutlineState {
  const rng = seededRandom(seed);
  const state: OutlineState = {
    version: 1,
    rootIds: [],
    nodes: {}
  };
  const windowCount = 2 + Math.floor(rng() * 2);
  let nextTabId = 1;

  for (let windowIndex = 1; windowIndex <= windowCount; windowIndex += 1) {
    const windowId = `window:${windowIndex}`;
    const runtimeWindowId = windowIndex;
    state.rootIds.push(windowId);
    state.nodes[windowId] = {
      id: windowId,
      kind: "window",
      status: "live",
      childIds: [],
      title: "Window",
      collapsed: false,
      createdAt: seed,
      updatedAt: seed,
      live: { windowId: runtimeWindowId }
    };

    const parentCandidates: NodeId[] = [windowId];
    const tabCount = 2 + Math.floor(rng() * 3);
    for (let tabIndex = 0; tabIndex < tabCount; tabIndex += 1) {
      const tabId = nextTabId;
      nextTabId += 1;
      const nodeId = `tab:${tabId}`;
      const parentId = rng() < 0.55 ? pickOne(rng, parentCandidates) : windowId;
      const parent = requireDropNode(state, parentId);
      parent.childIds.push(nodeId);
      state.nodes[nodeId] = {
        id: nodeId,
        kind: "tab",
        status: "live",
        parentId,
        childIds: [],
        title: `Tab ${tabId}`,
        collapsed: false,
        createdAt: seed,
        updatedAt: seed,
        active: tabIndex === 0,
        live: { tabId, windowId: runtimeWindowId }
      };
      parentCandidates.push(nodeId);
    }
  }

  return state;
}

function generatedDropPlacement(context: GeneratedDropContext, sourceId: NodeId): ReturnType<typeof dropPlacementForNode> {
  if (context.rng() < 0.25) {
    context.history.push(`root drop ${sourceId}`);
    return dropPlacementForRoot(context.state, sourceId);
  }

  const nodeIds = Object.keys(context.state.nodes).sort();
  const targetId = pickOne(context.rng, nodeIds);
  const mode = pickOne(context.rng, ["before", "inside", "after"] as const);
  context.history.push(`node drop ${sourceId} ${mode} ${targetId}`);
  return dropPlacementForNode(context.state, sourceId, targetId, mode);
}

function applyDropCommand(context: GeneratedDropContext, command: DropCommand): OutlineState {
  if (command.type === "moveNodeToNewWindow") {
    const windowId = context.nextWindowId;
    context.nextWindowId += 1;
    return moveTabToNewLiveWindow(context.state, command.nodeId, {
      id: windowId,
      focused: false,
      incognito: false
    }, {
      now: windowId,
      ...(typeof command.index === "number" ? { rootIndex: command.index } : {})
    });
  }

  if (command.type === "moveNode") {
    return moveNode(context.state, command.nodeId, {
      ...(command.parentId ? { parentId: command.parentId } : {}),
      index: command.index
    });
  }

  return context.state;
}

function assertMovedSubtreePreserved(state: OutlineState, subtreeBefore: NodeId[], history: string[]): void {
  for (const nodeId of subtreeBefore) {
    dropInvariant(Boolean(state.nodes[nodeId]), `moved subtree node ${nodeId} is missing`, history);
  }
}

function assertDropCommandPosition(state: OutlineState, command: DropCommand, history: string[]): void {
  if (command.type === "moveNodeToNewWindow") {
    const newWindow = Object.values(state.nodes).find((node) =>
      node.kind === "window" && node.childIds.includes(command.nodeId)
    );
    dropInvariant(Boolean(newWindow), `new window for ${command.nodeId} is missing`, history);
    dropInvariant(
      state.nodes[command.nodeId]?.parentId === newWindow?.id,
      `source ${command.nodeId} does not point to its new window`,
      history
    );
    return;
  }

  if (command.type !== "moveNode") {
    return;
  }

  const siblings = command.parentId
    ? requireDropNode(state, command.parentId).childIds
    : state.rootIds;
  const actualIndex = siblings.indexOf(command.nodeId);
  dropInvariant(actualIndex >= 0, `source ${command.nodeId} is not in its target siblings`, history);
  dropInvariant(
    actualIndex === Math.min(command.index, siblings.length - 1),
    `source ${command.nodeId} landed at index ${actualIndex}, expected ${command.index}`,
    history
  );
}

function assertDropStructureInvariants(state: OutlineState, history: string[]): void {
  dropInvariant(new Set(state.rootIds).size === state.rootIds.length, "rootIds contain duplicates", history);
  dropInvariantEqual(reachableDropNodeIds(state), Object.keys(state.nodes).sort(), "all nodes are reachable", history);

  for (const rootId of state.rootIds) {
    const root = state.nodes[rootId];
    dropInvariant(Boolean(root), `root node ${rootId} is missing`, history);
    dropInvariant(!root?.parentId, `root node ${rootId} has parent ${root?.parentId}`, history);
  }

  for (const [nodeId, node] of Object.entries(state.nodes)) {
    dropInvariant(node.id === nodeId, `node key ${nodeId} does not match id ${node.id}`, history);
    dropInvariant(
      new Set(node.childIds).size === node.childIds.length,
      `node ${nodeId} has duplicate children`,
      history
    );
    dropInvariant(!hasDropParentCycle(state, nodeId), `node ${nodeId} has a parent cycle`, history);

    if (node.parentId) {
      const parent = state.nodes[node.parentId];
      dropInvariant(Boolean(parent), `node ${nodeId} has missing parent ${node.parentId}`, history);
      dropInvariant(
        Boolean(parent?.childIds.includes(nodeId)),
        `parent ${node.parentId} does not include child ${nodeId}`,
        history
      );
    }

    for (const childId of node.childIds) {
      const child = state.nodes[childId];
      dropInvariant(Boolean(child), `node ${nodeId} has missing child ${childId}`, history);
      dropInvariant(child?.parentId === nodeId, `child ${childId} does not point back to ${nodeId}`, history);
    }
  }
}

function collectDropSubtreeIds(state: OutlineState, nodeId: NodeId): NodeId[] {
  const ids: NodeId[] = [];
  const visited = new Set<NodeId>();

  function visit(currentId: NodeId): void {
    if (visited.has(currentId)) {
      return;
    }
    visited.add(currentId);
    const node = state.nodes[currentId];
    if (!node) {
      return;
    }
    ids.push(currentId);
    for (const childId of node.childIds) {
      visit(childId);
    }
  }

  visit(nodeId);
  return ids;
}

function reachableDropNodeIds(state: OutlineState): NodeId[] {
  const ids: NodeId[] = [];
  const visited = new Set<NodeId>();

  function visit(nodeId: NodeId): void {
    if (visited.has(nodeId)) {
      return;
    }
    visited.add(nodeId);
    const node = state.nodes[nodeId];
    if (!node) {
      return;
    }
    ids.push(nodeId);
    for (const childId of node.childIds) {
      visit(childId);
    }
  }

  for (const rootId of state.rootIds) {
    visit(rootId);
  }

  return ids.sort();
}

function hasDropParentCycle(state: OutlineState, nodeId: NodeId): boolean {
  const seen = new Set<NodeId>();
  let current = state.nodes[nodeId];
  while (current?.parentId) {
    if (seen.has(current.id)) {
      return true;
    }
    seen.add(current.id);
    current = state.nodes[current.parentId];
  }
  return false;
}

function requireDropNode(state: OutlineState, nodeId: NodeId): OutlineNode {
  const node = state.nodes[nodeId];
  if (!node) {
    throw new Error(`Missing node ${nodeId}`);
  }
  return node;
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function pickOne<T>(rng: () => number, values: T[]): T {
  return values[Math.floor(rng() * values.length)]!;
}

function dropInvariant(condition: boolean, message: string, history: string[]): void {
  if (!condition) {
    throw new Error(`${message}\nTrace:\n${history.join("\n")}`);
  }
}

function dropInvariantEqual<T>(actual: T, expected: T, message: string, history: string[]): void {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  dropInvariant(
    actualJson === expectedJson,
    `${message}\nExpected: ${expectedJson}\nReceived: ${actualJson}`,
    history
  );
}
