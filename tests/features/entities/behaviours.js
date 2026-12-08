const { section } = require("../../lib/define");
const { rule, countEntities, countBlocks } = require("../../lib/world");
const { meta, flag } = require("../../lib/entity");
const { lastNumber, hp } = require("../../lib/combat");

const has = async (t, cmd) => (await t.cmd(cmd)).has("commands.execute.conditional.pass");

async function victim(t, { at = t.at(-4, 0, 0), resistance = 2 } = {}) {
  const a = t.bots.get("A");
  if (a) await t.tp(a, t.at(-8, 0, 8));
  const v = await t.bot("V", { gamemode: "survival" });
  await t.tp(v, at.offset(0.5, 0, 0.5));
  await t.cmd(`/effect give @s minecraft:resistance 300 ${resistance} true`, { bot: v });
  await t.cmd("/effect give @s minecraft:regeneration 300 2 true", { bot: v });
  let lowest = 20;
  const seen = () => { lowest = Math.min(lowest, v.health); };
  v.on("health", seen);
  t.onCleanup(() => v.off("health", seen));
  v.hurt = () => lowest < 20;
  v.lowest = () => lowest;
  return v;
}

const hasEffect = (t, bot, effect) => has(t, `/execute if entity @a[name=${bot.username},nbt={active_effects:[{id:"minecraft:${effect}"}]}]`);

const sees = (t, bot, name, timeout = 5000) =>
  t.until(() => Object.values(bot.entities).find(e => e.name === name), { timeout });

function spawnsOf(t, bot, name) {
  const id = t.data.entitiesByName[name]?.id;
  const c = t.capture(bot, ["spawn_entity"]);
  return { seen: () => !!c.first("spawn_entity", d => d.type === id), stop: () => c.stop() };
}

async function mob(t, type, pos, tag, nbt = "") {
  const e = await t.summon(`minecraft:${type}`, pos, `{Tags:["${tag}"],PersistenceRequired:1b${nbt ? "," + nbt : ""}}`);
  t.onCleanup(() => t.cmd(`/kill @e[tag=${tag}]`));
  return e;
}

const still = 'attributes:[{id:"minecraft:movement_speed",base:0.0}]';

async function useOn(t, bot, entity, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(300);
  await bot.lookAt(entity.position.offset(0, entity.height * 0.6, 0), true);
  bot.activateEntity(entity);
  await t.sleep(300);
}

const ENTITY_SINCE = require("../../lib/fixtures").introduced().entities;
const since = type => (ENTITY_SINCE[type] ? { since: ENTITY_SINCE[type] } : {});

function undead(type, name) {
  return {
    name: `${name} are undead`,
    description: `${name} are undead: instant health hurts them.`,
    weight: 0.1,
    ...since(type),
    async run(t) {
      await t.bot("A");
      await mob(t, type, t.at(2, 0, 0), "ud1", still);
      const before = await hp(t, "@e[tag=ud1,limit=1]");
      await t.cmd("/effect give @e[tag=ud1] minecraft:instant_health 1 0");
      t.check("instant health hurts it", await t.until(async () => (await hp(t, "@e[tag=ud1,limit=1]")) < before, { timeout: 2000 }), { before, after: await hp(t, "@e[tag=ud1,limit=1]") });
    },
  };
}

function attacks(type, name, { effect, nbt = "", at, setup, provoke, timeout = 30000, what } = {}) {
  return {
    name: `${name} attacking`,
    description: what,
    weight: 0.2,
    timeout: timeout + 30000,
    async run(t) {
      await t.bot("A");
      const v = await victim(t);
      if (setup) await setup(t, v);
      await mob(t, type, at ? at(t) : t.at(3, 0, 0), "at1", nbt);
      if (provoke) await t.cmd(`/damage @e[tag=at1,limit=1] 0.5 minecraft:player_attack by ${v.username}`);
      if (effect) t.check(`it gives the player ${effect}`, await t.until(() => hasEffect(t, v, effect), { timeout, interval: 500 }));
      else t.check("it hurts the player", await t.until(() => v.hurt(), { timeout }), v.lowest());
    },
  };
}

