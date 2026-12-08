const { section } = require("../../lib/define");
const { countEntities, rule, coords } = require("../../lib/world");
const { placeRaw, FACE, rawClick, MODE } = require("../../lib/play");
const { lastNumber } = require("../../lib/combat");
const data = require("minecraft-data")(require("../../lib/harness").VERSION);

const has = async (t, cmd) => (await t.cmd(cmd)).has("commands.execute.conditional.pass");

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

async function spawningOn(t) {
  await rule(t, "spawn_mobs", "true", "false");
  await rule(t, "spawn_monsters", "true", "false");
}

async function watchFrom(t, bot) {
  const p = t.at(30, 0, 0);
  await t.cmd(`/fill ${p.x - 1} ${p.y - 1} ${p.z - 1} ${p.x + 1} ${p.y - 1} ${p.z + 1} minecraft:stone`);
  t.onCleanup(() => t.cmd(`/fill ${p.x - 1} ${p.y - 1} ${p.z - 1} ${p.x + 1} ${p.y - 1} ${p.z + 1} minecraft:air`));
  await t.tp(bot, p.offset(0.5, 0, 0.5));
}

async function darkRoom(t, r = 6) {
  await t.fill(t.at(-r, -1, -r), t.at(r, 4, r), "minecraft:stone", {});
  await t.fill(t.at(-r + 1, 0, -r + 1), t.at(r - 1, 3, r - 1), "minecraft:air");
}

