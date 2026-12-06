import "./style.css";
import { Battle } from "../core/battle";
import { rules, supply, tickMilliseconds } from "../core/config";
import { territoryCount } from "../core/map";
import { factions, opponent } from "../core/types";
import type { BattleEvent, BuildFailure, Faction, Order } from "../core/types";
import { BoardView } from "./board-view";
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
  territoryIncome: element("territory-income"),
  picker: element("faction-picker"),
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
  player: element(`${side}-player`),
  health: element<HTMLProgressElement>(`${side}-health`),
}));
for (const team of hud) team.health.max = rules.hq.hp;
document
  .querySelectorAll<HTMLElement>(".hq-max")
  .forEach((element) => showText(element, ` / ${rules.hq.hp}`));
showText(element("income"), `HQ +${rules.supply.income}/s`);
showText(element("training-cost"), `Training −${rules.ashigaru.cost}/unit`);
showText(element("build-cost"), `${rules.barracks.cost} Supply`);
showText(
  element("territory-help"),
  `Each newly controlled tile linked to your HQ earns +${rules.supply.perCapturedTile} Supply/s, up to +${rules.supply.territoryIncomeCap}/s.`,
);

type Mode = "orders" | "attack" | "build";
const names: Record<Faction, string> = { blue: "Blue", red: "Red" };
let mode: Mode = "orders";
let tile = -1;
let started = false;
let paused = false;
let lastFrame: number | undefined;
let accumulator = 0;
let cachedTick = -1;
let buildOptions: readonly (BuildFailure | null)[] = [];
let battle = new Battle();
let view = new BoardView(battle.map, "blue");
let renderer = new BattlefieldRenderer(ui.canvas, battle, view);

function helpText(): string {
  if (!started) return "";
  if (mode === "attack")
    return "Select a neutral or enemy tile touching land you own.";
  if (mode === "build")
    return `Select a vacant ${names[view.side]} tile linked to your HQ.`;
  return "Orders apply to your whole army. Troops fight automatically.";
}

function coordinates(tile: number): string {
  const { x, y } = view.cells[tile];
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}

