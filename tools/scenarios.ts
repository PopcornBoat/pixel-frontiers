import { tileAt, tileDistance } from "../core/map";
import { ticks } from "../core/config";
import { opponent } from "../core/types";
import type { Faction } from "../core/types";
import type { Battle } from "../core/battle";

export const scenarios = [
  "baseline",
  "forward-vs-rear",
  "rear-vs-forward",
  "attack-vs-hold",
  "expansion-vs-defense",
  "counterattack",
] as const;
export type Scenario = (typeof scenarios)[number];

export function setScenarioOrders(battle: Battle, scenario: Scenario): void {
  const { tick } = battle.state;
  const { map } = battle;
  const place = (side: Faction, x: number, y: number) => {
    const tile =
      side === "blue"
        ? tileAt(map, x, y)
        : tileAt(map, map.width - 1 - x, map.height - 1 - y);
    battle.queue({ type: "BUILD_BARRACKS", side, tile });
  };
  if (scenario === "baseline") return;
  if (scenario === "forward-vs-rear" || scenario === "rear-vs-forward") {
    if (tick !== 0) return;
    const forward = scenario === "forward-vs-rear" ? "blue" : "red";
    place(forward, 10, 12);
    place(opponent(forward), 3, 12);
    return;
  }
  if (scenario === "attack-vs-hold") {
    if (tick === 0) battle.queue({ type: "HOLD", side: "red" });
    if (tick === ticks(45)) battle.queue({ type: "ATTACK_HQ", side: "red" });
    return;
  }
  if (scenario === "counterattack") {
    counterattack(battle);
    return;
  }
  if (tick === 0) {
    battle.queue({ type: "HOLD", side: "red" });
    place("red", 3, 12);
    place("blue", 10, 12);
  }
  if (tick % ticks(8) !== 0) return;
  const contestedCenter = tileAt(map, 12, 12);
  const enemyHQ = map.hq.red;
  let bestTile = -1;
  let bestDistance = Infinity;
  for (let tile = 0; tile < map.tiles.length; tile++) {
    if (tile === enemyHQ || !battle.canAttack("blue", tile)) continue;
    const distance =
      tileDistance(map, tile, contestedCenter) +
      tileDistance(map, tile, enemyHQ);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTile = tile;
    }
  }
  if (bestTile >= 0)
    battle.queue({ type: "ATTACK", side: "blue", tile: bestTile });
  else battle.queue({ type: "ATTACK_HQ", side: "blue" });
  if (!tick) return;
  const legal = battle.buildOptions("blue");
  const site = legal.findIndex(
    (failure, index) =>
      !failure &&
      battle.state.territory[index].owner === "blue" &&
      map.tiles[index].initialOwner !== "blue",
  );
  if (site >= 0)
    battle.queue({ type: "BUILD_BARRACKS", side: "blue", tile: site });
}

function counterattack(battle: Battle): void {
  const { map, state } = battle;
  const { tick } = state;
  if (tick % ticks(1)) return;
  const homeBank = tileAt(map, 11, 12);
  const bridgehead = tileAt(map, 12, 12);
  const north = tileAt(map, 11, 2);
  const south = tileAt(map, 12, 21);
  const attack = (side: Faction, tile: number) => {
    const strategy = state.armies[side].strategy;
    if (
      battle.canAttack(side, tile) &&
      (strategy.type !== "attack" || strategy.tile !== tile)
    ) {
      battle.queue({ type: "ATTACK", side, tile });
    }
  };
  if (!tick) battle.queue({ type: "HOLD", side: "red" });
  if (tick < ticks(45)) {
    if (state.territory[homeBank].owner !== "blue") attack("blue", homeBank);
    else attack("blue", bridgehead);
    return;
  }
  if (tick === ticks(45) && state.territory[bridgehead].owner === "blue") {
    battle.queue({ type: "BUILD_BARRACKS", side: "blue", tile: bridgehead });
    attack("blue", north);
    attack("red", bridgehead);
  }
  if (tick === ticks(105)) attack("red", south);
  if (tick >= ticks(110) && state.territory[bridgehead].owner === "red")
    attack("blue", bridgehead);
  if (tick === ticks(175)) battle.queue({ type: "ATTACK_HQ", side: "blue" });
  if (tick === ticks(185)) battle.queue({ type: "ATTACK_HQ", side: "red" });
}
