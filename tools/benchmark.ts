import { createWriteStream, mkdirSync } from "node:fs";
import { once } from "node:events";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { argumentsFor, integer } from "./arguments";
import { rules } from "../core/config";
import { hash } from "../core/state";
import { quantile, runMatch } from "./run-match";
import { scenarios } from "./scenarios";

const options = argumentsFor(
  process.argv.slice(2),
  ["--count", "--seed", "--scenario", "--output"],
  ["--verify", "--trace"],
);
const count = integer(options.get("--count"), 100, 1, 100_000);
const start = integer(options.get("--seed"), 1, 0, 0xffff_ffff - count + 1);
const name = options.get("--scenario");
const selected = name
  ? scenarios.filter((scenario) => scenario === name)
  : scenarios;
if (!selected.length) throw new Error(`Unknown scenario ${name}.`);
const path = options.get("--output");
let revision = "uncommitted";
try {
  revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch {
  /* Source archives and freshly initialized repositories have no commit. */
}
if (path) mkdirSync(dirname(path), { recursive: true });
const output = path ? createWriteStream(path, { flags: "wx" }) : undefined;
if (output) await once(output, "open");
const trace = options.has("--trace");

async function write(value: unknown): Promise<void> {
  if (output && !output.write(JSON.stringify(value) + "\n"))
    await once(output, "drain");
}

await write({
  type: "benchmark",
  config: rules.version,
  revision,
  count,
  start,
  scenarios: selected,
});
for (const scenario of selected) {
  const winners = { blue: 0, red: 0, draw: 0 };
  const metrics = {
    hqEnds: 0,
    stalls: 0,
    reversals: 0,
    ownershipChanges: 0,
    barracksLost: 0,
    pathFailures: 0,
  };
  const matchSeconds: number[] = [];
  const tickP95: number[] = [];
  let contentHash = "";
  for (let offset = 0; offset < count; offset++) {
    const seed = start + offset;
    const { runtime, ...match } = runMatch(seed, scenario, trace);
    if (options.has("--verify")) {
      const { runtime: replayRuntime, ...replay } = runMatch(
        seed,
        scenario,
        trace,
        match.inputs,
      );
      if (match.hash !== replay.hash || hash(match) !== hash(replay)) {
        throw new Error(
          `Determinism failure for ${scenario} seed ${seed} (replay ${replayRuntime.totalMs.toFixed(1)} ms).`,
        );
      }
    }
    winners[match.result.winner]++;
    metrics.hqEnds += Number(match.result.reason === "hq");
    metrics.stalls += Number(match.stallWarnings.length > 0);
    metrics.reversals += match.territory.reversals;
    metrics.ownershipChanges += match.territoryTimeline.length;
    metrics.barracksLost += match.barracks.filter(
      ({ status }) => status === "destroyed",
    ).length;
    metrics.pathFailures += match.pathFailures.length;
    matchSeconds.push(match.elapsedTicks / rules.ticksPerSecond);
    tickP95.push(runtime.tickP95Ms);
    contentHash = match.contentHash;
    await write({ type: "match", ...match, runtime });
  }
  const summary = {
    type: "summary",
    scenario,
    count,
    contentHash,
    verified: options.has("--verify"),
    winners,
    ...metrics,
    medianMatchSeconds: quantile(matchSeconds, 0.5),
    medianMatchTickP95Ms: quantile(tickP95, 0.5),
  };
  console.log(JSON.stringify(summary));
  await write(summary);
}
if (output) {
  output.end();
  await once(output, "finish");
}
