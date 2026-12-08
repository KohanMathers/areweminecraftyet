const { plainText } = require("./chat");
const { until, vec, local } = require("./harness");
const versions = require("./version");

// Player action ids. 26.3 inserted CHANGE_DESTROY_DIRECTION at 1 and moved the rest up by one.
const ACTION_NAMES = ["start", "abort", "finish", "dropAll", "drop", "releaseUse", "swapHands"];
const ACTION = Object.defineProperties({}, Object.fromEntries([
  ["changeDirection", () => (versions.atLeast("26.3") ? 1 : undefined)],
  ...ACTION_NAMES.map((name, i) => [name, () => (i > 0 && versions.atLeast("26.3") ? i + 1 : i)]),
].map(([name, get]) => [name, { get, enumerable: true }])));
const FACE = { down: 0, up: 1, north: 2, south: 3, west: 4, east: 5 };

let sequence = 1000;

function action(bot, status, pos = { x: 0, y: 0, z: 0 }, face = FACE.up) {
  const p = vec(pos);
  bot._client.write("block_dig", { status, location: { x: p.x, y: p.y, z: p.z }, face, sequence: sequence++ });
}

function placeRaw(bot, pos, face = FACE.up, hand = "main_hand") {
  const p = vec(pos);
  bot._client.write("block_place", {
    hand, location: { x: p.x, y: p.y, z: p.z }, direction: face,
    cursorX: 0.5, cursorY: 0.5, cursorZ: 0.5, insideBlock: false, worldBorderHit: false, sequence: sequence++,
  });
}

async function within(promise, ms) {
  let timer;
  try {
    const value = await Promise.race([
      promise.then(v => ({ ok: true, value: v }), e => ({ ok: false, error: e.message })),
      new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, error: "timed out" }), ms); }),
    ]);
    return value;
  } finally {
    clearTimeout(timer);
  }
}

async function count(t, bot, item) {
  const reply = await t.cmd(`/clear @s ${item} 0`, { bot });
  if (reply.has("clear.failed")) return 0;
  const match = /\((?:\D*?)(\d+)/.exec(reply.text) || /(\d+)/.exec(reply.text);
  return match ? Number(match[1]) : 0;
}

// The client inventory slot behind a slot name, for servers before /execute if items (1.20.5).
function clientSlot(bot, slot) {
  const armour = { "armor.head": 5, "armor.chest": 6, "armor.legs": 7, "armor.feet": 8 };
  if (slot === "weapon.mainhand" || slot === "weapon") return bot.inventory.slots[bot.quickBarSlot + 36];
  if (slot === "weapon.offhand") return bot.inventory.slots[45];
  if (armour[slot] !== undefined) return bot.inventory.slots[armour[slot]];
  const n = /^(?:container|hotbar|inventory)\.(\d+)$/.exec(slot);
  if (!n) return undefined;
  const i = Number(n[1]) + (slot.startsWith("inventory.") ? 9 : 0);
  return bot.inventory.slots[i < 9 ? 36 + i : i];
}

async function inSlot(t, bot, slot, item) {
  if (t.before("1.20.5")) {
    const stack = clientSlot(bot, slot);
    if (stack === undefined) t.untestable(`no client-side view of slot ${slot} before 1.20.5`);
    const name = local(String(item).replace(/^minecraft:/, "").replace(/[[{].*$/, ""));
    return name === "*" ? !!stack : stack?.name === name;
  }
  const reply = await t.cmd(`/execute if items entity @s ${slot} ${item}`, { bot });
  return reply.has("commands.execute.conditional.pass");
}

const MODE = { click: 0, shift: 1, swap: 2, clone: 3, throw: 4, drag: 5, double: 6 };

function rawClick(bot, slot, button, mode, windowId = bot.currentWindow?.id ?? 0) {
  bot._client.write("window_click", {
    windowId,
    stateId: bot.recorder.stateId ?? 0,
    slot,
    mouseButton: button,
    mode,
    changedSlots: [],
    // An empty cursor: a hashed stack from 1.21.5, a plain (empty) slot before.
    cursorItem: versions.before("1.21.5") ? { present: false, itemCount: 0 } : undefined,
  });
}

function itemCount(bot, name) {
  return bot.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0);
}

module.exports = { ACTION, FACE, MODE, action, placeRaw, rawClick, within, count, inSlot, itemCount, plainText, until };