function shoots(type, name, projectile, { nbt = "", at, timeout = 30000, what, before } = {}) {
  return {
    name: `${name} shooting`,
    description: what,
    weight: 0.2,
    timeout: timeout + 30000,
    async run(t) {
      const bot = await t.bot("A");
      if (before) await before(t);
      await victim(t);
      const spawns = spawnsOf(t, bot, projectile);
      await mob(t, type, at ? at(t) : t.at(5, 0, 0), "sh1", nbt);
      t.check(`it shoots (${projectile})`, await t.until(() => spawns.seen() || Object.values(bot.entities).some(e => e.name === projectile), { timeout, interval: 50 }));
      spawns.stop();
    },
  };
}

module.exports = section("entities", "behaviours", {
  "bat-roosting": {
    name: "Bats roosting",
    description: "A bat under a solid block hangs from it, resting (the bat flags reach clients), and flies off when the block goes.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.fill(t.at(1, 3, -1), t.at(3, 3, 1), "minecraft:stone");
      const b = await mob(t, "bat", t.at(2, 2, 0), "bt1", "BatFlags:1b");
      t.check("it hangs resting", await t.until(() => (meta(b, "flags") & 1) === 1, { timeout: 2000 }), meta(b, "flags"));
      await t.fill(t.at(1, 3, -1), t.at(3, 3, 1), "minecraft:air");
      t.check("with the block gone it flies off", await t.until(() => (meta(b, "flags") & 1) === 0, { timeout: 3000 }), meta(b, "flags"));
    },
  },

  "bee-stinging": {
    name: "Bees stinging",
    description: "An angered bee stings the player (poisoning them, on normal difficulty) and loses its sting.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const v = await victim(t);
      await mob(t, "bee", t.at(0, 1, 0), "be1");
      await t.cmd(`/damage @e[tag=be1,limit=1] 0.5 minecraft:player_attack by ${v.username}`);
      t.check("it stings the player with poison", await t.until(() => hasEffect(t, v, "poison"), { timeout: 30000, interval: 500 }));
      t.check("and has lost its sting", await has(t, "/execute if entity @e[tag=be1,nbt={HasStung:1b}]"));
    },
  },

  "blaze-fireballs": shoots("blaze", "Blazes", "small_fireball", { what: "A blaze shoots small fireballs at a player in range.", at: t => t.at(4, 1, 0) }),

  "bogged-shearing": {
    name: "Shearing bogged",
    description: "Shearing a bogged takes its mushrooms (they drop) and leaves it sheared.",
    weight: 0.1,
    since: "1.21",
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const b = await mob(t, "bogged", t.at(1, 0, 0), "bg1", `NoAI:1b,${still}`);
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await useOn(t, bot, b, "minecraft:shears");
      t.check("it is sheared", await t.until(() => has(t, "/execute if entity @e[tag=bg1,nbt={sheared:1b}]"), { timeout: 2000 }));
      t.check("and mushrooms drop", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:red_mushroom"}}', 6)) + (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:brown_mushroom"}}', 6)) > 0, { timeout: 2000 }));
      await t.cmd("/kill @e[type=minecraft:item,distance=..10]", { bot });
    },
  },

  "camel-husks-undead": undead("camel_husk", "Camel husks"),

  "cave-spider-poison": attacks("cave_spider", "Cave spiders", { effect: "poison", provoke: true, what: "A cave spider's bite poisons the player (normal difficulty). (Hit first: in daylight spiders leave players alone.)" }),

  "dolphin-drying": {
    name: "Dolphins drying out",
    description: "A dolphin out of water dries out: its moisture falls (synced as moistness).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const d = await mob(t, "dolphin", t.at(2, 0, 0), "dp1", still);
      const start = await t.until(() => meta(d, "moistness_level"), { timeout: 2000 });
      await t.sleep(3000);
      t.check("its moisture falls on land", meta(d, "moistness_level") < start, { start, now: meta(d, "moistness_level") });
      void bot;
    },
  },

  "donkey-chests": chested("donkey", "Donkeys"),
  "mule-chests": chested("mule", "Mules"),

  "elder-guardian-fatigue": {
    name: "Elder guardian curse",
    description: "An elder guardian puts mining fatigue on survival players within 50 blocks (checked once a minute).",
    weight: 0.2,
    timeout: 100000,
    async run(t) {
      await t.bot("A");
      const v = await victim(t);
      await mob(t, "elder_guardian", t.at(4, 0, 0), "eg1", `NoAI:0b,${still}`);
      t.check("the player gets mining fatigue", await t.until(() => hasEffect(t, v, "mining_fatigue"), { timeout: 70000, interval: 1000 }));
    },
  },

  "enderman-water": {
    name: "Endermen and water",
    description: "Water hurts an enderman, and it teleports away from it.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const e = await mob(t, "enderman", t.at(2, 0, 0), "en1");
      const from = e.position.clone();
      await t.setblock(t.at(2, 0, 0), "minecraft:water");
      t.onCleanup(() => t.fill(t.at(-10, 0, -10), t.at(10, 3, 10), "minecraft:air replace minecraft:water"));
      t.check("it teleports away", await t.until(() => e.position.distanceTo(from) > 3, { timeout: 5000 }), e.position.distanceTo(from));
      await t.setblock(t.at(2, 0, 0), "minecraft:air");
      void bot;
    },
  },

  "endermite-lifetime": {
    name: "Endermites expiring",
    description: "An endermite lives for two minutes (Lifetime 2400) and then vanishes.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const e = await t.summon("minecraft:endermite", t.at(2, 0, 0), '{Tags:["em2"],Lifetime:2380}');
      t.onCleanup(() => t.cmd("/kill @e[tag=em2]"));
      t.check("it vanishes at the end of its life", await t.until(() => !bot.entities[e.id], { timeout: 5000 }));
    },
  },

  "evoker-spells": {
    name: "Evoker spells",
    description: "An evoker casts at a player: fangs from the ground or summoned vexes.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      await victim(t);
      await mob(t, "evoker", t.at(4, 0, 0), "ev1");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:vex]"));
      const fangs = spawnsOf(t, bot, "evoker_fangs");
      const vexes = spawnsOf(t, bot, "vex");
      t.check("it casts fangs or vexes", await t.until(() => fangs.seen() || vexes.seen(), { timeout: 30000 }));
      fangs.stop(); vexes.stop();
    },
  },

  "fox-carrying": {
    name: "Foxes carrying items",
    description: "A fox picks up an item lying near it and carries it in its mouth (main hand).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "fox", t.at(2, 0, 0), "fx1", "CanPickUpLoot:1b");
      await t.cmd(`/summon minecraft:item ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Item:{id:"minecraft:emerald",count:1}}`);
      t.check("it carries the item", await t.until(() => has(t, "/execute if items entity @e[tag=fx1,limit=1] weapon.mainhand minecraft:emerald"), { timeout: 20000, interval: 500 }));
    },
  },

  "ghast-fireballs": shoots("ghast", "Ghasts", "fireball", {
    what: "A ghast shoots fireballs at a player in range (within 4 blocks of its height).",
    at: t => t.at(6, 0, 0),
    timeout: 40000,
    before: t => t.fill(t.at(-10, 5, -10), t.at(10, 5, 10), "minecraft:glass"),
  }),

  "glow-squid-glow": {
    name: "Glow squid dimming",
    description: "A hurt glow squid goes dark for a while (dark_ticks_remaining reaches clients).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const s = await mob(t, "glow_squid", t.at(2, 0, 0), "gs1", still);
      await t.cmd(`/damage @e[tag=gs1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
      t.check("it goes dark", await t.until(() => meta(s, "dark_ticks_remaining") > 0, { timeout: 2000 }), meta(s, "dark_ticks_remaining"));
    },
  },

  "guardian-laser": {
    name: "Guardian lasers",
    description: "A guardian locks its laser on a player (its attack target reaches clients) and hurts them.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(3, -1, -2), t.at(7, -1, 2), "minecraft:water");
      t.onCleanup(() => t.fill(t.at(3, -1, -2), t.at(7, -1, 2), "minecraft:stone"));
      await t.fill(t.at(-5, 0, 0), t.at(-5, 3, 0), "minecraft:stone");
      t.onCleanup(() => t.fill(t.at(-5, 0, 0), t.at(-5, 3, 0), "minecraft:air"));
      const v = await victim(t, { at: t.at(-5, 4, 0) });
      const g = await mob(t, "guardian", t.at(5, -1, 0), "gd4");
      t.check("its laser locks on the player", await t.until(() => meta(g, "attack_target") === v.entity.id, { timeout: 20000 }), meta(g, "attack_target"));
      t.check("and hurts them", await t.until(() => v.hurt(), { timeout: 15000 }));
    },
  },

  "husk-hunger": attacks("husk", "Husks", { effect: "hunger", what: "A husk's hit makes the player hungry." }),

  "illusioner-blindness": {
    name: "Illusioner spells",
    description: "An illusioner fighting a player casts its mirror spell, turning itself invisible (it blinds players too, but only at high local difficulty).",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      await victim(t);
      const il = await mob(t, "illusioner", t.at(6, 0, 0), "il1");
      t.check("it turns invisible", await t.until(() => flag(il, "invisible"), { timeout: 40000 }));
      void bot;
    },
  },

  "slime-splitting": splits("slime", "Slimes"),
  "magma-cube-splitting": splits("magma_cube", "Magma cubes"),

  "sulfur-cube-absorbing": {
    name: "Sulfur cubes absorbing",
    description: "A sulfur cube takes an item thrown at it into its body.",
    weight: 0.1,
    since: "26.2",
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "sulfur_cube", t.at(2, 0, 0), "sc1", `Size:1,${still}`);
      await t.cmd(`/summon minecraft:item ${t.at(2, 0, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5} {Item:{id:"minecraft:tnt",count:1}}`);
      t.check("the item ends up inside it", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:tnt"}}', 6)) === 0, { timeout: 10000, interval: 500 }));
      const data = (await t.cmd("/data get entity @e[tag=sc1,limit=1]")).text;
      t.check("(held in its body)", data.includes("minecraft:tnt"), data.slice(0, 300));
    },
  },

  "mooshroom-shearing": {
    name: "Shearing mooshrooms",
    description: "Shearing a mooshroom drops its mushrooms and turns it into a cow.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const m = await mob(t, "mooshroom", t.at(1, 0, 0), "mu1", still);
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await useOn(t, bot, m, "minecraft:shears");
      t.check("it becomes a cow", await t.until(async () => (await countEntities(t, "type=minecraft:cow", 6)) > 0, { timeout: 2000 }));
      t.check("and drops mushrooms", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:red_mushroom"}}', 6)) > 0, { timeout: 2000 }));
      await t.cmd("/kill @e[type=minecraft:cow,distance=..10]", { bot });
      await t.cmd("/kill @e[type=minecraft:item,distance=..10]", { bot });
    },
  },

  "nautilus-taming": tamedBy("nautilus", "Nautiluses", "minecraft:pufferfish", "owneruuid", "A nautilus fed pufferfish is, sooner or later, tamed by the player (its owner reaches clients)."),
  "ocelot-trust": tamedBy("ocelot", "Ocelots", "minecraft:cod", "trusting", "An ocelot fed raw cod comes to trust the player (trusting reaches clients)."),

  "panda-bamboo": {
    name: "Pandas and bamboo",
    description: "A panda picks up bamboo lying near it.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "panda", t.at(2, 0, 0), "pd2", "CanPickUpLoot:1b");
      await t.cmd(`/summon minecraft:item ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Item:{id:"minecraft:bamboo",count:1}}`);
      t.check("it picks up the bamboo", await t.until(() => has(t, "/execute if items entity @e[tag=pd2,limit=1] weapon.mainhand minecraft:bamboo"), { timeout: 20000, interval: 500 }));
    },
  },

  "parched-weakness": {
    name: "Parched and weakness",
    description: "Parched (the desert skeleton) cannot be given weakness, which their arrows inflict.",
    weight: 0.1,
    since: "1.21.11",
    async run(t) {
      await t.bot("A");
      await mob(t, "parched", t.at(2, 0, 0), "pc1", `NoAI:1b`);
      const r = await t.cmd("/effect give @e[tag=pc1] minecraft:weakness 30 0");
      t.check("weakness does not take", r.has("commands.effect.give.failed"), r.text);
      const ok = await t.cmd("/effect give @e[tag=pc1] minecraft:slowness 30 0");
      t.check("(other effects do)", ok.has("commands.effect.give.success.single"), ok.text);
    },
  },

  "piglin-brutes": attacks("piglin_brute", "Piglin brutes", {
    what: "A piglin brute attacks players even when they wear gold.",
    setup: (t, v) => t.cmd("/item replace entity @s armor.head with minecraft:golden_helmet", { bot: v }),
  }),

  "polar-bear-cubs": attacks("polar_bear", "Polar bears", {
    what: "A polar bear with a cub near it attacks a player who comes close.",
    setup: t => t.cmd(`/summon minecraft:polar_bear ${t.at(-2, 0, 2).x + 0.5} ${t.center.y} ${t.center.z + 2.5} {Tags:["pb2"],Age:-24000,PersistenceRequired:1b,attributes:[{id:"minecraft:movement_speed",base:0.0}]}`).then(() => t.onCleanup(() => t.cmd("/kill @e[tag=pb2]"))),
  }),

  "pufferfish-puffing": {
    name: "Pufferfish puffing up",
    description: "A pufferfish puffs up (puff_state) when a survival player comes near.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, -1, -1), t.at(3, 1, 1), "minecraft:water");
      t.onCleanup(() => t.fill(t.at(1, -1, -1), t.at(3, 1, 1), "minecraft:air"));
      t.onCleanup(() => t.setblock(t.at(2, -1, 0), "minecraft:stone"));
      const v = await victim(t, { at: t.at(-3, 0, 0) });
      const p = await mob(t, "pufferfish", t.at(2, 0, 0), "pf1", still);
      await t.sleep(1000);
      t.check("calm with nobody near", (meta(p, "puff_state") ?? 0) === 0, meta(p, "puff_state"));
      await t.tp(v, t.at(0, 0, 0).offset(0.9, 0, 0.5));
      t.check("it puffs up as the player comes near", await t.until(() => meta(p, "puff_state") > 0, { timeout: 3000 }), meta(p, "puff_state"));
      await t.fill(t.at(1, -1, -1), t.at(3, -1, 1), "minecraft:stone");
    },
  },

  "killer-bunny": attacks("rabbit", "The killer bunny", { nbt: "RabbitType:99", what: "The killer bunny (rabbit type 99) attacks players." }),

  "ravager-leaves": {
    name: "Ravagers breaking leaves",
    description: "A ravager charging at a player breaks the leaves in its way (mob griefing).",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, 0, -12), t.at(1, 3, 12), "minecraft:oak_leaves[persistent=true]");
      t.onCleanup(() => t.fill(t.at(1, 0, -12), t.at(1, 3, 12), "minecraft:air"));
      await victim(t);
      await mob(t, "ravager", t.at(4, 0, 0), "rv1");
      t.check("it breaks through the leaves", await t.until(async () => (await countBlocks(t, t.at(1, 0, -12), t.at(1, 3, 12), "minecraft:oak_leaves")) < 100, { timeout: 30000, interval: 1000 }));
    },
  },

  "salmon-bucketing": bucketed("salmon", "Salmon", "minecraft:salmon_bucket"),
  "tropical-fish-bucketing": bucketed("tropical_fish", "Tropical fish", "minecraft:tropical_fish_bucket"),

  "shulker-bullets": shoots("shulker", "Shulkers", "shulker_bullet", { what: "A shulker opens up and fires homing bullets at a player.", timeout: 40000 }),

  "silverfish-infesting": {
    name: "Silverfish hiding in stone",
    description: "A silverfish with nothing to attack burrows into stone beside it, making it infested (mob griefing).",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.fill(t.at(1, 0, -1), t.at(3, 1, 1), "minecraft:stone");
      await t.setblock(t.at(2, 0, 0), "minecraft:air");
      await t.setblock(t.at(2, 1, 0), "minecraft:air");
      t.onCleanup(() => t.fill(t.at(1, 0, -1), t.at(3, 1, 1), "minecraft:air"));
      await mob(t, "silverfish", t.at(2, 0, 0), "sf1");
      t.check("it burrows into the stone", await t.until(async () => (await countBlocks(t, t.at(1, -1, -1), t.at(3, 1, 1), "minecraft:infested_stone")) > 0, { timeout: 45000, interval: 1000 }));
    },
  },

  "skeleton-horses-undead": undead("skeleton_horse", "Skeleton horses"),
  "zombie-horses-undead": undead("zombie_horse", "Zombie horses"),
  "zombie-nautiluses-undead": undead("zombie_nautilus", "Zombie nautiluses"),

  "spider-climbing": {
    name: "Spiders climbing",
    description: "A spider going for a player beyond a wall climbs straight up it (the climbing flag reaches clients).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.fill(t.at(0, 0, -12), t.at(0, 3, 12), "minecraft:stone");
      t.onCleanup(() => t.fill(t.at(0, 0, -12), t.at(0, 3, 12), "minecraft:air"));
      const v = await victim(t, { at: t.at(-4, 0, 0) });
      const s = await mob(t, "spider", t.at(3, 0, 0), "sp1");
      await t.cmd(`/damage @e[tag=sp1,limit=1] 0.5 minecraft:player_attack by ${v.username}`);
      let climbed = false;
      const watch = setInterval(() => { if ((meta(s, "flags") & 1) === 1) climbed = true; }, 25);
      t.onCleanup(() => clearInterval(watch));
      t.check("it climbs the wall", await t.until(() => climbed, { timeout: 20000 }), meta(s, "flags"));
      void bot;
    },
  },

  "squid-ink": {
    name: "Squid ink",
    description: "A squid hurt by something squirts ink (squid ink particles).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.fill(t.at(1, -1, -2), t.at(5, 2, 2), "minecraft:water");
      t.onCleanup(() => t.fill(t.at(1, -1, -2), t.at(5, 2, 2), "minecraft:air"));
      t.onCleanup(() => t.fill(t.at(1, -1, -2), t.at(5, -1, 2), "minecraft:stone"));
      await mob(t, "squid", t.at(3, 0, 0), "sq1", still);
      const particles = t.capture(bot, ["world_particles"]);
      await t.cmd(`/damage @e[tag=sq1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
      t.check("it squirts ink", !!(await particles.wait("world_particles", null, 2000)));
      particles.stop();
    },
  },

  "strider-shivering": {
    name: "Striders shivering",
    description: "A strider out of lava is cold (suffocating, synced) and warm again in lava.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const s = await mob(t, "strider", t.at(2, 0, 0), "st1", still);
      t.check("on stone it shivers", await t.until(() => meta(s, "suffocating") === true, { timeout: 3000 }), meta(s, "suffocating"));
      await t.setblock(t.at(2, -1, 0), "minecraft:lava");
      t.onCleanup(() => t.setblock(t.at(2, -1, 0), "minecraft:stone"));
      await t.cmd(`/tp @e[tag=st1] ${t.at(2, -1, 0).x + 0.5} ${t.center.y - 0.6} ${t.center.z + 0.5}`);
      t.check("in lava it warms up", await t.until(() => meta(s, "suffocating") === false, { timeout: 3000 }), meta(s, "suffocating"));
      void bot;
    },
  },

  "trader-llama-spit": {
    name: "Llamas spitting",
    description: "A llama or trader llama hurt by a player spits back at them.",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      const v = await victim(t);
      const spit = spawnsOf(t, bot, "llama_spit");
      for (const [type, tag, dz] of [["llama", "ll1", -2], ["trader_llama", "tl1", 2]]) {
        await mob(t, type, t.at(2, 0, dz), tag, still);
        await t.cmd(`/damage @e[tag=${tag},limit=1] 1 minecraft:player_attack by ${v.username}`);
      }
      t.check("one spits back", await t.until(() => spit.seen() || Object.values(bot.entities).some(e => e.name === "llama_spit"), { timeout: 25000, interval: 50 }));
      spit.stop();
    },
  },

  "turtle-scutes": {
    name: "Turtle scutes",
    description: "A baby turtle drops a scute when it grows up.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "turtle", t.at(2, 0, 0), "tu1", `Age:-20,${still}`);
      t.check("growing up, it drops a scute", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:turtle_scute"}}', 8)) > 0, { timeout: 5000 }));
      await t.cmd("/kill @e[type=minecraft:item,distance=..10]", { bot });
    },
  },

  "vex-expiry": {
    name: "Vexes expiring",
    description: "A vex whose life ticks run out starts taking damage and dies.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await mob(t, "vex", t.at(2, 2, 0), "vx1", `life_ticks:1,${still}`);
      const start = await hp(t, "@e[tag=vx1,limit=1]");
      t.check("it wastes away", await t.until(async () => { const h = await hp(t, "@e[tag=vx1,limit=1]"); return h === null || h < start; }, { timeout: 4000 }), start);
      void bot;
    },
  },

  "vindicator-johnny": {
    name: "Johnny",
    description: "A vindicator named Johnny (Johnny:1b) attacks any mob, not just players and villagers.",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "pig", t.at(-2, 0, 0), "jn2", `attributes:[{id:"minecraft:movement_speed",base:0.0},{id:"minecraft:max_health",base:100.0}],Health:100f`);
      await mob(t, "vindicator", t.at(3, 0, 0), "jn1", "Johnny:1b");
      t.check("it attacks the pig", await t.until(async () => (await hp(t, "@e[tag=jn2,limit=1]")) < 100, { timeout: 30000, interval: 500 }));
    },
  },

  "witch-potions": {
    name: "Witches drinking potions",
    description: "A witch set on fire drinks a potion of fire resistance.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "witch", t.at(2, 0, 0), "wi1", `${still},Fire:400s`);
      t.check("it drinks fire resistance", await t.until(() => has(t, '/execute if entity @e[tag=wi1,nbt={active_effects:[{id:"minecraft:fire_resistance"}]}]'), { timeout: 15000, interval: 500 }));
    },
  },

  "wither-skeleton-wither": attacks("wither_skeleton", "Wither skeletons", { effect: "wither", what: "A wither skeleton's hit withers the player." }),

  "wither-skulls": shoots("wither", "The Wither", "wither_skull", {
    what: "The Wither fires skulls at players.",
    at: t => t.at(5, 2, 0),
    before: t => rule(t, "mob_griefing", "false", "true"),
  }),

  "zoglin-attacks": {
    name: "Zoglins attacking anything",
    description: "A zoglin attacks any mob near it.",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await mob(t, "pig", t.at(-2, 0, 0), "zg2", 'attributes:[{id:"minecraft:movement_speed",base:0.0},{id:"minecraft:max_health",base:100.0}],Health:100f');
      await mob(t, "zoglin", t.at(3, 0, 0), "zg1");
      t.check("it attacks the pig", await t.until(async () => (await hp(t, "@e[tag=zg2,limit=1]")) < 100, { timeout: 30000, interval: 500 }));
    },
  },

  "zombified-piglin-anger": {
    name: "Zombified piglin group anger",
    description: "Hitting one zombified piglin angers the others nearby at the player too.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const v = await victim(t);
      await mob(t, "zombified_piglin", t.at(3, 0, 0), "zp1", still);
      await mob(t, "zombified_piglin", t.at(3, 0, 4), "zp2", still);
      await t.cmd(`/damage @e[tag=zp1,limit=1] 1 minecraft:player_attack by ${v.username}`);
      t.check("the one hit is angry", await t.until(async () => /angry_at|AngryAt/.test((await t.cmd("/data get entity @e[tag=zp1,limit=1]")).text), { timeout: 3000 }));
      t.check("and so is the other", await t.until(async () => /angry_at|AngryAt/.test((await t.cmd("/data get entity @e[tag=zp2,limit=1]")).text), { timeout: 3000 }));
    },
  },
});

