import { Battle } from "../core/battle";
import { rules, supply, ticks } from "../core/config";
import { territoryCount } from "../core/map";
import { hash } from "../core/state";
import type { BattleEvent, Faction, StampedOrder } from "../core/types";
import { setScenarioOrders } from "./scenarios";
import type { Scenario } from "./scenarios";

const pair = () => ({ blue: 0, red: 0 });

export function quantile(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

export function runMatch(
  seed: number,
  scenario: Scenario,
  trace = false,
  replay?: readonly StampedOrder[],
) {
  const income = pair();
  const trained = pair();
  const losses = pair();
  const peakUnits = pair();
  const captured = pair();
  const pathFailures = new Set<string>();
  const territoryTimeline: Extract<BattleEvent, { type: "ownership" }>[] = [];
  const barracks: Extract<BattleEvent, { type: "barracks" }>[] = [];
  const decisions: Extract<BattleEvent, { type: "commander" }>[] = [];
  const inputs: StampedOrder[] = [];
  const controls: [
    tick: number,
    tile: number,
    control: number,
    remainder: number,
  ][] = [];
  const stallWarnings: number[] = [];
  const durations: number[] = [];
  let lastStall = 0;
  let replayIndex = 0;
  function onEvent(event: BattleEvent): void {
    switch (event.type) {
      case "command":
        if (event.source === "external") inputs.push(event.input);
        break;
      case "income":
        income[event.side] += event.amount;
        break;
      case "spawn":
        trained[event.side]++;
        break;
      case "death":
        losses[event.side]++;
        break;
      case "ownership":
        captured[event.to]++;
        territoryTimeline.push(event);
        break;
      case "barracks":
        barracks.push(event);
        break;
      case "commander":
        if (trace || event.orders.length) decisions.push(event);
        break;
      case "path-failure":
        pathFailures.add(`${event.unit}:${event.tile}`);
        break;
    }
  }
  const battle = new Battle({
    seed,
    commanders: scenario === "baseline" ? ["blue", "red"] : [],
    onEvent,
    ...(trace
      ? {
          onPressure: (tick, tile, control, remainder) =>
            controls.push([tick, tile, control, remainder]),
        }
      : {}),
  });
  const started = performance.now();
  while (!battle.state.result) {
    if (replay) {
      while (replay[replayIndex]?.tick === battle.state.tick + 1) {
        const input = replay[replayIndex++];
        const queued = battle.queue(input.order);
        if (queued?.sequence !== input.sequence)
          throw new Error(`Invalid replay sequence at tick ${input.tick}.`);
      }
    } else setScenarioOrders(battle, scenario);
    const before = performance.now();
    battle.step();
    durations.push(performance.now() - before);
    const { tick } = battle.state;
    if (
      tick - Math.max(battle.lastProgress, lastStall) >=
      ticks(rules.stallSeconds)
    ) {
      stallWarnings.push(tick);
      lastStall = tick;
    }
    const alive = pair();
    for (const unit of battle.state.soldiers) alive[unit.side]++;
    peakUnits.blue = Math.max(peakUnits.blue, alive.blue);
    peakUnits.red = Math.max(peakUnits.red, alive.red);
  }
  if (replay && replayIndex !== replay.length)
    throw new Error("Unconsumed replay inputs.");
  const runtimeMs = performance.now() - started;
  const { hq, territory, soldiers, tick, contentHash, mapId, result } =
    battle.state;
  const alive = pair();
  for (const unit of soldiers) alive[unit.side]++;
  const owned = (side: Faction) => territoryCount(battle.map, territory, side);
  const fronts = { blue: -1, red: -1 };
  for (let index = 0; index < battle.map.tiles.length; index++) {
    const owner = territory[index].owner;
    if (owner === "neutral") continue;
    const x = index % battle.map.width;
    const progress = owner === "blue" ? x : battle.map.width - 1 - x;
    fronts[owner] = Math.max(fronts[owner], progress);
  }
  const initialFront = pair();
  for (let index = 0; index < battle.map.tiles.length; index++) {
    const owner = battle.map.tiles[index].initialOwner;
    if (owner === "neutral") continue;
    const x = index % battle.map.width;
    initialFront[owner] = Math.max(
      initialFront[owner],
      owner === "blue" ? x : battle.map.width - 1 - x,
    );
  }
  const reversals = territoryTimeline.filter(
    ({ from }) => from !== "neutral",
  ).length;
  return {
    seed,
    scenario,
    mapId,
    contentHash,
    hash: hash(battle.state),
    result: result!,
    elapsedTicks: tick,
    income: { blue: income.blue / supply(1), red: income.red / supply(1) },
    hqHp: { blue: hq.blue.hp, red: hq.red.hp },
    ashigaru: { trained, alive, peak: peakUnits, losses },
    territory: { blue: owned("blue"), red: owned("red"), captured, reversals },
    frontlineDisplacement: {
      blue: fronts.blue - initialFront.blue,
      red: fronts.red - initialFront.red,
    },
    inputs,
    barracks,
    decisions,
    territoryTimeline,
    stallWarnings,
    pathFailures: [...pathFailures],
    ...(trace ? { controls } : {}),
    runtime: {
      totalMs: runtimeMs,
      tickP50Ms: quantile(durations, 0.5),
      tickP95Ms: quantile(durations, 0.95),
    },
  };
}
