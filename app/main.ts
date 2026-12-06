import "./style.css";
import { Battle } from "../core/battle";
import { rules, supply, tickMilliseconds } from "../core/config";
import { territoryCount, tileAt } from "../core/map";
import { factions } from "../core/types";
import type { BattleEvent, BuildFailure, Order } from "../core/types";
import { BattlefieldRenderer } from "./renderer";
import type { Selection } from "./renderer";

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function showText(target: HTMLElement, value: string | number): void {
  const next = String(value);
  if (target.textContent !== next) target.textContent = next;
}

const ui = {
  canvas: element<HTMLCanvasElement>("map"),
  pause: element<HTMLButtonElement>("pause"),
  attack: element<HTMLButtonElement>("attack-hq"),
  target: element<HTMLButtonElement>("attack-tile"),
  hold: element<HTMLButtonElement>("hold"),
  build: element<HTMLButtonElement>("build"),
  feedback: element("feedback"),
  order: element("current-order"),
  phase: element("phase"),
  time: element("battle-time"),
  supply: element("supply"),
  result: element("result"),
  title: element("result-title"),
  detail: element("result-detail"),
};
const hud = factions.map((side) => ({
  side,
  hp: element(`${side}-hp`),
  tiles: element(`${side}-tiles`),
  units: element(`${side}-troops`),
  buildings: element(`${side}-barracks`),
  health: element<HTMLProgressElement>(`${side}-health`),
}));
for (const team of hud) team.health.max = rules.hq.hp;
document
  .querySelectorAll<HTMLElement>(".hq-max")
  .forEach((element) => showText(element, ` / ${rules.hq.hp}`));
showText(element("income"), `+${rules.supply.income}/s`);
showText(element("build-cost"), rules.barracks.cost);

type Mode = "orders" | "attack" | "build";
const help: Record<Mode, string> = {
  orders: "Choose an order or a construction site.",
  attack: "Select a frontier tile or Red HQ.",
  build: `Select connected Blue land. Costs ${rules.barracks.cost} Supply.`,
};
let mode: Mode = "orders";
let tile = -1;
let paused = false;
let lastFrame: number | undefined;
let accumulator = 0;
let cachedTick = -1;
let buildOptions: readonly (BuildFailure | null)[] = [];
let battle = new Battle({ onEvent });
const renderer = new BattlefieldRenderer(ui.canvas, battle);

function coordinates(tile: number): string {
  return `${String.fromCharCode(65 + (tile % battle.map.width))}${Math.floor(tile / battle.map.width) + 1}`;
}

function onEvent(event: BattleEvent): void {
  if (event.type === "command" && event.input.order.side === "blue") {
    const { order } = event.input;
    if (event.rejected) showText(ui.feedback, event.rejected);
    else if (order.type === "BUILD_BARRACKS")
      showText(ui.feedback, `Barracks built at ${coordinates(order.tile)}.`);
    else if (order.type === "HOLD") showText(ui.feedback, "Hold order issued.");
    else if (order.type === "ATTACK_HQ")
      showText(ui.feedback, "Attack Red HQ order issued.");
    else
      showText(
        ui.feedback,
        `Attack order issued for ${coordinates(order.tile)}.`,
      );
  }
  if (event.type === "result") {
    const { winner, reason } = event.result;
    showText(
      ui.title,
      winner === "blue"
        ? "Blue victory"
        : winner === "red"
          ? "Red victory"
          : "Draw",
    );
    const details = {
      hq: "The battle ended at headquarters.",
      time: "The battle reached the time limit.",
    };
    showText(ui.detail, details[reason]);
    ui.result.hidden = false;
    element("replay").focus();
  }
}

function setMode(next: Mode): void {
  mode = next;
  ui.build.setAttribute("aria-pressed", String(mode === "build"));
  ui.target.setAttribute("aria-pressed", String(mode === "attack"));
  showText(ui.feedback, help[mode]);
}

function stopClock(): void {
  lastFrame = undefined;
  accumulator = 0;
}

function togglePause(): void {
  if (battle.state.result) return;
  paused = !paused;
  stopClock();
  updateHud();
}

function updateHud(): void {
  const { state, map } = battle;
  for (const team of hud) {
    const { side } = team;
    showText(team.hp, state.hq[side].hp);
    team.health.value = state.hq[side].hp;
    showText(team.tiles, territoryCount(map, state.territory, side));
    showText(
      team.units,
      `${state.soldiers.filter((unit) => unit.side === side).length}/${rules.ashigaru.cap}`,
    );
    showText(
      team.buildings,
      `${state.barracks.filter((building) => building.side === side).length}/${rules.barracks.cap}`,
    );
  }
  showText(ui.supply, Math.floor(state.armies.blue.supply / supply(1)));
  const strategy = state.armies.blue.strategy;
  showText(
    ui.order,
    strategy.type === "hold"
      ? "Holding ground"
      : strategy.tile === state.hq.red.tile
        ? "Attacking Red HQ"
        : `Attacking ${coordinates(strategy.tile)}`,
  );
  const second = Math.floor(state.tick / rules.ticksPerSecond);
  showText(
    ui.time,
    `${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`,
  );
  showText(ui.pause, paused ? "Resume" : "Pause");
  showText(ui.phase, state.result ? "Finished" : paused ? "Paused" : "Live");
  for (const button of [ui.pause, ui.attack, ui.target, ui.hold, ui.build])
    button.disabled = Boolean(state.result);
}