module.exports = section("entities", "life", {
  "natural-spawning": {
    name: "Natural spawning",
    description: "With mob spawning on, monsters spawn by themselves in the dark around players.",
    weight: 0.5,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      await darkRoom(t, 9);
      await watchFrom(t, bot);
      await spawningOn(t);
      t.onCleanup(() => t.cmd("/kill @e[type=!minecraft:player]"));
      t.check("monsters appear in the dark room", await t.until(async () => (await countEntities(t, "type=#minecraft:undead") + await countEntities(t, "type=minecraft:creeper") + await countEntities(t, "type=minecraft:spider") + await countEntities(t, "type=minecraft:enderman")) >= 1, { timeout: 60000, interval: 1000 }));
    },
  },

  "light-level-rules": {
    name: "Light and spawning",
    description: "Monsters do not spawn on blocks lit above block light 0.",
    weight: 0.3,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      await darkRoom(t, 9);
      for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) await t.cmd(`/setblock ${coords(t.at(dx, 3, dz))} minecraft:light[level=15]`);
      await watchFrom(t, bot);
      await spawningOn(t);
      t.onCleanup(() => t.cmd("/kill @e[type=!minecraft:player]"));
      await t.sleep(30000);
      t.equal("a well-lit room stays empty for 30 s", await countEntities(t, "type=!minecraft:player", 9), 0);
    },
  },

  "despawning": {
    name: "Despawning",
    description: "Monsters more than 128 blocks from every player despawn at once; persistent (named) ones never do.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const far = t.at(140, 0, 0);
      await t.cmd(`/forceload add ${far.x} ${far.z}`);
      t.onCleanup(() => t.cmd(`/forceload remove ${far.x} ${far.z}`));
      await t.cmd(`/fill ${far.x - 2} ${far.y - 1} ${far.z - 2} ${far.x + 2} ${far.y - 1} ${far.z + 2} minecraft:stone`);
      await t.cmd(`/summon minecraft:zombie ${far.x} ${far.y} ${far.z} {Tags:["dsp1"]}`);
      await t.cmd(`/summon minecraft:zombie ${far.x} ${far.y} ${far.z} {Tags:["dsp2"],PersistenceRequired:1b}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=dsp2]"));
      t.check("the ordinary zombie despawns", await t.until(async () => !(await has(t, "/execute if entity @e[tag=dsp1]")), { timeout: 5000 }));
      t.check("the persistent one stays", await has(t, "/execute if entity @e[tag=dsp2]"));
      void bot;
    },
  },

  "spawn-eggs": {
    name: "Spawn eggs",
    description: "Using a spawn egg on a block spawns its mob there; on a spawner it changes the spawner's mob.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:cow]"));
      await holding(t, bot, "minecraft:cow_spawn_egg 2");
      await bot.lookAt(t.at(2, -1, 0).offset(0.5, 1, 0.5), true);
      placeRaw(bot, t.at(2, -1, 0), FACE.up);
      t.check("a cow appears", await t.until(async () => (await countEntities(t, "type=minecraft:cow")) === 1, { timeout: 2000 }));
      await t.setblock(t.at(-2, 0, 0), "minecraft:spawner");
      await bot.lookAt(t.at(-2, 0, 0).offset(0.5, 1, 0.5), true);
      placeRaw(bot, t.at(-2, 0, 0), FACE.up);
      t.check("an egg on a spawner sets its mob", await t.until(async () => (await t.cmd(`/data get block ${coords(t.at(-2, 0, 0))} SpawnData`)).text.includes("cow"), { timeout: 2000 }));
    },
  },

  "drowned-conversion": {
    name: "Zombies drowning",
    description: "A zombie under water for 30 seconds starts converting (DrownedConversionTime) and becomes a drowned 15 seconds later.",
    weight: 0.2,
    timeout: 90000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(2, -2, -1), t.at(4, -2, 1), "minecraft:stone");
      await t.fill(t.at(2, -1, -1), t.at(4, 3, 1), "minecraft:glass");
      await t.fill(t.at(3, -1, 0), t.at(3, 2, 0), "minecraft:water");
      await t.summon("minecraft:zombie", t.at(3, -1, 0), '{Tags:["dr1"],PersistenceRequired:1b,InWaterTime:595}');
      t.onCleanup(() => t.cmd("/kill @e[tag=dr1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:drowned]"));
      t.check("it starts converting", await t.until(() => has(t, "/execute if entity @e[tag=dr1,nbt=!{DrownedConversionTime:-1}]"), { timeout: 5000 }));
      t.check("and becomes a drowned", await t.until(async () => (await countEntities(t, "type=minecraft:drowned")) === 1, { timeout: 25000, interval: 500 }));
    },
  },

  "zombie-villager-cure": {
    name: "Curing zombie villagers",
    description: "A golden apple given to a zombie villager with Weakness starts its cure, and it becomes a villager.",
    weight: 0.3,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const zv = await t.summon("minecraft:zombie_villager", t.at(2, 0, 0), '{Tags:["zv1"],PersistenceRequired:1b,NoAI:1b,active_effects:[{id:"minecraft:weakness",duration:2000,amplifier:0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=zv1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:villager]"));
      await holding(t, bot, "minecraft:golden_apple");
      await bot.lookAt(zv.position.offset(0, 1, 0), true);
      bot.activateEntity(zv);
      t.check("the cure starts (ConversionTime set)", await t.until(() => has(t, "/execute if entity @e[tag=zv1,nbt=!{ConversionTime:-1}]"), { timeout: 2000 }));
      await t.cmd("/data merge entity @e[tag=zv1,limit=1] {ConversionTime:20}");
      t.check("and it becomes a villager", await t.until(async () => (await countEntities(t, "type=minecraft:villager")) === 1, { timeout: 5000 }));
    },
  },

  "zombification": {
    name: "Zombies infecting villagers",
    description: "A villager killed by a zombie on Normal difficulty has a 50% chance to become a zombie villager (100% on Hard).",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.cmd("/difficulty hard");
      t.onCleanup(() => t.cmd("/difficulty normal"));
      await t.summon("minecraft:villager", t.at(2, 0, 0), '{Tags:["zf1"],NoAI:1b,Health:1f}');
      await t.summon("minecraft:zombie", t.at(2, 0, 1), '{Tags:["zf2"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=zf2]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zombie_villager]"));
      await t.cmd("/execute as @e[tag=zf1] run damage @s 5 minecraft:mob_attack by @e[tag=zf2,limit=1]");
      t.check("on Hard the villager becomes a zombie villager", await t.until(async () => (await countEntities(t, "type=minecraft:zombie_villager")) === 1, { timeout: 3000 }));
    },
  },

  "piglin-zombification": {
    name: "Piglins in the Overworld",
    description: "Piglins and hoglins outside the Nether turn into zombified piglins and zoglins after 15 seconds.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:piglin", t.at(2, 0, 0), '{Tags:["pz1"],PersistenceRequired:1b,TimeInOverworld:280,attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      await t.summon("minecraft:hoglin", t.at(-2, 0, 0), '{Tags:["pz2"],PersistenceRequired:1b,TimeInOverworld:280,attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zombified_piglin]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zoglin]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=pz1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=pz2]"));
      t.check("the piglin becomes a zombified piglin", await t.until(async () => (await countEntities(t, "type=minecraft:zombified_piglin")) === 1, { timeout: 5000 }));
      t.check("the hoglin becomes a zoglin", await t.until(async () => (await countEntities(t, "type=minecraft:zoglin")) === 1, { timeout: 5000 }));
    },
  },

  "stray-conversion": {
    name: "Skeletons freezing",
    description: "A skeleton stuck in powder snow for 7 seconds becomes a stray.",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(2, 0, -1), t.at(4, 2, 1), "minecraft:glass");
      await t.fill(t.at(3, 0, 0), t.at(3, 1, 0), "minecraft:powder_snow");
      await t.summon("minecraft:skeleton", t.at(3, 0, 0), '{Tags:["st1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=st1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:stray]"));
      t.check("it becomes a stray", await t.until(async () => (await countEntities(t, "type=minecraft:stray")) === 1, { timeout: 25000, interval: 500 }));
    },
  },

  "lightning-conversions": {
    name: "Lightning conversions",
    description: "Lightning turns pigs into zombified piglins, villagers into witches and mooshrooms between red and brown.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:pig", t.at(3, 0, 0), '{Tags:["lc1"],NoAI:1b}');
      await t.summon("minecraft:villager", t.at(-3, 0, 0), '{Tags:["lc2"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zombified_piglin]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:witch]"));
      await t.cmd(`/summon minecraft:lightning_bolt ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5}`);
      await t.cmd(`/summon minecraft:lightning_bolt ${t.at(-3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5}`);
      t.check("the pig becomes a zombified piglin", await t.until(async () => (await countEntities(t, "type=minecraft:zombified_piglin")) === 1, { timeout: 3000 }));
      t.check("the villager becomes a witch", await t.until(async () => (await countEntities(t, "type=minecraft:witch")) === 1, { timeout: 3000 }));
      await t.fill(t.at(-4, 0, -1), t.at(4, 1, 1), "minecraft:air");
    },
  },

  "mob-equipment": {
    name: "Mob equipment",
    description: "Mobs show the equipment they hold and wear to clients (Set Equipment).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const equip = t.capture(bot, ["entity_equipment"]);
      const z = await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["eq1"],NoAI:1b,PersistenceRequired:1b,equipment:{mainhand:{id:"minecraft:iron_sword",count:1},head:{id:"minecraft:golden_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=eq1]"));
      t.check("the sword and helmet are sent", await t.until(() => equip.first("entity_equipment", d => d.entityId === z.id && d.equipments.length >= 2) || (z.equipment?.[0]?.name === "iron_sword" && z.equipment?.[5]?.name === "golden_helmet"), { timeout: 2000 }));
      equip.stop();
    },
  },

  "mob-pickup": {
    name: "Mobs picking up items",
    description: "Mobs that can pick up loot (CanPickUpLoot) take items lying near them and hold or wear them.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["pu1"],PersistenceRequired:1b,CanPickUpLoot:1b,attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pu1]"));
      await t.cmd(`/summon minecraft:item ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 0.2} ${t.center.z + 0.5} {Item:{id:"minecraft:iron_helmet",count:1}}`);
      t.check("the zombie puts on the helmet", await t.until(() => has(t, "/execute if items entity @e[tag=pu1,limit=1] armor.head minecraft:iron_helmet"), { timeout: 4000 }));
    },
  },

  "mob-loot": {
    name: "Mob loot",
    description: "Mobs killed by a player drop their loot table's items (cows drop beef and leather) and Looting raises the drops.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await t.summon("minecraft:cow", t.at(3, 0, 0), '{Tags:["ml1"],NoAI:1b}');
      await t.cmd(`/damage @e[tag=ml1,limit=1] 100 minecraft:player_attack by ${bot.username}`);
      t.check("a cow drops beef", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:beef"}}')) >= 1, { timeout: 3000 }));
    },
  },

  "mob-experience": {
    name: "Mob experience",
    description: "Mobs killed by a player drop experience (a zombie 5, plus more for its equipment); killed by other causes they drop none.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:experience_orb]"));
      await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["mx1"],NoAI:1b,PersistenceRequired:1b}');
      await t.cmd(`/damage @e[tag=mx1,limit=1] 100 minecraft:player_attack by ${bot.username}`);
      t.check("a zombie killed by a player drops experience", await t.until(async () => (await countEntities(t, "type=minecraft:experience_orb")) >= 1, { timeout: 3000 }));
      await t.cmd("/kill @e[type=minecraft:experience_orb]");
      await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["mx2"],NoAI:1b,PersistenceRequired:1b}');
      await t.cmd("/damage @e[tag=mx2,limit=1] 100 minecraft:generic");
      await t.sleep(1500);
      t.equal("one that just dies drops none", await countEntities(t, "type=minecraft:experience_orb"), 0);
    },
  },

  "mob-griefing": {
    name: "Mob griefing",
    description: "Endermen pick up blocks and creepers break them, unless mob_griefing is off.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await rule(t, "mob_griefing", "false", "true");
      await t.fill(t.at(1, -1, -2), t.at(5, -1, 2), "minecraft:dirt");
      await t.cmd(`/summon minecraft:creeper ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Fuse:0s,ignited:1b}`);
      await t.sleep(1000);
      t.check("with mob_griefing off a creeper breaks nothing", await t.isBlock(t.at(3, -1, 0), "minecraft:dirt"));
      await t.cmd("/gamerule mob_griefing true");
      await t.cmd(`/summon minecraft:creeper ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Fuse:0s,ignited:1b}`);
      t.check("with it on, it does", await t.until(async () => !(await t.isBlock(t.at(3, -1, 0), "minecraft:dirt")), { timeout: 2000 }));
      await t.fill(t.at(-1, -3, -4), t.at(7, -1, 4), "minecraft:stone");
    },
  },

  "villager-professions": {
    name: "Villager professions",
    description: "An unemployed villager near an unclaimed job site block takes it and the matching profession.",
    weight: 0.3,
    timeout: 90000,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(3, 0, 0), "minecraft:lectern");
      await t.summon("minecraft:villager", t.at(1, 0, 0), '{Tags:["vp1"],PersistenceRequired:1b,VillagerData:{profession:"minecraft:none",level:1,type:"minecraft:plains"}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=vp1]"));
      t.check("it becomes a librarian", await t.until(() => has(t, '/execute if entity @e[tag=vp1,nbt={VillagerData:{profession:"minecraft:librarian"}}]'), { timeout: 60000, interval: 1000 }));
    },
  },

  "trading": {
    name: "Trading",
    description: "Using a villager opens its trade menu (Merchant Offers); taking a trade costs the input and gives the villager experience.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const v = await t.summon("minecraft:villager", t.at(2, 0, 0), '{Tags:["tr1"],NoAI:1b,PersistenceRequired:1b,VillagerData:{profession:"minecraft:farmer",level:1,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:wheat",count:20},sell:{id:"minecraft:emerald",count:1},maxUses:16,xp:2}]}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tr1]"));
      await t.cmd("/item replace entity @s hotbar.1 with minecraft:wheat 20", { bot });
      const offers = t.capture(bot, ["trade_list", "open_window"]);
      await bot.lookAt(v.position.offset(0, 1.5, 0), true);
      bot.activateEntity(v);
      const list = await t.until(() => offers.first("trade_list"), { timeout: 2000 });
      t.check("the trade list arrives", !!list && list.trades?.length === 1, list?.trades?.length);
      const win = offers.first("open_window");
      if (!win) return;
      bot._client.write("select_trade", { slot: 0 });
      await t.sleep(300);
      await t.cmd("/item replace entity @s hotbar.1 with minecraft:wheat 20", { bot });
      await t.sleep(300);
      rawClick(bot, 2, 0, MODE.shift, win.windowId);
      t.check("the trade gives an emerald", await t.until(() => has(t, `/execute if items entity ${bot.username} container.* minecraft:emerald`), { timeout: 2000 }));
      t.check("and the villager gains experience", await t.until(() => has(t, "/execute if entity @e[tag=tr1,nbt={Xp:2}]"), { timeout: 2000 }));
      offers.stop();
    },
  },

  "iron-golem-building": {
    name: "Building iron golems",
    description: "Four iron blocks in a T with a carved pumpkin on top become an iron golem.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:iron_golem]"));
      await t.setblock(t.at(3, 0, 0), "minecraft:iron_block");
      await t.fill(t.at(3, 1, -1), t.at(3, 1, 1), "minecraft:iron_block");
      await t.setblock(t.at(3, 2, 0), "minecraft:carved_pumpkin");
      t.check("an iron golem appears", await t.until(async () => (await countEntities(t, "type=minecraft:iron_golem")) === 1, { timeout: 2000 }));
      t.check("and the blocks are used up", await t.isBlock(t.at(3, 1, 0), "minecraft:air"));
    },
  },

  "snow-golem-building": {
    name: "Building snow golems",
    description: "Two snow blocks with a carved pumpkin on top become a snow golem (and the blocks are used up).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const spawns = t.capture(bot, ["spawn_entity"]);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:snow_golem]"));
      await t.fill(t.at(3, 0, 0), t.at(3, 1, 0), "minecraft:snow_block");
      await t.cmd(`/setblock ${coords(t.at(3, 2, 0))} minecraft:carved_pumpkin`);
      t.check("a snow golem appears", await t.until(() => spawns.first("spawn_entity", d => d.type === data.entitiesByName.snow_golem.id), { timeout: 2000 }));
      t.check("and the blocks are used up", !(await t.isBlock(t.at(3, 0, 0), "minecraft:snow_block")) && !(await t.isBlock(t.at(3, 1, 0), "minecraft:snow_block")));
      spawns.stop();
    },
  },

  "wither-building": {
    name: "Summoning the Wither",
    description: "Four soul sand in a T with three wither skeleton skulls on top summon the Wither, with its boss bar.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const bars = t.capture(bot, ["boss_bar"]);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:wither]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:wither_skull]"));
      await t.setblock(t.at(4, 0, 0), "minecraft:soul_sand");
      await t.fill(t.at(4, 1, -1), t.at(4, 1, 1), "minecraft:soul_sand");
      await t.setblock(t.at(4, 2, -1), "minecraft:wither_skeleton_skull");
      await t.setblock(t.at(4, 2, 1), "minecraft:wither_skeleton_skull");
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:wither_skeleton_skull", { bot });
      await t.tp(bot, t.at(1, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(t.at(4, 1, 0).offset(0.5, 1, 0.5), true);
      placeRaw(bot, t.at(4, 1, 0), FACE.up);
      t.check("the Wither appears", await t.until(async () => (await countEntities(t, "type=minecraft:wither")) === 1, { timeout: 2000 }));
      t.check("with a boss bar", await t.until(() => bars.first("boss_bar"), { timeout: 3000 }));
      await t.cmd("/kill @e[type=minecraft:wither]");
      bars.stop();
    },
  },

  "raids": {
    name: "Raids",
    description: "A player whose Bad Omen turns to Raid Omen in a village starts a raid: a raid boss bar appears and raiders spawn in waves.",
    weight: 0.4,
    timeout: 150000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const bars = t.capture(bot, ["boss_bar"]);
      await t.setblock(t.at(3, 0, 0), "minecraft:white_bed[part=foot,facing=east]");
      await t.setblock(t.at(4, 0, 0), "minecraft:white_bed[part=head,facing=east]");
      await t.setblock(t.at(-3, 0, 0), "minecraft:bell[attachment=floor]");
      await t.summon("minecraft:villager", t.at(2, 0, 2), '{Tags:["rd1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[type=#minecraft:raiders]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=rd1]"));
      await t.sleep(30000);
      await t.cmd("/effect give @s minecraft:bad_omen 1 0", { bot });
      t.check("a raid boss bar appears", await t.until(() => bars.first("boss_bar"), { timeout: 60000, interval: 500 }));
      t.check("and raiders arrive", await t.until(async () => (await countEntities(t, "type=#minecraft:raiders", 100)) >= 1, { timeout: 40000, interval: 1000 }));
      bars.stop();
    },
  },

  "ender-dragon-fight": {
    name: "The Ender Dragon",
    description: "An ender dragon (a multipart entity) reaches clients and is hurt by players. Its boss bar belongs to the End fight, so one summoned elsewhere has none.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:ender_dragon]"));
      const dragon = await t.summon("minecraft:ender_dragon", t.at(0, 3, 6), '{Tags:["ed1"],NoAI:1b}', { timeout: 4000 });
      t.check("clients see the dragon", !!dragon);
      await t.cmd(`/damage @e[tag=ed1,limit=1] 10 minecraft:player_attack by ${bot.username}`);
      const h = lastNumber((await t.cmd("/data get entity @e[tag=ed1,limit=1] Health")).text);
      t.check("and is hurt by players", h < 200, h);
    },
  },

  "mob-cap": {
    name: "Mob cap",
    description: "Natural spawning stops once the monster cap (70, for one player) is full of monsters that could despawn, and resumes when they are gone.",
    weight: 0.4,
    timeout: 150000,
    async run(t) {
      const bot = await t.bot("A");
      await darkRoom(t, 9);
      await watchFrom(t, bot);
      const p = t.at(30, 0, 4);
      for (let i = 0; i < 80; i++) await t.cmd(`/summon minecraft:husk ${p.x + (i % 9) - 4 + 0.5} ${p.y} ${p.z + Math.floor(i / 9) + 0.5} {Tags:["cap"],NoAI:1b,Silent:1b}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=cap]"));
      t.onCleanup(() => t.cmd(`/kill @e[type=!minecraft:player,distance=..60,x=${t.center.x},y=${t.center.y},z=${t.center.z}]`));
      await spawningOn(t);
      const fresh = () => countEntities(t, "type=#minecraft:undead,tag=!cap", 9).then(async n => n + await countEntities(t, "type=minecraft:creeper", 9) + await countEntities(t, "type=minecraft:spider", 9) + await countEntities(t, "type=minecraft:enderman", 9));
      await t.sleep(30000);
      t.check("with the cap full, nothing spawns in the dark room", (await fresh()) === 0, await fresh());
      await t.cmd("/kill @e[tag=cap]");
      t.check("once they are gone, monsters spawn", await t.until(async () => (await fresh()) >= 1, { timeout: 70000, interval: 1000 }));
    },
  },

  "patrols": {
    name: "Patrols",
    description: "A patrol (a leader and its companions, Patrolling, with a patrol target) marches towards its target.",
    weight: 0.2,
    timeout: 100000,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      const goal = t.at(-7, 0, -6);
      const target = `patrol_target:[I;${goal.x},${goal.y},${goal.z}]`;
      t.onCleanup(() => t.cmd("/kill @e[tag=pt1]"));
      await t.summon("minecraft:pillager", t.at(8, 0, -5), `{Tags:["pt1"],PersistenceRequired:1b,Patrolling:1b,${target}}`);
      const pl = await t.summon("minecraft:pillager", t.at(7, 0, -6), `{Tags:["pt1"],PersistenceRequired:1b,Patrolling:1b,PatrolLeader:1b,${target}}`);
      const patrolling = async () => (await t.cmd(`/execute if entity @e[tag=pt1,nbt={PatrolLeader:1b,Patrolling:1b}]`)).has("commands.execute.conditional.pass");
      t.check("the leader is on patrol", await patrolling());
      const start = pl.position.distanceTo(goal);
      t.check("it marches towards its patrol target", await t.until(() => pl.position.distanceTo(goal) < start - 4, { timeout: 60000, interval: 500 }), pl.position.minus(t.center));
    },
  },

  "phantoms": {
    name: "Phantoms",
    description: "At night a phantom swoops at a survival player and bites; at daybreak it burns. (They spawn over players who have not slept for three days, which a test cannot wait for.)",
    weight: 0.3,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/effect give @s minecraft:resistance 120 1 true", { bot });
      await t.cmd("/effect give @s minecraft:regeneration 120 1 true", { bot });
      await t.cmd("/time set midnight");
      t.onCleanup(() => t.cmd("/time set noon"));
      let lowest = 20;
      const seen = () => { lowest = Math.min(lowest, bot.health); };
      bot.on("health", seen);
      t.onCleanup(() => bot.off("health", seen));
      const ph = await t.summon("minecraft:phantom", t.at(0, 8, 0), '{Tags:["ph1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ph1]"));
      t.check("it swoops and bites the player", await t.until(() => lowest < 20, { timeout: 60000 }), lowest);
      await t.cmd("/time set noon");
      const { flag } = require("../../lib/entity");
      t.check("by day it burns", await t.until(() => flag(ph, "onFire"), { timeout: 5000 }));
    },
  },

  "wandering-trader": {
    name: "Wandering trader",
    description: "A wandering trader offers trades and leaves when its despawn delay runs out.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const w = await t.summon("minecraft:wandering_trader", t.at(2, 0, 0), '{Tags:["wt1"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=wt1]"));
      const offers = t.capture(bot, ["trade_list"]);
      await bot.lookAt(w.position.offset(0, 1.5, 0), true);
      bot.activateEntity(w);
      const list = await offers.wait("trade_list", null, 3000);
      t.check("it has trades", !!list && list.trades?.length > 0, list?.trades?.length);
      offers.stop();
      if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
      await t.sleep(500);
      await t.cmd("/data merge entity @e[tag=wt1,limit=1] {DespawnDelay:40}");
      t.check("it leaves when its despawn delay runs out", await t.until(() => !bot.entities[w.id], { timeout: 8000 }));
    },
  },

  "restocking": {
    name: "Restocking",
    description: "A villager whose trades have sold out restocks them when it works at its job site.",
    weight: 0.3,
    timeout: 150000,
    async run(t) {
      await t.bot("A");
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.cmd("/time set 3000");
      t.onCleanup(() => t.cmd("/time set noon"));
      await t.setblock(t.at(2, 0, 0), "minecraft:composter");
      await t.summon("minecraft:villager", t.at(0, 0, 0), '{Tags:["rs1"],PersistenceRequired:1b,LastRestock:-100000L,RestocksToday:0,VillagerData:{profession:"minecraft:farmer",level:1,type:"minecraft:plains"},Xp:1,Offers:{Recipes:[{buy:{id:"minecraft:wheat",count:20},sell:{id:"minecraft:emerald",count:1},maxUses:16,uses:16,xp:2}]}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=rs1]"));
      t.check("its sold-out trade is restocked", await t.until(async () => (await t.cmd("/data get entity @e[tag=rs1,limit=1] Offers.Recipes[0].uses")).has("arguments.nbtpath.nothing_found") || has(t, "/execute if entity @e[tag=rs1,nbt={Offers:{Recipes:[{uses:0}]}}]"), { timeout: 120000, interval: 1000 }));
    },
  },

  "villager-breeding": {
    name: "Villager breeding",
    description: "Two well-fed villagers (bread in their inventories) with a free bed nearby (beyond the ones they claim) have a baby.",
    weight: 0.3,
    timeout: 150000,
    async run(t) {
      await t.bot("A");
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.cmd("/time set 11500");
      t.onCleanup(() => t.cmd("/time set noon"));
      for (const dz of [-2, 0, 2]) {
        await t.setblock(t.at(4, 0, dz), "minecraft:white_bed[part=foot,facing=east]");
        await t.setblock(t.at(5, 0, dz), "minecraft:white_bed[part=head,facing=east]");
      }
      for (const dz of [-1, 1]) await t.summon("minecraft:villager", t.at(0, 0, dz), '{Tags:["vb1"],PersistenceRequired:1b,Age:0,Inventory:[{id:"minecraft:bread",count:6}]}');
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:villager,distance=..30]", { bot: t.bots.get("A") }));
      t.check("a baby villager is born", await t.until(async () => (await countEntities(t, "type=minecraft:villager", 12)) > 2, { timeout: 120000, interval: 1000 }));
    },
  },
});
