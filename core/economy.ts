import { position, rules, supply, ticks } from "./config";
import { distanceSquared } from "./geometry";
import type { Geometry } from "./geometry";
import { flood } from "./map";
import { nextRandom } from "./state";
import { factions, opponent } from "./types";
import type {
  Barracks,
  BattleState,
  BuildFailure,
  EventSink,
  Faction,
  Point,
} from "./types";

export function connectedLand(
  geometry: Geometry,
  state: BattleState,
  side: Faction,
): Set<number> {
  return flood(
    state.hq[side].tile,
    geometry.neighbors,
    (tile) => state.territory[tile].owner === side,
  );
}

export function updateTerritoryIncome(
  geometry: Geometry,
  state: BattleState,
): void {
  const { perCapturedTile, territoryIncomeCap } = rules.supply;
  for (const side of factions) {
    let income = 0;
    for (const tile of connectedLand(geometry, state, side)) {
      const terrain = geometry.map.tiles[tile];
      if (terrain.capturable && terrain.initialOwner !== side) {
        income += perCapturedTile;
        if (income >= territoryIncomeCap) break;
      }
    }
    state.armies[side].territoryIncome = Math.min(income, territoryIncomeCap);
  }
}

export function buildFailure(
  geometry: Geometry,
  state: BattleState,
  side: Faction,
  tile: number,
  connected?: ReadonlySet<number>,
): BuildFailure | null {
  const terrain = geometry.map.tiles[tile];
  if (state.result) return "Match finished";
  if (!terrain?.walkable || !terrain.buildable) return "Unbuildable tile";
  const owner = state.territory[tile].owner;
  if (owner === "neutral") return "Neutral territory";
  if (owner !== side) return "Enemy territory";
  if (state.barracks.some((barracks) => barracks.tile === tile))
    return "Occupied tile";
  if (!(connected ?? connectedLand(geometry, state, side)).has(tile))
    return "Disconnected from HQ";
  if (
    state.barracks.filter((barracks) => barracks.side === side).length >=
    rules.barracks.cap
  )
    return "Barracks cap reached";
  const army = state.armies[side];
  if (army.buildReadyAt > state.tick) return "Build cooldown";
  if (army.supply < supply(rules.barracks.cost)) return "Insufficient Supply";
  return null;
}

export function addBarracks(
  state: BattleState,
  side: Faction,
  tile: number,
  emit: EventSink,
): void {
  const army = state.armies[side];
  army.supply -= supply(rules.barracks.cost);
  army.buildReadyAt = state.tick + ticks(rules.barracks.cooldown);
  state.barracks.push({
    id: state.nextId++,
    side,
    tile,
    hp: rules.barracks.hp,
    training: null,
    disabledUntil: null,
  });
  emit({ type: "barracks", tick: state.tick, side, tile, status: "built" });
}

export function updateBarracksTerritory(
  state: BattleState,
  emit: EventSink,
): void {
  state.barracks = state.barracks.filter((barracks) => {
    const { side, tile } = barracks;
    const owner = state.territory[tile].owner;
    if (barracks.disabledUntil !== null) {
      if (owner === side) {
        barracks.disabledUntil = null;
        emit({
          type: "barracks",
          tick: state.tick,
          side,
          tile,
          status: "restored",
        });
      } else if (state.tick >= barracks.disabledUntil) {
        emit({
          type: "barracks",
          tick: state.tick,
          side,
          tile,
          status: "destroyed",
        });
        return false;
      }
    } else if (owner === opponent(side)) {
      barracks.disabledUntil = state.tick + ticks(rules.barracks.grace);
      emit({
        type: "barracks",
        tick: state.tick,
        side,
        tile,
        status: "disabled",
      });
    }
    return true;
  });
}

const spacing = position(rules.ashigaru.spawnSpacing);
const pads: readonly Point[][] = [
  [{ x: 0, y: 0 }],
  [
    { x: spacing, y: 0 },
    { x: 0, y: spacing },
    { x: -spacing, y: 0 },
    { x: 0, y: -spacing },
  ],
  [
    { x: spacing, y: spacing },
    { x: spacing, y: -spacing },
    { x: -spacing, y: spacing },
    { x: -spacing, y: -spacing },
  ],
];

function spawnPoint(
  geometry: Geometry,
  state: BattleState,
  building: Barracks,
): Point | undefined {
  const center = geometry.centers[building.tile];
  for (const ring of pads) {
    const available = ring
      .map((offset) => {
        const direction = building.side === "blue" ? 1 : -1;
        return {
          x: center.x + offset.x * direction,
          y: center.y + offset.y * direction,
        };
      })
      .filter(
        (point) =>
          !state.soldiers.some(
            (unit) => distanceSquared(point, unit) < spacing ** 2,
          ),
      );
    if (available.length === 1) return available[0];
    if (available.length > 1)
      return available[nextRandom(state) % available.length];
  }
}

export function runEconomy(
  geometry: Geometry,
  state: BattleState,
  emit: EventSink,
): void {
  const counts = { blue: 0, red: 0 };
  for (const unit of state.soldiers) counts[unit.side]++;
  for (const side of factions) {
    if (state.hq[side].hp <= 0) continue;
    const army = state.armies[side];
    const income = Math.min(
      rules.supply.income + army.territoryIncome,
      supply(rules.supply.cap) - army.supply,
    );
    army.supply += income;
    if (income)
      emit({ type: "income", tick: state.tick, side, amount: income });
  }

  for (const building of state.barracks) {
    if (building.disabledUntil !== null) continue;
    const { side } = building;
    const army = state.armies[side];
    if (building.training !== null) {
      if (building.training > 0) building.training--;
      if (building.training > 0 || counts[side] >= rules.ashigaru.cap) continue;
      const point = spawnPoint(geometry, state, building);
      if (!point) continue;
      const id = state.nextId++;
      state.soldiers.push({
        ...point,
        id,
        side,
        hp: rules.ashigaru.hp,
        readyAt: state.tick,
        anchor: null,
      });
      counts[side]++;
      building.training = null;
      emit({
        type: "spawn",
        tick: state.tick,
        side,
        unit: id,
        barracks: building.id,
      });
    }
    if (
      counts[side] >= rules.ashigaru.cap ||
      army.supply < supply(rules.ashigaru.cost)
    )
      continue;
    army.supply -= supply(rules.ashigaru.cost);
    building.training = ticks(rules.ashigaru.training);
  }
}