function buildReason(): BuildFailure | null {
  if (cachedTick !== battle.state.tick) {
    buildOptions = battle.buildOptions("blue");
    cachedTick = battle.state.tick;
  }
  return buildOptions[tile];
}

function selection(): Selection | null {
  if (tile < 0 || mode === "orders") return null;
  const reason =
    mode === "build"
      ? buildReason()
      : battle.canAttack("blue", tile)
        ? null
        : "Outside the frontline";
  showText(
    ui.feedback,
    reason
      ? `${coordinates(tile)} · ${reason}`
      : mode === "build"
        ? `${coordinates(tile)} · Build for ${rules.barracks.cost} Supply`
        : `${coordinates(tile)} · Attack here`,
  );
  return { tile, valid: !reason };
}

function submit(order: Order): void {
  setMode("orders");
  if (battle.queue(order) && paused)
    showText(ui.feedback, "Order queued for resume.");
}

function chooseTile(): void {
  if (tile < 0 || battle.state.result) return;
  if (mode === "build" && !buildReason())
    submit({ type: "BUILD_BARRACKS", side: "blue", tile });
  else if (mode === "attack" && battle.canAttack("blue", tile))
    submit({ type: "ATTACK", side: "blue", tile });
}

function pointerTile(event: MouseEvent): number {
  const bounds = ui.canvas.getBoundingClientRect();
  const { map } = battle;
  return tileAt(
    map,
    Math.floor(((event.clientX - bounds.left) / bounds.width) * map.width),
    Math.floor(((event.clientY - bounds.top) / bounds.height) * map.height),
  );
}

ui.canvas.addEventListener("pointermove", (event) => {
  tile = pointerTile(event);
});
ui.canvas.addEventListener("pointerleave", () => {
  tile = -1;
  if (mode !== "orders") showText(ui.feedback, help[mode]);
});
ui.canvas.addEventListener("click", (event) => {
  tile = pointerTile(event);
  chooseTile();
});
ui.canvas.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    chooseTile();
    return;
  }
  const direction = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }[event.key];
  if (!direction) return;
  event.preventDefault();
  const { map } = battle;
  if (tile < 0) tile = map.hq.blue;
  const next = tileAt(
    map,
    (tile % map.width) + direction[0],
    Math.floor(tile / map.width) + direction[1],
  );
  if (next >= 0) tile = next;
});

ui.pause.addEventListener("click", togglePause);
ui.attack.addEventListener("click", () =>
  submit({ type: "ATTACK_HQ", side: "blue" }),
);
ui.hold.addEventListener("click", () => submit({ type: "HOLD", side: "blue" }));
ui.target.addEventListener("click", () =>
  setMode(mode === "attack" ? "orders" : "attack"),
);
ui.build.addEventListener("click", () =>
  setMode(mode === "build" ? "orders" : "build"),
);
element("replay").addEventListener("click", () => {
  battle = new Battle({ onEvent });
  paused = false;
  tile = -1;
  cachedTick = -1;
  ui.result.hidden = true;
  setMode("orders");
  stopClock();
  updateHud();
  ui.pause.focus();
});
document.addEventListener("visibilitychange", stopClock);
window.addEventListener("pagehide", stopClock);
window.addEventListener("keydown", (event) => {
  if (
    event.code === "Space" &&
    !event.repeat &&
    !(event.target instanceof HTMLButtonElement)
  ) {
    event.preventDefault();
    togglePause();
  }
});

const maxCatchUp = 5;
function frame(timestamp: number): void {
  const running = !paused && !document.hidden && !battle.state.result;
  if (running && lastFrame !== undefined) {
    accumulator = Math.min(
      accumulator + timestamp - lastFrame,
      tickMilliseconds * maxCatchUp,
    );
    if (accumulator >= tickMilliseconds) {
      while (accumulator >= tickMilliseconds && !battle.state.result) {
        renderer.remember(battle);
        battle.step();
        accumulator -= tickMilliseconds;
      }
      updateHud();
    }
  }
  lastFrame = running ? timestamp : undefined;
  renderer.draw(
    battle,
    running ? accumulator / tickMilliseconds : 1,
    selection(),
  );
  requestAnimationFrame(frame);
}

setMode("orders");
updateHud();
requestAnimationFrame(frame);
