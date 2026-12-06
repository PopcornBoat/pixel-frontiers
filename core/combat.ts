import { position, rules, ticks } from "./config";
import { distanceSquared, SoldierGrid } from "./geometry";
import type { Geometry } from "./geometry";
import { opponent } from "./types";
import type {
  BattleState,
  EventSink,
  Faction,
  Point,
  Soldier,
  Structure,
} from "./types";

const rangeSquared = position(rules.ashigaru.range) ** 2;
const leashSquared = position(rules.ashigaru.holdRadius) ** 2;
const speed = position(rules.ashigaru.speed / rules.ticksPerSecond);

function defensiveTile(
  geometry: Geometry,
  state: BattleState,
  soldier: Soldier,
): number {
  const current = geometry.tile(soldier);
  if (state.territory[current].owner === soldier.side) return current;
  let nearest = state.hq[soldier.side].tile;
  let best = distanceSquared(soldier, geometry.centers[nearest]);
  for (let tile = 0; tile < geometry.centers.length; tile++) {
    if (state.territory[tile].owner !== soldier.side) continue;
    const distance = distanceSquared(soldier, geometry.centers[tile]);
    if (distance < best || (distance === best && tile < nearest)) {
      best = distance;
      nearest = tile;
    }
  }
  return nearest;
}

function advance(soldier: Soldier, to: Point): Point {
  const dx = to.x - soldier.x;
  const dy = to.y - soldier.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= speed) return to;
  return {
    x: soldier.x + Math.round((dx * speed) / distance),
    y: soldier.y + Math.round((dy * speed) / distance),
  };
}

export class Combat {
  private readonly grid: SoldierGrid;
  private readonly goals: (Point | undefined)[] = [];
  private readonly damage = new Map<Soldier | Structure, number>();

  constructor(private readonly geometry: Geometry) {
    this.grid = new SoldierGrid(geometry);
  }

  private hqInRange(
    state: BattleState,
    soldier: Soldier,
  ): Structure | undefined {
    const hq = state.hq[opponent(soldier.side)];
    if (
      distanceSquared(soldier, this.geometry.centers[hq.tile]) <= rangeSquared
    )
      return hq;
  }

  resolve(state: BattleState, emit: EventSink): boolean {
    this.grid.rebuild(state.soldiers);
    let hqDamaged = false;
    // Pick every target from the same positions, then apply movement and damage.
    for (let index = 0; index < state.soldiers.length; index++) {
      const soldier = state.soldiers[index];
      const strategy = state.armies[soldier.side].strategy;
      let anchor: Point | undefined;
      if (strategy.type === "hold") {
        if (
          soldier.anchor === null ||
          state.territory[soldier.anchor].owner !== soldier.side
        ) {
          soldier.anchor = defensiveTile(this.geometry, state, soldier);
        }
        anchor = this.geometry.centers[soldier.anchor];
      }
      const nearby = this.grid.nearestEnemy(soldier, anchor, leashSquared);
      const inReach =
        nearby && distanceSquared(soldier, nearby) <= rangeSquared;
      const target = inReach ? nearby : this.hqInRange(state, soldier);
      this.goals[index] = undefined;
      if (target) {
        if (soldier.readyAt <= state.tick) {
          soldier.readyAt = state.tick + ticks(rules.ashigaru.attackInterval);
          this.damage.set(
            target,
            (this.damage.get(target) ?? 0) + rules.ashigaru.damage,
          );
        }
        continue;
      }

      const destination =
        nearby ??
        (strategy.type === "attack"
          ? this.geometry.centers[strategy.tile]
          : anchor!);
      const waypoint = this.geometry.nextWaypoint(soldier, destination);
      if (waypoint) this.goals[index] = advance(soldier, waypoint);
      else
        emit({
          type: "path-failure",
          tick: state.tick,
          unit: soldier.id,
          tile: this.geometry.tile(destination),
        });
    }

    for (let index = 0; index < state.soldiers.length; index++) {
      const next = this.goals[index];
      if (next) {
        state.soldiers[index].x = next.x;
        state.soldiers[index].y = next.y;
      }
    }
    this.goals.length = 0;

    let casualty = false;
    for (const [target, amount] of this.damage) {
      const damage = Math.min(target.hp, amount);
      target.hp -= damage;
      if (target === state.hq[target.side]) {
        hqDamaged = true;
        emit({
          type: "hq-damage",
          tick: state.tick,
          side: target.side,
          amount: damage,
        });
      } else if (target.hp === 0 && "readyAt" in target) {
        casualty = true;
        emit({
          type: "death",
          tick: state.tick,
          side: target.side,
          unit: target.id,
        });
      }
    }
    this.damage.clear();
    if (casualty) state.soldiers = state.soldiers.filter((unit) => unit.hp > 0);
    return hqDamaged;
  }
}

export function resetDefensiveAnchors(state: BattleState, side: Faction): void {
  for (const unit of state.soldiers) {
    if (unit.side === side) unit.anchor = null;
  }
}
