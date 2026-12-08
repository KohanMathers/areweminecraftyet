const { section } = require("../../lib/define");
const { countEntities } = require("../../lib/world");
const { lastNumber } = require("../../lib/combat");

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

async function feed(t, bot, entity, item) {
  await holding(t, bot, item);
  await bot.lookAt(entity.position.offset(0, entity.height ? entity.height / 2 : 0.5, 0), true);
  bot.activateEntity(entity);
  await t.sleep(300);
}

const has = async (t, cmd) => (await t.cmd(cmd)).has("commands.execute.conditional.pass");

function uuidArray(uuid) {
  const hex = uuid.replace(/-/g, "");
  return "I;" + [0, 8, 16, 24].map(i => parseInt(hex.slice(i, i + 8), 16) | 0).join(",");
}

const ENTITY_SINCE = require("../../lib/fixtures").introduced().entities;

function breeding(type, food, extra = "") {
  return {
    name: `Breeding: ${type.replace(/_/g, " ")}`,
    description: `Two adult ${type.replace(/_/g, " ")}s fed ${food.replace(/^minecraft:/, "").replace(/_/g, " ")} fall in love (InLove) and produce a baby.`,
    weight: 0.1,
    ...(ENTITY_SINCE[type] ? { since: ENTITY_SINCE[type] } : {}),
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const tag = `br_${type}`;
      t.onCleanup(() => t.cmd(`/kill @e[tag=${tag}]`));
      t.onCleanup(() => t.cmd(`/kill @e[type=minecraft:${type}]`));
      if (type === "fox") {
        await t.cmd("/time set midnight");
        t.onCleanup(() => t.cmd("/time set noon"));
      }
      const nbt = type === "fox" ? `${extra},Trusted:[[${uuidArray(bot.player.uuid)}]]` : extra;
      const a = await t.summon(`minecraft:${type}`, t.at(2, 0, 0), `{Tags:["${tag}"],Age:0${nbt}}`);
      const b = await t.summon(`minecraft:${type}`, t.at(2, 0, 1), `{Tags:["${tag}"],Age:0${nbt}}`);
      await feed(t, bot, a, food);
      t.check("the first falls in love", await t.until(() => has(t, `/execute if entity @e[tag=${tag},nbt=!{InLove:0}]`), { timeout: 2000 }));
      await feed(t, bot, b, food);
      t.check("and a baby is born", await t.until(async () => (await countEntities(t, `type=minecraft:${type},nbt={Age:-24000}`)) >= 1 || (await countEntities(t, `type=minecraft:${type}`)) >= 3, { timeout: 15000, interval: 500 }));
    },
  };
}

const BREEDS = [
  ["cow", "minecraft:wheat"], ["sheep", "minecraft:wheat"], ["pig", "minecraft:carrot"], ["chicken", "minecraft:wheat_seeds"],
  ["rabbit", "minecraft:dandelion"], ["goat", "minecraft:wheat"], ["mooshroom", "minecraft:wheat"],
  ["fox", "minecraft:sweet_berries"], ["bee", "minecraft:poppy"], ["hoglin", "minecraft:crimson_fungus"],
  ["armadillo", "minecraft:spider_eye"], ["camel", "minecraft:cactus"],
];

const features = {};
for (const [type, food] of BREEDS) features[`breeding-${type.replace(/_/g, "-")}`] = breeding(type, food);