function onEvent(event: BattleEvent): void {
  if (event.type === "command" && event.input.order.side === view.side) {
    const { order } = event.input;
    if (event.rejected) showText(ui.feedback, buildFeedback(event.rejected));
    else if (order.type === "BUILD_BARRACKS")
      showText(ui.feedback, `Barracks built at ${coordinates(order.tile)}.`);
    else if (order.type === "HOLD")
      showText(ui.feedback, "Troops will defend nearby land.");
    else if (order.type === "ATTACK_HQ")
      showText(
        ui.feedback,
        `Troops are marching toward ${names[opponent(view.side)]} HQ.`,
      );
    else
      showText(
        ui.feedback,
        `Troops are advancing to ${coordinates(order.tile)}.`,
      );
  }
  if (event.type === "result") {
    const { winner, reason } = event.result;
    showText(ui.title, winner === "draw" ? "Draw" : `${names[winner]} victory`);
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
  tile = -1;
  ui.build.setAttribute("aria-pressed", String(mode === "build"));
  ui.target.setAttribute("aria-pressed", String(mode === "attack"));
  showText(ui.feedback, helpText());
}

function stopClock(): void {
  lastFrame = undefined;
  accumulator = 0;
}

function togglePause(): void {
  if (!started || battle.state.result) return;
  paused = !paused;
  stopClock();
  updateHud();
}

function updateHud(): void {
  const { state, map } = battle;
  for (const team of hud) {
    const { side } = team;
    team.player.hidden = !started || side !== view.side;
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
  const army = state.armies[view.side];
  const enemy = opponent(view.side);
  showText(ui.supply, Math.floor(army.supply / supply(1)));
  showText(ui.territoryIncome, `Land +${army.territoryIncome}/s`);
  const strategy = army.strategy;
  showText(
    ui.order,
    !started
      ? ""
      : strategy.type === "hold"
        ? "Holding ground"
        : strategy.tile === state.hq[enemy].tile
          ? `Attacking ${names[enemy]} HQ`
          : `Attacking ${coordinates(strategy.tile)}`,
  );
  const second = Math.floor(state.tick / rules.ticksPerSecond);
  showText(
    ui.time,
    `${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`,
  );
  showText(ui.pause, paused ? "Resume" : "Pause");
  showText(
    ui.phase,
    !started ? "Ready" : state.result ? "Finished" : paused ? "Paused" : "Live",
  );
  const locked = !started || Boolean(state.result);
  ui.canvas.inert = locked;
  for (const button of [ui.pause, ui.attack, ui.target, ui.hold, ui.build])
    button.disabled = locked;
}

function buildReason(): BuildFailure | null {
  if (cachedTick !== battle.state.tick) {
    buildOptions = battle.buildOptions(view.side);
    cachedTick = battle.state.tick;
  }
  return buildOptions[tile];
}

function buildFeedback(reason: string): string {
  const { tick, armies } = battle.state;
  const army = armies[view.side];
  if (reason === "Build cooldown") {
    return `Build ready in ${Math.ceil((army.buildReadyAt - tick) / rules.ticksPerSecond)}s`;
  }
  if (reason === "Insufficient Supply") {
    const missing = Math.ceil(
      (supply(rules.barracks.cost) - army.supply) / supply(1),
    );
    return `Need ${missing} more Supply`;
  }
  if (reason === "Barracks cap reached")
    return `Barracks cap reached (${rules.barracks.cap} total)`;
  return reason;
}

function selection(): Selection | null {
  if (tile < 0 || mode === "orders") return null;
  const reason =
    mode === "build"
      ? buildReason()
      : battle.canAttack(view.side, tile)
        ? null
        : "Choose a tile touching your land";
  showText(
    ui.feedback,
    reason
      ? `${coordinates(tile)} · ${buildFeedback(reason)}`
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
  if (tile < 0 || !started || battle.state.result) return;
  if (mode === "build" && !buildReason())
    submit({ type: "BUILD_BARRACKS", side: view.side, tile });
  else if (mode === "attack" && battle.canAttack(view.side, tile))
    submit({ type: "ATTACK", side: view.side, tile });
}

function pointerTile(event: MouseEvent): number {
  const bounds = ui.canvas.getBoundingClientRect();
  return view.tile(
    Math.floor(((event.clientX - bounds.left) / bounds.width) * view.width),
    Math.floor(((event.clientY - bounds.top) / bounds.height) * view.height),
  );
}

ui.canvas.addEventListener("pointermove", (event) => {
  tile = pointerTile(event);
});
ui.canvas.addEventListener("pointerleave", () => {
  tile = -1;
  if (mode !== "orders") showText(ui.feedback, helpText());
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
  if (tile < 0) tile = battle.map.hq[view.side];
  const { x, y } = view.cells[tile];
  const next = view.tile(x + direction[0], y + direction[1]);
  if (next >= 0) tile = next;
});

ui.pause.addEventListener("click", togglePause);
ui.attack.addEventListener("click", () =>
  submit({ type: "ATTACK_HQ", side: view.side }),
);
ui.hold.addEventListener("click", () =>
  submit({ type: "HOLD", side: view.side }),
);
ui.target.addEventListener("click", () =>
  setMode(mode === "attack" ? "orders" : "attack"),
);
ui.build.addEventListener("click", () =>
  setMode(mode === "build" ? "orders" : "build"),
);
function resetBattle(side: Faction, start: boolean): void {
  started = start;
  battle = new Battle({ commanders: [opponent(side)], onEvent });
  view = new BoardView(battle.map, side);
  renderer = new BattlefieldRenderer(ui.canvas, battle, view);
  paused = false;
  cachedTick = -1;
  ui.result.hidden = true;
  ui.picker.hidden = started;
  setMode("orders");
  stopClock();
  updateHud();
  (started ? ui.pause : element(`choose-${side}`)).focus();
}

for (const side of factions)
  element(`choose-${side}`).addEventListener("click", () =>
    resetBattle(side, true),
  );
element("replay").addEventListener("click", () =>
  resetBattle(view.side, false),
);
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
  const running =
    started && !paused && !document.hidden && !battle.state.result;
  if (running && lastFrame !== undefined) {
    accumulator = Math.min(
      accumulator + timestamp - lastFrame,
      tickMilliseconds * maxCatchUp,
    );
    if (accumulator >= tickMilliseconds) {
      while (accumulator >= tickMilliseconds && !battle.state.result) {
        renderer.remember();
        battle.step();
        accumulator -= tickMilliseconds;
      }
      updateHud();
    }
  }
  lastFrame = running ? timestamp : undefined;
  renderer.draw(running ? accumulator / tickMilliseconds : 1, selection());
  requestAnimationFrame(frame);
}

setMode("orders");
updateHud();
requestAnimationFrame(frame);
