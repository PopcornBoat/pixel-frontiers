import { position, rules, supply, ticks } from "./config";
import { buildFailure, connectedLand } from "./economy";
import { distanceSquared } from "./geometry";
import type { Geometry } from "./geometry";
import { tileDistance } from "./map";
import { onFrontier } from "./territory";
import { opponent } from "./types";
import type { BattleState, Faction, Order } from "./types";

function nearest(
  tiles: Iterable<number>,
  distance: (tile: number) => number,
): number | undefined {
  let result: number | undefined;
  let best = Infinity;
  for (const tile of tiles) {
    const cost = distance(tile);
    if (
      result === undefined ||
      cost < best ||
      (cost === best && tile < result)
    ) {
      result = tile;
      best = cost;
    }
  }
  return result;
}

export function planCommander(
  geometry: Geometry,
  state: BattleState,
  side: Faction,
  allowBuilding: boolean,
): { rationale: string; orders: Order[] } {
  const { map } = geometry;
  const enemy = opponent(side);
  const home = state.hq[side].tile;
  const army = state.armies[side];
  const threatened = state.soldiers.some(
    (unit) =>
      unit.side === enemy &&
      distanceSquared(unit, geometry.centers[home]) <=
        position(rules.commander.threatRadius) ** 2,
  );
  if (threatened)
    army.holdUntil = state.tick + ticks(rules.commander.holdSeconds);

  const frontier: number[] = [];
  for (let index = 0; index < state.territory.length; index++) {
    if (
      state.territory[index].owner === enemy &&
      onFrontier(geometry, state, index, side)
    )
      frontier.push(index);
  }
  const target = nearest(frontier, (tile) => tileDistance(map, home, tile));
  const objective = target ?? state.hq[enemy].tile;
  let rationale: string;
  let orders: Order[];
  if (state.tick < army.holdUntil) {
    rationale = threatened
      ? "Enemy troops threaten HQ"
      : "Maintaining the HQ defense window";
    orders = army.strategy.type === "hold" ? [] : [{ type: "HOLD", side }];
  } else {
    rationale =
      target === undefined
        ? "No adjacent enemy frontier. Attack HQ"
        : `Attack opposing frontier tile ${target}`;
    orders =
      army.strategy.type === "attack" && army.strategy.tile === objective
        ? []
        : [
            target === undefined
              ? { type: "ATTACK_HQ", side }
              : { type: "ATTACK", side, tile: target },
          ];
  }

  if (
    !allowBuilding ||
    army.supply < supply(rules.barracks.cost) ||
    army.buildReadyAt > state.tick ||
    state.barracks.filter((building) => building.side === side).length >=
      rules.barracks.cap
  ) {
    return { rationale, orders };
  }

  const land = connectedLand(geometry, state, side);
  const edges = [...land].filter((tile) =>
    geometry.neighbors[tile].some(
      (adjacent) =>
        map.tiles[adjacent].capturable &&
        state.territory[adjacent].owner !== side,
    ),
  );
  const front = nearest(edges, (tile) => tileDistance(map, tile, objective));
  if (front === undefined) return { rationale, orders };
  const legal = [...land].filter(
    (tile) => !buildFailure(geometry, state, side, tile, land),
  );
  const distanceToFront = (tile: number) => tileDistance(map, tile, front);
  const rear = legal.filter((tile) =>
    edges.every(
      (edge) => tileDistance(map, tile, edge) >= rules.commander.buildSetback,
    ),
  );
  const build = nearest(rear.length ? rear : legal, distanceToFront);
  if (build !== undefined) {
    orders.push({ type: "BUILD_BARRACKS", side, tile: build });
    rationale += `. Reinforce the frontier from tile ${build}`;
  }
  return { rationale, orders };
}