function chested(type, name) {
  return {
    name: `${name} with chests`,
    description: `A tamed ${type} given a chest carries it (ChestedHorse), adding inventory slots.`,
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const d = await mob(t, type, t.at(1, 0, 0), "ch1", `Tame:1b,${still}`);
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await useOn(t, bot, d, "minecraft:chest");
      t.check("it carries the chest", await t.until(() => has(t, "/execute if entity @e[tag=ch1,nbt={ChestedHorse:1b}]"), { timeout: 2000 }));
    },
  };
}

function splits(type, name) {
  return {
    name: `${name} splitting`,
    description: `A ${type.replace("_", " ")} that dies splits into smaller ones.`,
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.summon(`minecraft:${type}`, t.at(2, 0, 0), `{Size:1,Tags:["sp2"],${still}}`);
      await t.cmd("/kill @e[tag=sp2]");
      t.onCleanup(() => t.cmd(`/kill @e[type=minecraft:${type}]`));
      t.check("smaller ones appear", await t.until(async () => (await countEntities(t, `type=minecraft:${type},nbt={Size:0}`, 8)) >= 2, { timeout: 3000 }));
    },
  };
}

function tamedBy(type, name, food, key, description) {
  return {
    name: `Taming ${name.toLowerCase()}`,
    description,
    weight: 0.1,
    ...since(type),
    timeout: 110000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      const m = await mob(t, type, t.at(1, 0, 0), "tm1", still);
      await t.cmd(`/item replace entity @s weapon.mainhand with ${food} 64`, { bot });
      await bot.lookAt(m.position.offset(0, m.height * 0.6, 0), true);
      await t.sleep(2000);
      const done = () => { const v = meta(m, key); return v === true || (typeof v === "string" && v.length > 0) || (v && typeof v === "object"); };
      const end = Date.now() + 70000;
      while (!done() && Date.now() < end) {
        bot.activateEntity(m);
        await t.sleep(1000);
      }
      t.check("fed enough, it is won over", done(), meta(m, key));
    },
  };
}

function bucketed(type, name, bucket) {
  return {
    name: `Bucketing ${name.toLowerCase()}`,
    description: `A water bucket used on a ${type.replace("_", " ")} scoops it up into a ${bucket.replace("minecraft:", "").replace(/_/g, " ")}.`,
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(1, -1, -1), t.at(1, 0, 1), "minecraft:water");
      t.onCleanup(() => t.fill(t.at(1, -1, -1), t.at(1, 0, 1), "minecraft:stone"));
      t.onCleanup(() => t.fill(t.at(1, 0, -1), t.at(1, 0, 1), "minecraft:air"));
      const f = await mob(t, type, t.at(1, 0, 0), "bk1", still);
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await useOn(t, bot, f, "minecraft:water_bucket");
      t.check("the fish is scooped up", await t.until(() => has(t, `/execute if items entity ${bot.username} weapon.mainhand ${bucket}`), { timeout: 2000 }));
    },
  };
}
