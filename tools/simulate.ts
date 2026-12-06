import { argumentsFor, integer } from "./arguments";
import { rules } from "../core/config";
import { runMatch } from "./run-match";
import { scenarios } from "./scenarios";

const options = argumentsFor(
  process.argv.slice(2),
  ["--seed", "--scenario"],
  ["--trace"],
);
const seed = integer(options.get("--seed"), rules.defaultSeed, 0, 0xffff_ffff);
const name = options.get("--scenario") ?? "baseline";
const scenario = scenarios.find((candidate) => name === candidate);
if (!scenario) throw new Error(`Unknown scenario ${name}.`);
console.log(
  JSON.stringify(runMatch(seed, scenario, options.has("--trace")), null, 2),
);
