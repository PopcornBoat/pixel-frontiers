import { rules } from "../core/config";
import { neighborsOf } from "../core/map";
import type { Battle } from "../core/battle";
import type { Faction, Owner, Point, Soldier } from "../core/types";

const pixels = rules.tilePixels;
const colors = {
  blue: {
    land: ["#547e81", "#50797c"],
    detail: "#639195",
    edge: "#9ec8c9",
    light: "#a9ecf2",
    dark: "#26485c",
  },
  red: {
    land: ["#a57359", "#9e6d54"],
    detail: "#ba8566",
    edge: "#e4af87",
    light: "#ffb596",
    dark: "#723d38",
  },
  neutral: {
    land: ["#9b946e", "#948d67"],
    detail: "#aea279",
    edge: "#d3c397",
    light: "#e6d4a3",
    dark: "#51543d",
  },
};

export interface Selection {
  tile: number;
  valid: boolean;
}

function frame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  length = 4,
): void {
  ctx.fillStyle = "#1b2825";
  ctx.fillRect(x, y, pixels, 1);
  ctx.fillRect(x, y + pixels - 1, pixels, 1);
  ctx.fillRect(x, y, 1, pixels);
  ctx.fillRect(x + pixels - 1, y, 1, pixels);
  ctx.fillStyle = color;
  for (const offset of [0, pixels - length]) {
    ctx.fillRect(x + offset, y, length, 1);
    ctx.fillRect(x + offset, y + pixels - 1, length, 1);
    ctx.fillRect(x, y + offset, 1, length);
    ctx.fillRect(x + pixels - 1, y + offset, 1, length);
  }
}

function building(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: Faction,
  kind: "hq" | "barracks",
  health: number,
  progress: number,
  disabled: boolean,
): void {
  const palette = colors[side];
  ctx.fillStyle = "#28332a";
  ctx.fillRect(x + 2, y + 12, 13, 3);
  ctx.fillStyle = disabled ? "#555447" : palette.dark;
  ctx.fillRect(x + 3, y + 6, 10, 7);
  ctx.fillRect(x + 2, y + 5, 12, 3);
  ctx.fillStyle = disabled ? "#8b7959" : palette.light;
  ctx.fillRect(x + 4, y + 4, 8, 2);
  ctx.fillRect(x + 4, y + 8, 2, 3);
  ctx.fillRect(x + 10, y + 8, 2, 3);
  ctx.fillStyle = "#dad0a6";
  ctx.fillRect(x + 7, y + 9, 2, 4);
  if (kind === "hq") {
    ctx.fillStyle = "#272b25";
    ctx.fillRect(x + 2, y + 2, 3, 5);
    ctx.fillRect(x + 11, y + 2, 3, 5);
    ctx.fillStyle = palette.light;
    ctx.fillRect(x + 2, y + 1, 3, 2);
    ctx.fillRect(x + 11, y + 1, 3, 2);
  } else {
    ctx.fillStyle = "#efdbba";
    ctx.fillRect(x + 7, y + 1, 1, 4);
    ctx.fillStyle = disabled ? "#8b7959" : palette.light;
    ctx.fillRect(x + 8, y + 1, side === "blue" ? 4 : 3, 2);
  }
  ctx.fillStyle = "#253029";
  ctx.fillRect(x + 2, y + 14, 12, 2);
  ctx.fillStyle = disabled ? "#efc079" : palette.light;
  ctx.fillRect(
    x + 2,
    y + 14,
    Math.ceil(12 * (disabled ? progress : health)),
    disabled ? 2 : 1,
  );
  if (!disabled && kind === "barracks") {
    ctx.fillStyle = "#e8d4a9";
    ctx.fillRect(x + 2, y + 15, Math.floor(12 * progress), 1);
  }
}

function drawSoldier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  soldier: Readonly<Soldier>,
  tick: number,
): void {
  const { light, dark } = colors[soldier.side];
  const stride = (Math.floor(tick / 4) + soldier.id) % 2;
  ctx.fillStyle = "#263128";
  ctx.fillRect(x - 2, y + 2, 5, 1);
  ctx.fillStyle = dark;
  ctx.fillRect(x - 2, y - 1, 5, 3);
  ctx.fillRect(x - 1, y + stride + 1, 1, 1);
  ctx.fillRect(x + 1, y + 2 - stride, 1, 1);
  ctx.fillStyle = light;
  if (soldier.side === "blue") ctx.fillRect(x - 1, y - 3, 3, 2);
  else {
    ctx.fillRect(x, y - 4, 1, 1);
    ctx.fillRect(x - 1, y - 3, 3, 2);
  }
  ctx.fillRect(x, y, 1, 2);
  ctx.fillStyle = "#ead8aa";
  ctx.fillRect(x + (soldier.side === "blue" ? 2 : -2), y - 2, 1, 3);
}

