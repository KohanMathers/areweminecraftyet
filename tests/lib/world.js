const { lastNumber } = require("./combat");

const coords = p => `${p.x} ${p.y} ${p.z}`;

function waitState(t, pos, state, timeout = 5000, interval = 150) {
  return t.until(() => t.isBlock(pos, state), { timeout, interval });
}

async function rule(t, name, value, restore) {
  await t.cmd(`/gamerule ${name} ${value}`);
  t.onCleanup(() => t.cmd(`/gamerule ${name} ${restore}`));
}

const fastTicks = (t, speed = 1000) => rule(t, "random_tick_speed", speed, 3);

async function countBlocks(t, from, to, block) {
  const r = await t.cmd(`/fill ${coords(from)} ${coords(to)} minecraft:barrier replace ${block}`);
  if (!r.has("commands.fill.success")) return 0;
  await t.cmd(`/fill ${coords(from)} ${coords(to)} ${block.replace(/^#.*/, "minecraft:stone")} replace minecraft:barrier`);
  return lastNumber(r.text);
}

async function countEntities(t, args, radius = 12) {
  const c = t.center;
  const r = await t.cmd(`/execute positioned ${c.x} ${c.y} ${c.z} if entity @e[distance=..${radius},${args}]`);
  return r.has("commands.execute.conditional.pass_count") ? lastNumber(r.text) : 0;
}

module.exports = { coords, waitState, rule, fastTicks, countBlocks, countEntities };
