import { describe, expect, it } from "vitest";
import { Battle } from "../../core/battle";
import { planCommander } from "../../core/commander";
import { Combat } from "../../core/combat";
import { rules, supply, ticks } from "../../core/config";
import {
  addBarracks,
  buildFailure,
  runEconomy,
  updateTerritoryIncome,
} from "../../core/economy";
import { Geometry, distanceSquared } from "../../core/geometry";
import { borderMap, tileAt, validateMap } from "../../core/map";
import { createState, hash, nextRandom } from "../../core/state";
import type { BattleEvent, Soldier } from "../../core/types";
import { runMatch } from "../../tools/run-match";
import { setScenarioOrders } from "../../tools/scenarios";

const geometry = new Geometry(borderMap);
const field = (x: number, y = 12) => tileAt(borderMap, x, y);
const noop = () => {};

describe("foundation and replay", () => {
  it("validates the authored map and detects unreachable terrain and invalid HQs", () => {
    expect(() => validateMap(borderMap)).not.toThrow();
    const blocked = {
      initialOwner: "neutral",
      buildable: false,
      capturable: false,
      walkable: false,
    } as const;
    const tiles = borderMap.tiles.map((tile, index) =>
      index % borderMap.width === 11 ? blocked : tile,
    );
    expect(() => validateMap({ ...borderMap, tiles })).toThrow(/reachable/);
    expect(() =>
      validateMap({ ...borderMap, hq: { blue: -1, red: borderMap.hq.red } }),
    ).toThrow(/HQ tile/);
  });

  it("routes around impassable terrain with a stable waypoint", () => {
    const blocked = {
      initialOwner: "neutral",
      buildable: false,
      capturable: false,
      walkable: false,
    } as const;
    const tiles = borderMap.tiles.map((tile, index) =>
      index === field(11) ? blocked : tile,
    );
    const route = new Geometry({ ...borderMap, tiles });
    const from = route.centers[field(10)];
    const to = route.centers[field(12)];
    expect(route.nextWaypoint(from, to)).toEqual(route.centers[field(10, 11)]);
    expect(route.nextWaypoint(from, to)).toEqual(route.centers[field(10, 11)]);
  });

  it("seeds and advances the RNG reproducibly, including a zero input", () => {
    const a = createState(borderMap, 0);
    const b = createState(borderMap, 0);
    const c = createState(borderMap, 917);
    expect(nextRandom(a)).toBe(nextRandom(b));
    expect(nextRandom(a)).not.toBe(nextRandom(c));
    expect(a.rng).not.toBe(0);
    expect(() => createState(borderMap, -1)).toThrow(/unsigned/);
  });

  it("matches every tick hash and emits the replayed orders in stable sequence", () => {
    const events: BattleEvent[] = [];
    const original = new Battle({
      seed: 941,
      onEvent: (event) => events.push(event),
    });
    const replay = new Battle({ seed: 941 });
    const stream = [
      {
        tick: 1,
        order: { type: "BUILD_BARRACKS", side: "blue", tile: field(10) },
      },
      { tick: 1, order: { type: "HOLD", side: "blue" } },
      { tick: 32, order: { type: "ATTACK", side: "blue", tile: field(11) } },
      { tick: 310, order: { type: "ATTACK_HQ", side: "blue" } },
    ] as const;
    for (let tick = 1; tick <= 650; tick++) {
      for (const input of stream.filter((entry) => entry.tick === tick)) {
        expect(original.queue(input.order)).toEqual(replay.queue(input.order));
      }
      original.step();
      replay.step();
      expect(hash(original.state)).toBe(hash(replay.state));
    }
    expect(
      events
        .filter((event) => event.type === "command")
        .filter((event) => event.input.order.side === "blue")
        .map(({ input }) => ({ tick: input.tick, order: input.order })),
    ).toEqual(stream);
    expect(original.snapshot()).toEqual(original.state);
  });
});

