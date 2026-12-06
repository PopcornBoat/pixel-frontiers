import { planCommander } from "./commander";
import { Combat, resetDefensiveAnchors } from "./combat";
import { rules, ticks } from "./config";
import {
  addBarracks,
  buildFailure,
  connectedLand,
  runEconomy,
  updateBarracksTerritory,
  updateTerritoryIncome,
} from "./economy";
import { Geometry } from "./geometry";
import { borderMap, territoryCount } from "./map";
import { createState } from "./state";
import { Capture, onFrontier } from "./territory";
import { factions, opponent } from "./types";
import type {
  BattleMap,
  BattleState,
  BuildFailure,
  EventSink,
  Faction,
  Order,
  Result,
  StampedOrder,
} from "./types";

type ReadonlyState<T> = T extends object
  ? { readonly [Key in keyof T]: ReadonlyState<T[Key]> }
  : T;

interface BattleOptions {
  map?: BattleMap;
  seed?: number;
  commanders?: readonly Faction[];
  commandersBuild?: boolean;
  onEvent?: EventSink;
  onPressure?: (
    tick: number,
    tile: number,
    control: number,
    remainder: number,
  ) => void;
}

export class Battle {
  readonly map: BattleMap;
  private readonly geometry: Geometry;
  private readonly capture: Capture;
  private readonly combat: Combat;
  private readonly data: BattleState;
  private readonly commanders: readonly Faction[];
  private readonly commandersBuild: boolean;
  private readonly emit: EventSink;
  private readonly observe: EventSink = (event) => this.emit(event);
  private readonly trace:
    ((tile: number, control: number, remainder: number) => void) | undefined;
  lastProgress = 0;

  constructor(options: BattleOptions = {}) {
    this.map = options.map ?? borderMap;
    this.geometry = new Geometry(this.map);
    this.capture = new Capture(this.geometry);
    this.combat = new Combat(this.geometry);
    this.data = createState(this.map, options.seed ?? rules.defaultSeed);
    this.commanders = options.commanders ?? ["red"];
    this.commandersBuild = options.commandersBuild ?? true;
    this.emit = options.onEvent ?? (() => {});
    const listener = options.onPressure;
    this.trace =
      listener &&
      ((tile, control, remainder) =>
        listener(this.data.tick, tile, control, remainder));
  }

  get state(): ReadonlyState<BattleState> {
    return this.data;
  }

  snapshot(): BattleState {
    return structuredClone(this.data);
  }

  buildOptions(side: Faction): readonly (BuildFailure | null)[] {
    const land = connectedLand(this.geometry, this.data, side);
    return this.map.tiles.map((_, tile) =>
      buildFailure(this.geometry, this.data, side, tile, land),
    );
  }

  canAttack(side: Faction, tile: number): boolean {
    return (
      tile === this.map.hq[opponent(side)] ||
      onFrontier(this.geometry, this.data, tile, side)
    );
  }

  queue(order: Order): StampedOrder | undefined {
    if (this.data.result) return;
    const input = {
      tick: this.data.tick + 1,
      sequence: this.data.commandSequence++,
      order: { ...order },
    };
    this.data.pending.push(input);
    return structuredClone(input);
  }

  private apply(input: StampedOrder, source: "external" | "commander"): void {
    const { order } = input;
    const { side } = order;
    const army = this.data.armies[side];
    let rejected: string | null = null;
    switch (order.type) {
      case "BUILD_BARRACKS":
        rejected = buildFailure(this.geometry, this.data, side, order.tile);
        if (!rejected) addBarracks(this.data, side, order.tile, this.observe);
        break;
      case "HOLD":
        if (army.strategy.type !== "hold")
          resetDefensiveAnchors(this.data, side);
        army.strategy = { type: "hold" };
        break;
      case "ATTACK":
      case "ATTACK_HQ": {
        const tile =
          order.type === "ATTACK" ? order.tile : this.map.hq[opponent(side)];
        if (!this.canAttack(side, tile))
          rejected = "Choose an opposing frontier tile or enemy HQ";
        else army.strategy = { type: "attack", tile };
        break;
      }
    }
    this.emit({
      type: "command",
      tick: this.data.tick,
      source,
      input,
      rejected,
    });
  }

  step(): void {
    const state = this.data;
    if (state.result) return;
    state.tick++;
    for (const input of state.pending) this.apply(input, "external");
    state.pending.length = 0;
    if ((state.tick - 1) % ticks(rules.commander.interval) === 0) {
      // Plan both sides against the same public position before applying either plan.
      const decisions = factions
        .filter((side) => this.commanders.includes(side))
        .map((side) => ({
          side,
          ...planCommander(this.geometry, state, side, this.commandersBuild),
        }));
      for (const { side, rationale, orders } of decisions) {
        this.emit({
          type: "commander",
          side,
          tick: state.tick,
          rationale,
          orders,
        });
        for (const order of orders)
          this.apply(
            { tick: state.tick, sequence: state.commandSequence++, order },
            "commander",
          );
      }
    }

    const hqDamage = this.combat.resolve(state, this.observe);
    const hqResult = this.hqResult();
    if (hqDamage) this.lastProgress = state.tick;
    if (hqResult) {
      this.finish(hqResult);
      return;
    }

    const capture = this.capture.resolve(state, this.observe, this.trace);
    if (capture) this.lastProgress = state.tick;
    if (capture === "ownership") updateTerritoryIncome(this.geometry, state);
    updateBarracksTerritory(state, this.observe);
    runEconomy(this.geometry, state, this.observe);
    if (state.tick >= ticks(rules.matchSeconds)) this.finish(this.timeResult());
  }

  private hqResult(): Result | undefined {
    const { blue, red } = this.data.hq;
    if (blue.hp && red.hp) return;
    return { winner: blue.hp ? "blue" : red.hp ? "red" : "draw", reason: "hq" };
  }

  private timeResult(): Result {
    const { hq, territory, soldiers } = this.data;
    const unitHp = { blue: 0, red: 0 };
    for (const unit of soldiers) unitHp[unit.side] += unit.hp;
    const difference =
      hq.blue.hp - hq.red.hp ||
      territoryCount(this.map, territory, "blue") -
        territoryCount(this.map, territory, "red") ||
      unitHp.blue - unitHp.red;
    return {
      winner: difference > 0 ? "blue" : difference < 0 ? "red" : "draw",
      reason: "time",
    };
  }

  private finish(result: Result): void {
    this.data.result = result;
    this.emit({ type: "result", tick: this.data.tick, result });
  }
}
