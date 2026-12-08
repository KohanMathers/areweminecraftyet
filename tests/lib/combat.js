const lastNumber = text => {
  const n = String(text).match(/-?\d+(?:\.\d+)?(?:E-?\d+)?/gi);
  return n ? Number(n[n.length - 1]) : NaN;
};

async function hp(t, selector) {
  const reply = await t.cmd(`/data get entity ${selector} Health`);
  const n = (reply.text.match(/-?\d+(?:\.\d+)?(?=f)/g) || []).map(Number);
  return n.length ? n[n.length - 1] : null;
}

async function target(t, tag, pos, nbt = "", type = "minecraft:husk") {
  const extra = nbt ? `,${nbt}` : "";
  const mob = await t.summon(type, pos, `{NoAI:1b,Tags:["${tag}"],PersistenceRequired:1b,attributes:[{id:"minecraft:armor",base:0.0}]${extra}}`);
  t.onCleanup(() => t.cmd(`/kill @e[tag=${tag}]`));
  return { mob, sel: `@e[tag=${tag},limit=1]` };
}

async function noRegen(t) {
  await t.cmd("/gamerule natural_health_regeneration false");
  t.onCleanup(() => t.cmd("/gamerule natural_health_regeneration true"));
}

async function fighter(t, weapon = "minecraft:diamond_sword", suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  if (weapon) await t.cmd(`/item replace entity @s weapon.mainhand with ${weapon}`, { bot });
  await t.sleep(1200);
  return bot;
}

async function hit(t, bot, mob) {
  await bot.lookAt(mob.position.offset(0, mob.height * 0.8, 0), true);
  bot.attack(mob);
  await t.sleep(400);
}

module.exports = { lastNumber, hp, target, noRegen, fighter, hit };
