import { rules, supply } from "./config";
import { factions, opponent } from "./types";
import type {
  Army,
  Barracks,
  BattleMap,
  BattleState,
  Faction,
  Structure,
} from "./types";

export function hash(value: unknown): string {
  const serialized = JSON.stringify(value);
  let result = 2_166_136_261;
  for (let index = 0; index < serialized.length; index++) {
    result = Math.imul(result ^ serialized.charCodeAt(index), 16_777_619);
  }
  return (result >>> 0).toString(16).padStart(8, "0");
}

export function nextRandom(state: BattleState): number {
  let value = state.rng;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  state.rng = value >>> 0;
  return state.rng;
}

export function createState(map: BattleMap, seed: number): BattleState {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new Error("Seed must be an unsigned 32-bit integer.");
  }
  const army = (side: Faction): Army => ({
    supply: supply(rules.supply.initial),
    territoryIncome: 0,
    buildReadyAt: 0,
    holdUntil: 0,
    strategy: { type: "attack", tile: map.hq[opponent(side)] },
  });
  const hq = (side: Faction, id: number): Structure => ({
    side,
    id,
    tile: map.hq[side],
    hp: rules.hq.hp,
  });
  const barracks = (side: Faction, id: number): Barracks => ({
    side,
    id,
    tile: map.barracks[side],
    hp: rules.barracks.hp,
    training: null,
    disabledUntil: null,
  });
  return {
    schemaVersion: 2,
    mapId: map.id,
    contentHash: hash({ map, rules }),
    tick: 0,
    rng: seed || 0x9e3779b9,
    nextId: 5,
    commandSequence: 0,
    armies: { blue: army("blue"), red: army("red") },
    hq: { blue: hq("blue", 1), red: hq("red", 2) },
    territory: map.tiles.map(({ initialOwner }) => ({
      owner: initialOwner,
      control:
        initialOwner === "neutral"
          ? 0
          : initialOwner === factions[0]
            ? rules.capture.limit
            : -rules.capture.limit,
      remainder: 0,
    })),
    barracks: [barracks("blue", 3), barracks("red", 4)],
    soldiers: [],
    pending: [],
    result: null,
  };
}