describe("construction and production", () => {
  it("pays for every fully controlled new tile linked to the faction HQ", () => {
    for (const side of ["blue", "red"] as const) {
      const enemy = side === "blue" ? "red" : "blue";
      const state = createState(borderMap, 1);
      state.barracks.length = 0;
      const [link, ...land] = Array.from({ length: 6 }, (_, index) =>
        side === "blue" ? field(11 + index) : field(12 - index, 11),
      );
      const extraTile = land.at(-1)!;
      for (const tile of land.slice(0, -1)) state.territory[tile].owner = side;
      state.territory[link].control = side === "blue" ? 99 : -99;
      updateTerritoryIncome(geometry, state);
      expect(state.armies[side].territoryIncome).toBe(0);

      state.territory[link].owner = side;
      updateTerritoryIncome(geometry, state);
      expect(state.armies[side].territoryIncome).toBe(
        5 * rules.supply.perCapturedTile,
      );
      state.territory[extraTile].owner = side;
      updateTerritoryIncome(geometry, state);
      const landIncome = 6 * rules.supply.perCapturedTile;
      expect(state.armies[side].territoryIncome).toBe(landIncome);
      expect(state.armies[enemy].territoryIncome).toBe(0);
      const before = state.armies[side].supply;
      for (let tick = 0; tick < ticks(1); tick++)
        runEconomy(geometry, state, noop);
      expect(state.armies[side].supply - before).toBe(
        supply(rules.supply.income + landIncome),
      );

      state.territory[link].owner = enemy;
      updateTerritoryIncome(geometry, state);
      expect(state.armies[side].territoryIncome).toBe(0);
      expect(state.territory[land[0]].owner).toBe(side);
      state.territory[link].owner = side;
      updateTerritoryIncome(geometry, state);
      expect(state.armies[side].territoryIncome).toBe(landIncome);
    }
  });

  it("lets both sides fund a third barracks while each of the first two trains", () => {
    for (const side of ["blue", "red"] as const) {
      const spawnedFrom = new Set<number>();
      const battle = new Battle({
        commanders: [],
        onEvent: (event) => {
          if (event.type === "spawn" && event.side === side)
            spawnedFrom.add(event.barracks);
        },
      });
      const [first, second] =
        side === "blue" ? [field(8), field(9)] : [field(15, 11), field(14, 11)];
      battle.queue({ type: "HOLD", side });
      battle.queue({ type: "BUILD_BARRACKS", side, tile: first });
      battle.step();
      expect(battle.buildOptions(side)[second]).toBe("Build cooldown");
      while (
        battle.state.tick < ticks(rules.barracks.cooldown + 1) &&
        battle.buildOptions(side)[second]
      ) {
        battle.step();
      }
      expect(spawnedFrom.size).toBe(2);
      expect(battle.buildOptions(side)[second]).toBeNull();
      battle.queue({ type: "BUILD_BARRACKS", side, tile: second });
      battle.step();
      expect(
        battle.state.barracks.filter((building) => building.side === side),
      ).toHaveLength(3);
    }
  });

  it("accepts a fourth barracks order for both factions", () => {
    const battle = new Battle({ commanders: [] });
    battle.queue({ type: "HOLD", side: "blue" });
    battle.queue({ type: "HOLD", side: "red" });
    for (const x of [8, 9, 7]) {
      const blue = field(x);
      const red = field(battle.map.width - 1 - x, 11);
      while (
        battle.state.tick < ticks(45) &&
        (battle.buildOptions("blue")[blue] ||
          battle.buildOptions("red")[red] ||
          battle.state.tick < ticks(10))
      ) {
        battle.step();
      }
      expect(battle.buildOptions("blue")[blue]).toBeNull();
      expect(battle.buildOptions("red")[red]).toBeNull();
      battle.queue({ type: "BUILD_BARRACKS", side: "blue", tile: blue });
      battle.queue({ type: "BUILD_BARRACKS", side: "red", tile: red });
      battle.step();
    }
    for (const side of ["blue", "red"] as const)
      expect(
        battle.state.barracks.filter((building) => building.side === side),
      ).toHaveLength(4);
  });

  it("validates every construction restriction and applies the same rules for both sides", () => {
    const state = createState(borderMap, 1);
    const failure = (tile: number) =>
      buildFailure(geometry, state, "blue", tile);
    expect(failure(field(13))).toBe("Enemy territory");
    expect(failure(field(11))).toBe("Neutral territory");
    expect(failure(state.hq.blue.tile)).toBe("Unbuildable tile");
    expect(failure(state.barracks[0].tile)).toBe("Occupied tile");
    state.territory[field(18)].owner = "blue";
    expect(failure(field(18))).toBe("Disconnected from HQ");
    expect(failure(field(10))).toBeNull();
    expect(buildFailure(geometry, state, "red", field(13))).toBeNull();
    addBarracks(state, "blue", field(10), noop);
    expect(state.armies.blue.supply).toBe(
      supply(rules.supply.initial - rules.barracks.cost),
    );
    expect(failure(field(9))).toBe("Build cooldown");
    state.tick += ticks(rules.barracks.cooldown);
    state.armies.blue.supply = supply(rules.barracks.cost) - 1;
    expect(failure(field(9))).toBe("Insufficient Supply");
    state.armies.blue.supply = supply(70);
    addBarracks(state, "blue", field(9), noop);
    expect(failure(field(8))).toBe("Build cooldown");
    state.tick += ticks(rules.barracks.cooldown);
    expect(failure(field(8))).toBeNull();
  });

  it("accrues and spends Supply exactly once, then spawns after five seconds", () => {
    const battle = new Battle({ commanders: [] });
    battle.queue({ type: "BUILD_BARRACKS", side: "blue", tile: field(10) });
    battle.queue({ type: "BUILD_BARRACKS", side: "blue", tile: field(9) });
    battle.queue({ type: "BUILD_BARRACKS", side: "red", tile: field(13) });
    battle.step();
    const expected =
      supply(
        rules.supply.initial - rules.barracks.cost - 2 * rules.ashigaru.cost,
      ) + rules.supply.income;
    expect(battle.state.armies.blue.supply).toBe(expected);
    expect(battle.state.armies.red.supply).toBe(expected);
    expect(battle.state.barracks).toHaveLength(4);
    for (let i = 1; i < ticks(5); i++) battle.step();
    expect(battle.state.soldiers).toHaveLength(0);
    battle.step();
    expect(battle.state.soldiers.map((unit) => unit.side)).toEqual([
      "blue",
      "red",
      "blue",
      "red",
    ]);
    expect(battle.state.armies.blue.supply).toBe(
      battle.state.armies.red.supply,
    );
    expect(battle.state.armies.blue.supply).toBeGreaterThanOrEqual(0);
  });

  it("waits at the active cap, never charges twice, and pauses training in a disabled barracks", () => {
    const state = createState(borderMap, 1);
    const blue = state.barracks[0];
    const unit: Soldier = {
      id: 0,
      x: 0,
      y: 0,
      side: "blue",
      hp: 70,
      readyAt: 0,
      anchor: null,
    };
    state.soldiers = Array.from({ length: rules.ashigaru.cap }, (_, index) => ({
      ...unit,
      id: index + 10,
    }));
    state.armies.blue.supply = supply(rules.supply.cap);
    runEconomy(geometry, state, noop);
    expect(blue.training).toBeNull();
    expect(state.armies.blue.supply).toBe(supply(rules.supply.cap));
    blue.training = 0;
    runEconomy(geometry, state, noop);
    expect(blue.training).toBe(0);
    state.soldiers.pop();
    blue.disabledUntil = 100;
    blue.training = 1;
    runEconomy(geometry, state, noop);
    expect(blue.training).toBe(1);
    blue.disabledUntil = null;
    runEconomy(geometry, state, noop);
    expect(state.soldiers.filter(({ side }) => side === "blue")).toHaveLength(
      rules.ashigaru.cap,
    );
    expect(state.armies.blue.supply).toBe(supply(rules.supply.cap));
  });

  it("spawns from the forward site with a shorter route to the opposing HQ", () => {
    const front = geometry.centers[field(10)];
    const rear = geometry.centers[field(3)];
    const objective = geometry.centers[borderMap.hq.red];
    expect(distanceSquared(front, objective)).toBeLessThan(
      distanceSquared(rear, objective),
    );
    for (const site of [field(3), field(10)]) {
      const state = createState(borderMap, 1);
      addBarracks(state, "blue", site, noop);
      state.barracks.at(-1)!.training = 1;
      runEconomy(geometry, state, noop);
      expect(state.soldiers[0]).toMatchObject(geometry.centers[site]);
    }
  });
});

