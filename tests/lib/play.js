const { plainText } = require("./chat");
const { until, vec } = require("./harness");

const ACTION = { start: 0, changeDirection: 1, abort: 2, finish: 3, dropAll: 4, drop: 5, releaseUse: 6, swapHands: 7 };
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

async function inSlot(t, bot, slot, item) {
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
    cursorItem: undefined,
  });
}

function itemCount(bot, name) {
  return bot.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0);
}

module.exports = { ACTION, FACE, MODE, action, placeRaw, rawClick, within, count, inSlot, itemCount, plainText, until };
