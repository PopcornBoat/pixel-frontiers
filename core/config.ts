export const rules = {
  version: "vs0.3",
  width: 24,
  height: 24,
  tilePixels: 16,
  ticksPerSecond: 20,
  positionScale: 1_000,
  matchSeconds: 600,
  stallSeconds: 45,
  supply: {
    initial: 90,
    income: 9,
    perCapturedTile: 1,
    territoryIncomeCap: 4,
    cap: 999,
  },
  hq: { hp: 850 },
  barracks: { hp: 220, cost: 30, cooldown: 10, cap: 3, grace: 5 },
  ashigaru: {
    hp: 70,
    cost: 20,
    training: 5,
    cap: 40,
    damage: 10,
    attackInterval: 1,
    range: 0.65,
    speed: 1.5,
    awareness: 2.25,
    holdRadius: 2.5,
    spawnSpacing: 0.18,
  },
  capture: { limit: 100, radius: 0.65, effectiveUnits: 3, rate: 20 },
  commander: { interval: 1, threatRadius: 4, holdSeconds: 10, buildSetback: 2 },
  defaultSeed: 3172,
} as const;

export const ticks = (seconds: number) =>
  Math.round(seconds * rules.ticksPerSecond);
export const position = (tiles: number) =>
  Math.round(tiles * rules.positionScale);
export const supply = (amount: number) =>
  Math.round(amount * rules.ticksPerSecond);
export const tickMilliseconds = 1_000 / rules.ticksPerSecond;