describe("commander and combat", () => {
  it("chooses legal sites, falls back to HQ, then holds for ten seconds when threatened", () => {
    const state = createState(borderMap, 7);
    const first = planCommander(geometry, state, "red", true);
    const build = first.orders.find(({ type }) => type === "BUILD_BARRACKS");
    expect(build?.type).toBe("BUILD_BARRACKS");
    if (build?.type !== "BUILD_BARRACKS")
      throw new Error("Missing build order");
    expect(buildFailure(geometry, state, "red", build.tile)).toBeNull();
    expect(build.tile % borderMap.width).toBeGreaterThanOrEqual(15);
    expect(first.rationale).toMatch(/Attack HQ/);
    addBarracks(state, "red", build.tile, noop);
    const hq = state.hq.red.tile;
    state.soldiers.push({
      ...geometry.centers[hq],
      id: 99,
      side: "blue",
      hp: 70,
      readyAt: 0,
      anchor: null,
    });
    expect(planCommander(geometry, state, "red", true).orders).toEqual([
      { type: "HOLD", side: "red" },
    ]);
    expect(state.armies.red.holdUntil).toBe(ticks(10));
    state.soldiers = [];
    state.tick = ticks(10) - 1;
    expect(planCommander(geometry, state, "red", true).rationale).toMatch(
      /Maintaining/,
    );
    state.tick++;
    expect(planCommander(geometry, state, "red", true).rationale).toMatch(
      /Attack HQ/,
    );
  });

  it("lets AI expand beyond three barracks while respecting cooldown, Supply, and troop caps", () => {
    const battle = new Battle({ commanders: ["blue", "red"], seed: 42 });
    const lastBuild = {
      blue: -ticks(rules.barracks.cooldown),
      red: -ticks(rules.barracks.cooldown),
    };
    let peakBarracks = 0;
    const audited = new Battle({
      commanders: ["blue", "red"],
      seed: 42,
      onEvent: (event) => {
        if (event.type === "command") expect(event.rejected).toBeNull();
        if (event.type !== "barracks" || event.status !== "built") return;
        expect(event.tick - lastBuild[event.side]).toBeGreaterThanOrEqual(
          ticks(rules.barracks.cooldown),
        );
        lastBuild[event.side] = event.tick;
      },
    });
    for (let tick = 0; tick < ticks(150); tick++) {
      battle.step();
      audited.step();
      for (const side of ["blue", "red"] as const) {
        expect(battle.state.armies[side].supply).toBeGreaterThanOrEqual(0);
        expect(
          battle.state.soldiers.filter((unit) => unit.side === side).length,
        ).toBeLessThanOrEqual(rules.ashigaru.cap);
        peakBarracks = Math.max(
          peakBarracks,
          battle.state.barracks.filter((building) => building.side === side)
            .length,
        );
      }
    }
    expect(lastBuild.red).toBeGreaterThan(0);
    expect(peakBarracks).toBeGreaterThan(3);
    expect(hash(battle.state)).toBe(hash(audited.state));
  });

  it("applies simultaneous damage and removes dead soldiers before the next fight", () => {
    const combat = new Combat(geometry);
    const state = createState(borderMap, 11);
    const point = geometry.centers[field(11)];
    state.soldiers = [
      {
        ...point,
        id: 5,
        side: "blue",
        hp: rules.ashigaru.damage,
        readyAt: 0,
        anchor: null,
      },
      {
        ...point,
        id: 6,
        side: "red",
        hp: rules.ashigaru.damage,
        readyAt: 0,
        anchor: null,
      },
    ];
    const events: BattleEvent[] = [];
    combat.resolve(state, (event) => events.push(event));
    combat.resolve(state, (event) => events.push(event));
    expect(state.soldiers).toHaveLength(0);
    expect(events.filter(({ type }) => type === "death")).toHaveLength(2);
  });

  it("finishes at the first HQ defeat and freezes the finished match", () => {
    const events: BattleEvent[] = [];
    const battle = new Battle({
      commanders: [],
      seed: 1,
      onEvent: (event) => events.push(event),
    });
    while (!battle.state.result) {
      setScenarioOrders(battle, "forward-vs-rear");
      battle.step();
    }
    expect(battle.state.result.reason).toBe("hq");
    const fallen = battle.state.result.winner === "blue" ? "red" : "blue";
    expect(battle.state.hq[fallen].hp).toBe(0);
    const finished = battle.snapshot();
    expect(battle.queue({ type: "HOLD", side: "red" })).toBeUndefined();
    battle.step();
    expect(battle.state).toEqual(finished);
    expect(events.filter(({ type }) => type === "result")).toHaveLength(1);
  });

  it("ends a symmetric stalemate at the time cap without a premature defeat", () => {
    const battle = new Battle({ commanders: [], seed: 1 });
    battle.queue({ type: "HOLD", side: "blue" });
    battle.queue({ type: "HOLD", side: "red" });
    for (let tick = 0; tick < ticks(rules.matchSeconds) - 1; tick++)
      battle.step();
    expect(battle.lastProgress).toBe(0);
    expect(battle.state.result).toBeNull();
    battle.step();
    expect(battle.state.result).toEqual({ winner: "draw", reason: "time" });
  });

  it("uses normal orders to build on captured land, lose it to Red, and reclaim the same tile", () => {
    const match = runMatch(1, "counterattack");
    const bridgehead = field(12);
    expect(
      match.territoryTimeline
        .filter(({ tile }) => tile === bridgehead)
        .map(({ to }) => to),
    ).toEqual(["blue", "red", "blue"]);
    expect(
      match.barracks
        .filter(({ tile }) => tile === bridgehead)
        .map(({ side, status }) => [side, status]),
    ).toEqual([
      ["blue", "built"],
      ["blue", "disabled"],
      ["blue", "destroyed"],
    ]);
  });
});
