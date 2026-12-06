export const factions = ["blue", "red"] as const;
export type Faction = (typeof factions)[number];
export type Owner = Faction | "neutral";
export const opponent = (side: Faction): Faction =>
  side === "blue" ? "red" : "blue";

export interface Point {
  x: number;
  y: number;
}

export interface TerrainTile {
  readonly initialOwner: Owner;
  readonly walkable: boolean;
  readonly buildable: boolean;
  readonly capturable: boolean;
}

export interface BattleMap {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly TerrainTile[];
  readonly hq: Readonly<Record<Faction, number>>;
  readonly barracks: Readonly<Record<Faction, number>>;
}

export interface Territory {
  owner: Owner;
  control: number;
  remainder: number;
}

export interface Structure {
  id: number;
  side: Faction;
  tile: number;
  hp: number;
}

export interface Barracks extends Structure {
  training: number | null;
  disabledUntil: number | null;
}

export interface Soldier extends Point {
  id: number;
  side: Faction;
  hp: number;
  readyAt: number;
  anchor: number | null;
}

export type Strategy = { type: "attack"; tile: number } | { type: "hold" };

export type Order =
  | { type: "ATTACK"; side: Faction; tile: number }
  | { type: "ATTACK_HQ"; side: Faction }
  | { type: "HOLD"; side: Faction }
  | { type: "BUILD_BARRACKS"; side: Faction; tile: number };

export interface StampedOrder {
  tick: number;
  sequence: number;
  order: Order;
}

export interface Army {
  supply: number;
  territoryIncome: number;
  buildReadyAt: number;
  holdUntil: number;
  strategy: Strategy;
}

export type BuildFailure =
  | "Match finished"
  | "Unbuildable tile"
  | "Enemy territory"
  | "Neutral territory"
  | "Occupied tile"
  | "Disconnected from HQ"
  | "Barracks cap reached"
  | "Build cooldown"
  | "Insufficient Supply";

export interface Result {
  winner: Faction | "draw";
  reason: "hq" | "time";
}

export interface BattleState {
  schemaVersion: 2;
  mapId: string;
  contentHash: string;
  tick: number;
  rng: number;
  nextId: number;
  commandSequence: number;
  armies: Record<Faction, Army>;
  hq: Record<Faction, Structure>;
  territory: Territory[];
  barracks: Barracks[];
  soldiers: Soldier[];
  pending: StampedOrder[];
  result: Result | null;
}

export type BattleEvent = { tick: number } & (
  | {
      type: "command";
      source: "external" | "commander";
      input: StampedOrder;
      rejected: string | null;
    }
  | { type: "commander"; side: Faction; rationale: string; orders: Order[] }
  | { type: "income"; side: Faction; amount: number }
  | { type: "spawn"; side: Faction; barracks: number; unit: number }
  | { type: "death"; side: Faction; unit: number }
  | {
      type: "barracks";
      side: Faction;
      tile: number;
      status: "built" | "disabled" | "restored" | "destroyed";
    }
  | { type: "hq-damage"; side: Faction; amount: number }
  | { type: "ownership"; tile: number; from: Owner; to: Faction }
  | { type: "path-failure"; unit: number; tile: number }
  | { type: "result"; result: Result }
);

export type EventSink = (event: BattleEvent) => void;