Object.assign(features, {
  "baby-growth": {
    name: "Babies growing up",
    description: "A baby animal (Age below 0) grows up when its age reaches 0, and feeding it speeds that up by a tenth.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const calf = await t.summon("minecraft:cow", t.at(2, 0, 0), '{Tags:["bg1"],Age:-40}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bg1]"));
      t.check("a calf at Age -40 grows up in about 2 s", await t.until(() => has(t, "/execute if entity @e[tag=bg1,nbt={Age:0}]"), { timeout: 4000 }));
      const baby = await t.summon("minecraft:cow", t.at(-2, 0, 0), '{Tags:["bg2"],Age:-24000}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bg2]"));
      await feed(t, bot, baby, "minecraft:wheat");
      const age = lastNumber((await t.cmd("/data get entity @e[tag=bg2,limit=1] Age")).text);
      t.check("feeding a calf takes 10% off its remaining time (-24000 to about -21600)", age > -21700 && age < -21000, age);
    },
  },

  "taming-wolf": {
    name: "Taming wolves",
    description: "Bones tame a wolf (a third of the time each); a tamed wolf has an owner, sits when used, and its health rises to 40.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const wolf = await t.summon("minecraft:wolf", t.at(2, 0, 0), '{Tags:["tw1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tw1]"));
      await holding(t, bot, "minecraft:bone 64");
      let tamed = false;
      for (let i = 0; i < 30 && !tamed; i++) {
        await bot.lookAt(wolf.position.offset(0, 0.4, 0), true);
        bot.activateEntity(wolf);
        await t.sleep(250);
        tamed = await has(t, "/execute if data entity @e[tag=tw1,limit=1] Owner");
      }
      t.check("bones tame it", tamed);
      t.check("raising its max health to 40", await t.until(async () => (await t.cmd("/attribute @e[tag=tw1,limit=1] minecraft:max_health get")).text.match(/\b40(\.0)?\b/), { timeout: 2000 }));
    },
  },

  "taming-cat": {
    name: "Taming cats",
    description: "Raw cod or salmon tames a stray cat (a third of the time each).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const cat = await t.summon("minecraft:cat", t.at(2, 0, 0), '{Tags:["tc1"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tc1]"));
      await holding(t, bot, "minecraft:cod 64");
      let tamed = false;
      for (let i = 0; i < 30 && !tamed; i++) {
        await bot.lookAt(cat.position.offset(0, 0.3, 0), true);
        bot.activateEntity(cat);
        await t.sleep(250);
        tamed = await has(t, "/execute if data entity @e[tag=tc1,limit=1] Owner");
      }
      t.check("cod tames it", tamed);
    },
  },

  "taming-parrot": {
    name: "Taming parrots",
    description: "Seeds tame a parrot; cookies kill it.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const parrot = await t.summon("minecraft:parrot", t.at(2, 0, 0), '{Tags:["tp1"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tp1]"));
      await holding(t, bot, "minecraft:wheat_seeds 64");
      let tamed = false;
      for (let i = 0; i < 40 && !tamed; i++) {
        await bot.lookAt(parrot.position.offset(0, 0.3, 0), true);
        bot.activateEntity(parrot);
        await t.sleep(250);
        tamed = await has(t, "/execute if data entity @e[tag=tp1,limit=1] Owner");
      }
      t.check("seeds tame it", tamed);
      const p2 = await t.summon("minecraft:parrot", t.at(-2, 0, 0), '{Tags:["tp2"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tp2]"));
      await feed(t, bot, p2, "minecraft:cookie");
      t.check("a cookie kills a parrot", await t.until(async () => !(await has(t, "/execute if entity @e[tag=tp2]")), { timeout: 3000 }));
    },
  },

  "taming-horse": {
    name: "Taming horses",
    description: "Riding an untamed horse repeatedly tames it (its Temper rises until it accepts the rider).",
    weight: 0.2,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const horse = await t.summon("minecraft:horse", t.at(2, 0, 0), '{Tags:["th1"],Temper:95}');
      t.onCleanup(() => t.cmd("/kill @e[tag=th1]"));
      let tamed = false;
      for (let i = 0; i < 20 && !tamed; i++) {
        const h = Object.values(bot.entities).find(e => e.name === "horse") || horse;
        await bot.lookAt(h.position.offset(0, 1, 0), true);
        bot.activateEntity(h);
        await t.sleep(2500);
        tamed = await has(t, "/execute if entity @e[tag=th1,nbt={Tame:1b}]");
      }
      t.check("riding it tames it", tamed);
    },
  },

  "shearing": {
    name: "Shearing",
    description: "Shears on a sheep drop 1-3 wool of its colour and leave it sheared; a sheared sheep regrows wool by eating grass.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-4, -1, -4), t.at(4, -1, 4), "minecraft:grass_block");
      t.onCleanup(() => t.fill(t.at(-4, -1, -4), t.at(4, -1, 4), "minecraft:stone"));
      const sheep = await t.summon("minecraft:sheep", t.at(2, 0, 0), '{Tags:["sh1"],Color:14b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sh1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await feed(t, bot, sheep, "minecraft:shears");
      t.check("it is sheared", await t.until(() => has(t, "/execute if entity @e[tag=sh1,nbt={Sheared:1b}]"), { timeout: 2000 }));
      t.check("dropping red wool", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:red_wool"}}')) >= 1, { timeout: 2000 }));
      for (let i = 0; i < 7; i++) await t.summon("minecraft:sheep", t.at(-3 + i, 0, -3), '{Tags:["sh1"],Sheared:1b}');
      t.check("and a sheared sheep regrows wool by eating grass", await t.until(() => has(t, "/execute if entity @e[tag=sh1,nbt={Sheared:0b}]"), { timeout: 60000, interval: 1000 }));
    },
  },

  "milking": {
    name: "Milking",
    description: "A bucket used on a cow or goat gives a milk bucket; a bowl on a mooshroom gives mushroom stew.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const cow = await t.summon("minecraft:cow", t.at(2, 0, 0), '{Tags:["mk1"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=mk1]"));
      await feed(t, bot, cow, "minecraft:bucket");
      t.check("a cow gives milk", await t.until(() => has(t, `/execute if items entity ${bot.username} weapon.mainhand minecraft:milk_bucket`), { timeout: 2000 }));
      const moo = await t.summon("minecraft:mooshroom", t.at(-2, 0, 0), '{Tags:["mk2"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=mk2]"));
      await feed(t, bot, moo, "minecraft:bowl");
      t.check("a mooshroom gives stew", await t.until(() => has(t, `/execute if items entity ${bot.username} weapon.mainhand minecraft:mushroom_stew`), { timeout: 2000 }));
    },
  },

  "egg-laying": {
    name: "Egg laying",
    description: "Chickens lay an egg when their EggLayTime runs out (every 5 to 10 minutes).",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:chicken", t.at(2, 0, 0), '{Tags:["eg1"],EggLayTime:20}');
      t.onCleanup(() => t.cmd("/kill @e[tag=eg1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      t.check("an egg appears", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:egg"}}')) >= 1, { timeout: 4000 }));
    },
  },
});

module.exports = section("entities", "husbandry", features);
