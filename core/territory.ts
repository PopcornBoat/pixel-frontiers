import { position, rules } from "./config";
import type { Geometry } from "./geometry";
import type { BattleState, EventSink, Faction } from "./types";

export function onFrontier(
  geometry: Geometry,
  state: BattleState,
  tile: number,
  side: Faction,
): boolean {
  return (
    !!geometry.map.tiles[tile]?.capturable &&
    state.territory[tile].owner !== side &&
    geometry.neighbors[tile].some(
      (next) => state.territory[next].owner === side,
    )
  );
}

export class Capture {
  private readonly blue: Uint8Array;
  private readonly red: Uint8Array;
  private readonly touched: number[] = [];
  private readonly flips: { tile: number; side: Faction }[] = [];

  constructor(private readonly geometry: Geometry) {
    this.blue = new Uint8Array(geometry.centers.length);
    this.red = new Uint8Array(geometry.centers.length);
  }

  resolve(
    state: BattleState,
    emit: EventSink,
    trace?: (tile: number, control: number, remainder: number) => void,
  ): "ownership" | "pressure" | null {
    const { map } = this.geometry;
    const { positionScale: scale, capture } = rules;
    const radius = position(capture.radius);
    const radiusSquared = radius * radius;
    for (const soldier of state.soldiers) {
      if (soldier.hp <= 0) continue;
      const counts = soldier.side === "blue" ? this.blue : this.red;
      const minX = Math.max(0, Math.ceil((soldier.x - radius) / scale - 0.5));
      const maxX = Math.min(
        map.width - 1,
        Math.floor((soldier.x + radius) / scale - 0.5),
      );
      const minY = Math.max(0, Math.ceil((soldier.y - radius) / scale - 0.5));
      const maxY = Math.min(
        map.height - 1,
        Math.floor((soldier.y + radius) / scale - 0.5),
      );
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const index = y * map.width + x;
          if (!map.tiles[index].capturable) continue;
          const center = this.geometry.centers[index];
          if (
            (soldier.x - center.x) ** 2 + (soldier.y - center.y) ** 2 >
            radiusSquared
          )
            continue;
          if (!this.blue[index] && !this.red[index]) this.touched.push(index);
          if (counts[index] < capture.effectiveUnits) counts[index]++;
        }
      }
    }

    let progressed = false;
    const divisor = rules.ticksPerSecond * capture.effectiveUnits;
    const limit = capture.limit * divisor;
    // Ownership remains unchanged while every tile checks pre-capture adjacency.
    this.touched.sort((a, b) => a - b);
    for (const tile of this.touched) {
      const blue = this.blue[tile];
      const red = this.red[tile];
      this.blue[tile] = 0;
      this.red[tile] = 0;
      if (blue && red) continue;
      const current = state.territory[tile];
      const side = blue ? "blue" : "red";
      if (
        current.owner !== side &&
        !onFrontier(this.geometry, state, tile, side)
      )
        continue;
      const before = current.control * divisor + current.remainder;
      const total = Math.max(
        -limit,
        Math.min(limit, before + (blue - red) * capture.rate),
      );
      if (before === total) continue;
      progressed = true;
      current.control = Math.trunc(total / divisor) || 0;
      current.remainder = total - current.control * divisor;
      trace?.(tile, current.control, current.remainder);
      if (Math.abs(total) === limit && current.owner !== side)
        this.flips.push({ tile, side });
    }
    const ownershipChanged = this.flips.length > 0;
    for (const { tile, side } of this.flips) {
      const from = state.territory[tile].owner;
      state.territory[tile].owner = side;
      emit({ type: "ownership", tick: state.tick, tile, from, to: side });
    }
    this.touched.length = 0;
    this.flips.length = 0;
    return ownershipChanged ? "ownership" : progressed ? "pressure" : null;
  }
}
