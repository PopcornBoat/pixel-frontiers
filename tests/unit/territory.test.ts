import { describe, expect, it } from "vitest";
import { buildFailure, updateBarracksTerritory } from "../../core/economy";
import { position, rules, ticks } from "../../core/config";
import { Geometry } from "../../core/geometry";
import { borderMap, tileAt } from "../../core/map";
import { createState } from "../../core/state";
import { Capture } from "../../core/territory";
import type {
  BattleEvent,
  BattleState,
  Faction,
  Soldier,
} from "../../core/types";

const geometry = new Geometry(borderMap);
const field = (x: number, y = 12) => tileAt(borderMap, x, y);

function pressure(side: Faction, tile: number, count = 3): Soldier[] {
  return Array.from({ length: count }, (_, index) => ({
    ...geometry.centers[tile],
    id: index + (side === "blue" ? 10 : 20),
    side,
    hp: rules.ashigaru.hp,
    readyAt: 0,
    anchor: null,
  }));
}

function resolve(
  capture: Capture,
  state: BattleState,
  count: number,
  events: BattleEvent[] = [],
): void {
  for (let index = 0; index < count; index++) {
    state.tick++;
    capture.resolve(state, (event) => events.push(event));
  }
}

describe("reversible territory", () => {
  it("crosses the whole meter in both directions while preserving previous ownership", () => {
    const state = createState(borderMap, 10);
    const capture = new Capture(geometry);
    const tile = field(11);
    const meter = state.territory[tile];
    state.territory[field(12)].owner = "red";
    state.soldiers = pressure("blue", tile);
    resolve(capture, state, ticks(5));
    expect(meter).toEqual({ owner: "blue", control: 100, remainder: 0 });
    state.soldiers = pressure("red", tile, 4);
    resolve(capture, state, ticks(5));
    expect(meter).toEqual({ owner: "blue", control: 0, remainder: 0 });
    expect(buildFailure(geometry, state, "red", tile)).toBe("Enemy territory");
    resolve(capture, state, ticks(5) - 1);
    expect(meter.owner).toBe("blue");
    resolve(capture, state, 1);
    expect(meter).toEqual({ owner: "red", control: -100, remainder: 0 });
    state.soldiers = pressure("blue", tile);
    resolve(capture, state, ticks(10));
    expect(meter).toEqual({ owner: "blue", control: 100, remainder: 0 });
    expect(buildFailure(geometry, state, "blue", tile)).toBeNull();
  });

  it("keeps fractional pressure and freezes it with opponents, dead soldiers, or an empty tile", () => {
    const state = createState(borderMap, 7);
    const capture = new Capture(geometry);
    const tile = field(11);
    const [blue] = pressure("blue", tile);
    const [red] = pressure("red", tile);
    state.soldiers = [blue];
    resolve(capture, state, 2);
    expect(state.territory[tile]).toEqual({
      owner: "neutral",
      control: 0,
      remainder: 40,
    });
    state.soldiers = [blue, red];
    resolve(capture, state, 23);
    blue.hp = 0;
    state.soldiers = [blue];
    resolve(capture, state, 3);
    state.soldiers = [];
    resolve(capture, state, 10);
    expect(state.territory[tile]).toEqual({
      owner: "neutral",
      control: 0,
      remainder: 40,
    });
  });

  it("uses stable pre-capture adjacency, blocks deep capture, and preserves HQ tiles", () => {
    const state = createState(borderMap, 7);
    const capture = new Capture(geometry);
    const first = field(11);
    const second = field(12);
    const deep = field(18);
    state.territory[first].control = 99;
    state.territory[second].control = 99;
    const overlap = pressure("blue", first);
    for (const unit of overlap) unit.x += position(0.5);
    state.soldiers = [
      ...overlap,
      ...pressure("blue", deep),
      ...pressure("blue", state.hq.red.tile),
    ];
    const events: BattleEvent[] = [];
    resolve(capture, state, 1, events);
    expect(state.territory[first].owner).toBe("blue");
    expect(state.territory[second].owner).toBe("neutral");
    expect(state.territory[deep].control).toBe(-100);
    expect(state.territory[state.hq.red.tile].control).toBe(-100);
    resolve(capture, state, 1, events);
    expect(events.map((event) => event.tick)).toEqual([1, 2]);
    expect(state.territory[second].owner).toBe("blue");
  });

  it("disables on ownership loss, preserves training through restoration, and expires without conversion", () => {
    const state = createState(borderMap, 10);
    const capture = new Capture(geometry);
    const building = state.barracks[0];
    const tile = building.tile;
    const events: BattleEvent[] = [];
    const emit = (event: BattleEvent) => events.push(event);
    building.training = ticks(2);
    state.territory[tile] = { owner: "blue", control: -99, remainder: 0 };
    state.territory[tile + 1].owner = "red";
    state.soldiers = pressure("red", tile);
    resolve(capture, state, 1, events);
    updateBarracksTerritory(state, emit);
    expect(building.disabledUntil).toBe(
      state.tick + ticks(rules.barracks.grace),
    );
    expect(building.training).toBe(ticks(2));
    expect(building.side).toBe("blue");

    // A preloaded meter exercises the grace recovery branch at the configured rate.
    state.territory[tile].control = 99;
    state.soldiers = pressure("blue", tile);
    resolve(capture, state, 1, events);
    updateBarracksTerritory(state, emit);
    expect(building.disabledUntil).toBeNull();
    expect(building.training).toBe(ticks(2));
    state.territory[tile].control = -99;
    state.soldiers = pressure("red", tile);
    resolve(capture, state, 1, events);
    updateBarracksTerritory(state, emit);
    state.tick += ticks(rules.barracks.grace) - 1;
    updateBarracksTerritory(state, emit);
    expect(state.barracks).toContain(building);
    expect(buildFailure(geometry, state, "red", tile)).toBe("Occupied tile");
    state.tick++;
    updateBarracksTerritory(state, emit);
    expect(state.barracks).not.toContain(building);
    expect(
      events
        .filter((event) => event.type === "barracks")
        .map((event) => event.status),
    ).toEqual(["disabled", "restored", "disabled", "destroyed"]);
  });
});
