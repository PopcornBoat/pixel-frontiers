import { borderMap, validateMap } from "../core/map";
import { createState } from "../core/state";
import { rules } from "../core/config";

validateMap(borderMap);
const state = createState(borderMap, rules.defaultSeed);
console.log(
  `${borderMap.id}: ${borderMap.width} × ${borderMap.height}, content hash ${state.contentHash}`,
);