export class BattlefieldRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ground: HTMLCanvasElement;
  private readonly land: CanvasRenderingContext2D;
  private readonly adjacent: number[][];
  private readonly cached: string[];
  private readonly previous = new Map<number, Point>();
  private lastGroundTick = -1;
  private match: Battle;

  constructor(canvas: HTMLCanvasElement, battle: Battle) {
    this.match = battle;
    canvas.width = battle.map.width * pixels;
    canvas.height = battle.map.height * pixels;
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.ctx.imageSmoothingEnabled = false;
    this.ground = document.createElement("canvas");
    this.ground.width = canvas.width;
    this.ground.height = canvas.height;
    this.land = this.ground.getContext("2d", { alpha: false })!;
    this.adjacent = battle.map.tiles.map((_, index) =>
      neighborsOf(battle.map, index),
    );
    this.cached = Array(battle.map.tiles.length).fill("");
  }

  remember(battle: Battle): void {
    this.previous.clear();
    for (const { id, x, y } of battle.state.soldiers)
      this.previous.set(id, { x, y });
  }

  draw(battle: Battle, alpha: number, selection: Selection | null): void {
    if (this.match !== battle) {
      this.match = battle;
      this.previous.clear();
      this.cached.fill("");
      this.lastGroundTick = -1;
    }
    const { map, state } = battle;
    if (state.tick !== this.lastGroundTick) {
      for (let tile = 0; tile < map.tiles.length; tile++)
        this.paintTerrainTile(battle, tile);
      this.lastGroundTick = state.tick;
    }
    this.ctx.drawImage(this.ground, 0, 0);
    const corner = (tile: number): [number, number] => [
      (tile % map.width) * pixels,
      Math.floor(tile / map.width) * pixels,
    ];

    const order = state.armies.blue.strategy;
    if (order.type === "attack")
      frame(this.ctx, ...corner(order.tile), "#fae7a9");
    for (const hq of Object.values(state.hq)) {
      building(
        this.ctx,
        ...corner(hq.tile),
        hq.side,
        "hq",
        hq.hp / rules.hq.hp,
        0,
        false,
      );
    }
    for (const barracks of state.barracks) {
      const disabled = barracks.disabledUntil !== null;
      const progress =
        barracks.disabledUntil !== null
          ? (barracks.disabledUntil - state.tick) /
            (rules.barracks.grace * rules.ticksPerSecond)
          : barracks.training === null
            ? 0
            : 1 -
              barracks.training /
                (rules.ashigaru.training * rules.ticksPerSecond);
      building(
        this.ctx,
        ...corner(barracks.tile),
        barracks.side,
        "barracks",
        barracks.hp / rules.barracks.hp,
        progress,
        disabled,
      );
    }
    const ratio = pixels / rules.positionScale;
    for (const soldier of state.soldiers) {
      const old = this.previous.get(soldier.id) ?? soldier;
      const x =
        Math.floor((old.x + alpha * (soldier.x - old.x)) * ratio) +
        (soldier.id % 5) -
        2;
      const y =
        Math.floor((old.y + alpha * (soldier.y - old.y)) * ratio) +
        (Math.floor(soldier.id / 5) % 5) -
        2;
      drawSoldier(this.ctx, x, y, soldier, state.tick);
    }
    if (selection)
      frame(
        this.ctx,
        ...corner(selection.tile),
        selection.valid ? "#f7efce" : "#ff9a7f",
        6,
      );
  }

  private paintTerrainTile(battle: Battle, tile: number): void {
    const { map, state } = battle;
    const { owner, control, remainder } = state.territory[tile];
    const gridX = tile % map.width;
    const gridY = Math.floor(tile / map.width);
    const x = gridX * pixels;
    const y = gridY * pixels;
    const palette = colors[owner];
    const adjacentOwners = this.adjacent[tile].map(
      (other) => state.territory[other].owner,
    );
    const pressure =
      control +
      remainder / (rules.ticksPerSecond * rules.capture.effectiveUnits);
    const limit = rules.capture.limit;
    const progress =
      owner === "neutral"
        ? Math.abs(pressure) / limit
        : (limit - (owner === "blue" ? pressure : -pressure)) / (2 * limit);
    const filled = Math.ceil(progress * (pixels - 4));
    const incoming: Owner =
      owner === "neutral"
        ? pressure > 0
          ? "blue"
          : "red"
        : owner === "blue"
          ? "red"
          : "blue";
    const key = owner + adjacentOwners.join(",") + filled + incoming;
    if (key === this.cached[tile]) return;
    this.cached[tile] = key;
    const ctx = this.land;
    ctx.fillStyle = map.tiles[tile].walkable
      ? palette.land[(gridX + gridY) % 2]
      : "#334337";
    ctx.fillRect(x, y, pixels, pixels);
    ctx.fillStyle = palette.detail;
    const detailX = x + 2 + ((gridX * 7 + gridY * 11) % 12);
    const detailY = y + 4 + ((gridX * 5 + gridY * 3) % 8);
    ctx.fillRect(detailX, detailY, 2, 1);
    if ((gridX * 3 + gridY * 5) % 7 < 2) {
      ctx.fillRect(detailX - 1, detailY - 2, 1, 2);
      ctx.fillRect(detailX + 2, detailY - 1, 1, 1);
    }
    ctx.fillStyle = palette.edge;
    for (let index = 0; index < this.adjacent[tile].length; index++) {
      if (adjacentOwners[index] === owner) continue;
      const next = this.adjacent[tile][index];
      if (next === tile - map.width) ctx.fillRect(x, y, pixels, 1);
      if (next === tile + map.width) ctx.fillRect(x, y + pixels - 1, pixels, 1);
      if (next === tile - 1) ctx.fillRect(x, y, 1, pixels);
      if (next === tile + 1) ctx.fillRect(x + pixels - 1, y, 1, pixels);
    }
    if (filled > 0) {
      ctx.fillStyle = "#2d3932";
      ctx.fillRect(x + 2, y + pixels - 3, pixels - 4, 2);
      ctx.fillStyle = colors[incoming].light;
      ctx.fillRect(x + 2, y + pixels - 3, filled, 2);
    }
  }
}
