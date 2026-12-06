import { rules, position } from "./config";
import { neighborsOf, tileDistance } from "./map";
import type { BattleMap, Point, Soldier } from "./types";

const scale = rules.positionScale;
const half = scale / 2;

export function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

export class Geometry {
  readonly centers: Point[];
  readonly neighbors: number[][];
  readonly open: boolean;
  private readonly routes = new Map<number, number>();

  constructor(readonly map: BattleMap) {
    this.centers = map.tiles.map((_, tile) => ({
      x: (tile % map.width) * scale + half,
      y: Math.floor(tile / map.width) * scale + half,
    }));
    this.neighbors = map.tiles.map((_, tile) => neighborsOf(map, tile));
    this.open = map.tiles.every((tile) => tile.walkable);
  }

  tile(point: Point): number {
    return (
      Math.floor(point.y / scale) * this.map.width + Math.floor(point.x / scale)
    );
  }

  nextWaypoint(from: Point, to: Point): Point | undefined {
    if (this.open) return to;
    const start = this.tile(from);
    const end = this.tile(to);
    if (start === end) return to;
    const key = start * this.centers.length + end;
    let next = this.routes.get(key);
    if (next === undefined) {
      next = this.findFirstTile(start, end);
      this.routes.set(key, next);
    }
    return this.centers[next];
  }

  private findFirstTile(start: number, end: number): number {
    const distance = new Map([[start, 0]]);
    const first = new Map<number, number>();
    const frontier = [start];
    const closed = new Set<number>();
    const estimate = (tile: number) =>
      distance.get(tile)! + tileDistance(this.map, tile, end);
    while (frontier.length) {
      frontier.sort((a, b) => estimate(b) - estimate(a) || b - a);
      const tile = frontier.pop()!;
      if (tile === end) return first.get(end)!;
      closed.add(tile);
      for (const next of this.neighbors[tile]) {
        if (closed.has(next) || !this.map.tiles[next].walkable) continue;
        const cost = distance.get(tile)! + 1;
        const previous = distance.get(next);
        if (previous !== undefined && previous <= cost) continue;
        if (previous === undefined) frontier.push(next);
        distance.set(next, cost);
        first.set(next, first.get(tile) ?? next);
      }
    }
    return -1;
  }
}

export class SoldierGrid {
  private readonly cells: Soldier[][];
  private readonly occupied: number[] = [];

  constructor(private readonly geometry: Geometry) {
    this.cells = geometry.centers.map(() => []);
  }

  rebuild(soldiers: readonly Soldier[]): void {
    for (const tile of this.occupied) this.cells[tile].length = 0;
    this.occupied.length = 0;
    for (const soldier of soldiers) {
      const tile = this.geometry.tile(soldier);
      if (!this.cells[tile].length) this.occupied.push(tile);
      this.cells[tile].push(soldier);
    }
  }

  nearestEnemy(
    soldier: Soldier,
    anchor?: Point,
    leashSquared = 0,
  ): Soldier | undefined {
    const radius = position(rules.ashigaru.awareness);
    const { width, height } = this.geometry.map;
    const minX = Math.max(0, Math.floor((soldier.x - radius) / scale));
    const maxX = Math.min(width - 1, Math.floor((soldier.x + radius) / scale));
    const minY = Math.max(0, Math.floor((soldier.y - radius) / scale));
    const maxY = Math.min(height - 1, Math.floor((soldier.y + radius) / scale));
    let closest: Soldier | undefined;
    let best = radius ** 2;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        for (const candidate of this.cells[y * width + x]) {
          if (
            candidate.side === soldier.side ||
            (anchor && distanceSquared(anchor, candidate) > leashSquared)
          )
            continue;
          const distance = distanceSquared(soldier, candidate);
          if (
            distance < best ||
            (distance === best && (!closest || candidate.id < closest.id))
          ) {
            best = distance;
            closest = candidate;
          }
        }
      }
    }
    return closest;
  }
}
