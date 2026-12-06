import { rules } from "./config";
import { factions } from "./types";
import type { BattleMap, Faction, Owner, TerrainTile } from "./types";

// Rotationally symmetric territory, with two neutral columns between the armies.
const layout = [
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbBbbbbbbbb..rrrrrtrrrrr",
  "bbbbbTbbbbb..rrrrrrrrRrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
  "bbbbbbbbbbb..rrrrrrrrrrr",
] as const;

export function parseMap(id: string, rows: readonly string[]): BattleMap {
  if (
    rows.length !== rules.height ||
    rows.some((row) => row.length !== rules.width)
  ) {
    throw new Error("The battlefield must match the configured grid size.");
  }
  const hq = { blue: -1, red: -1 };
  const barracks = { blue: -1, red: -1 };
  const tiles = [...rows.join("")].map((symbol, index): TerrainTile => {
    if (!"br.BRTt#".includes(symbol)) {
      throw new Error(`Unknown map symbol "${symbol}" at tile ${index}.`);
    }
    const isHq = symbol === "B" || symbol === "R";
    const side: Owner = "bBT".includes(symbol)
      ? "blue"
      : "rRt".includes(symbol)
        ? "red"
        : "neutral";
    if (isHq || symbol === "T" || symbol === "t") {
      const locations = isHq ? hq : barracks;
      if (side === "neutral" || locations[side] !== -1) {
        throw new Error(`Duplicate ${side} structure at tile ${index}.`);
      }
      locations[side] = index;
    }
    const walkable = symbol !== "#";
    return {
      initialOwner: side,
      walkable,
      buildable: walkable && !isHq,
      capturable: walkable && !isHq,
    };
  });
  const map = {
    id,
    width: rules.width,
    height: rules.height,
    tiles,
    hq,
    barracks,
  };
  validateMap(map);
  return map;
}

export function tileAt(map: BattleMap, x: number, y: number): number {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    x >= map.width ||
    y < 0 ||
    y >= map.height
  ) {
    return -1;
  }
  return y * map.width + x;
}

export function neighborsOf(map: BattleMap, tile: number): number[] {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  return [
    tileAt(map, x, y - 1),
    tileAt(map, x - 1, y),
    tileAt(map, x + 1, y),
    tileAt(map, x, y + 1),
  ].filter((neighbor) => neighbor >= 0);
}

export function tileDistance(map: BattleMap, a: number, b: number): number {
  return (
    Math.abs((a % map.width) - (b % map.width)) +
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width))
  );
}

export function flood(
  start: number,
  neighbors: readonly number[][],
  canEnter: (tile: number) => boolean,
): Set<number> {
  const visited = new Set([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const next of neighbors[queue[head]]) {
      if (!visited.has(next) && canEnter(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

export function validateMap(map: BattleMap): void {
  if (
    map.width !== rules.width ||
    map.height !== rules.height ||
    map.tiles.length !== map.width * map.height
  ) {
    throw new Error("Invalid grid dimensions.");
  }
  if (
    map.tiles.some(
      (tile) =>
        !tile.walkable &&
        (tile.buildable || tile.capturable || tile.initialOwner !== "neutral"),
    )
  ) {
    throw new Error("Impassable tiles cannot be owned, captured, or built on.");
  }
  const structures = [...Object.values(map.hq), ...Object.values(map.barracks)];
  if (new Set(structures).size !== structures.length)
    throw new Error("Structures must occupy distinct tiles.");
  const neighbors = map.tiles.map((_, index) => neighborsOf(map, index));
  for (const side of factions) {
    const hq = map.tiles[map.hq[side]];
    const barracks = map.tiles[map.barracks[side]];
    if (
      !hq?.walkable ||
      hq.capturable ||
      hq.buildable ||
      hq.initialOwner !== side
    ) {
      throw new Error(`Invalid ${side} HQ tile.`);
    }
    if (
      !barracks?.walkable ||
      !barracks.buildable ||
      !barracks.capturable ||
      barracks.initialOwner !== side
    ) {
      throw new Error(`Invalid ${side} barracks tile.`);
    }
    const owned = (tile: number) => map.tiles[tile].initialOwner === side;
    const reachable = flood(map.hq[side], neighbors, owned);
    if (
      reachable.size !== map.tiles.filter((_, index) => owned(index)).length
    ) {
      throw new Error(`Initial ${side} territory must be connected to its HQ.`);
    }
  }
  const walkable = flood(
    map.hq.blue,
    neighbors,
    (tile) => map.tiles[tile].walkable,
  );
  if (walkable.size !== map.tiles.filter((tile) => tile.walkable).length) {
    throw new Error(
      "Every walkable tile must be reachable from the battlefield.",
    );
  }
}

export const borderMap = parseMap("border-field", layout);

export function territoryCount(
  map: BattleMap,
  territory: readonly { owner: Owner }[],
  side: Faction,
): number {
  return territory.reduce(
    (total, tile, index) =>
      total + Number(tile.owner === side && map.tiles[index].capturable),
    0,
  );
}
