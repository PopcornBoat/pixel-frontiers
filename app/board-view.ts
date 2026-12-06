import { rules } from "../core/config";
import { tileAt } from "../core/map";
import type { BattleMap, Faction, Point } from "../core/types";

export class BoardView {
  readonly width: number;
  readonly height: number;
  readonly cells: readonly Point[];

  constructor(
    private readonly map: BattleMap,
    readonly side: Faction,
  ) {
    this.width = map.height;
    this.height = map.width;
    this.cells = map.tiles.map((_, tile) =>
      this.rotate(
        tile % map.width,
        Math.floor(tile / map.width),
        map.width - 1,
        map.height - 1,
      ),
    );
  }

  tile(x: number, y: number): number {
    return this.side === "blue"
      ? tileAt(this.map, this.height - 1 - y, x)
      : tileAt(this.map, y, this.width - 1 - x);
  }

  position(x: number, y: number): Point {
    return this.rotate(
      x,
      y,
      this.height * rules.positionScale,
      this.width * rules.positionScale,
    );
  }

  private rotate(x: number, y: number, right: number, bottom: number): Point {
    // Opposite quarter-turns put the selected side at the bottom while the core keeps its original grid.
    return this.side === "blue"
      ? { x: y, y: right - x }
      : { x: bottom - y, y: x };
  }
}
