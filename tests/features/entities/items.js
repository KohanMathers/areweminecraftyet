const { section } = require("../../lib/define");
const { countEntities, coords } = require("../../lib/world");
const { lastNumber, hp } = require("../../lib/combat");
const { VERSION } = require("../../lib/harness");
const data = require("minecraft-data")(VERSION);

const item = (t, pos, id, count = 1, extra = "") =>
  t.cmd(`/summon minecraft:item ${pos.x + 0.5} ${pos.y + 0.1} ${pos.z + 0.5} {Item:{id:"${id}",count:${count}}${extra ? "," + extra : ""}}`);

module.exports = section("entities", "items", {
  "item-pickup": {
    name: "Picking up items",
    description: "A survival player walking over an item entity picks it up (Take Item Entity), after its pickup delay.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const takes = t.capture(bot, ["collect"]);
      await item(t, t.at(1, 0, 0), "minecraft:emerald", 3, "PickupDelay:0");
      await t.tp(bot, t.at(1, 0, 0).offset(0.5, 0, 0.5));
      t.check("the item goes into the inventory", await t.until(async () => (await t.cmd("/clear @s minecraft:emerald 0", { bot })).text.match(/\b3\b/), { timeout: 3000 }));
      t.check("with the pickup animation (Take Item Entity)", !!takes.first("collect"));
      takes.stop();
    },
  },

  "item-pickup-delay": {
    name: "Pickup delay",
    description: "An item with a pickup delay cannot be picked up until it runs out (dropped items wait 2 seconds).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(1, 0, 0).offset(0.5, 0, 0.5));
      await item(t, t.at(1, 0, 0), "minecraft:emerald", 1, "PickupDelay:60");
      await t.sleep(1500);
      t.check("not before the delay", !(await t.cmd("/clear @s minecraft:emerald 0", { bot })).text.match(/\b1\b/));
      t.check("but after it", await t.until(async () => (await t.cmd("/clear @s minecraft:emerald 0", { bot })).text.match(/\b1\b/), { timeout: 4000 }));
    },
  },

  "item-merging": {
    name: "Item merging",
    description: "Item entities of the same kind lying close together merge into one stack.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      for (let i = 0; i < 4; i++) await item(t, t.at(2, 0, 0), "minecraft:cobblestone", 5, "PickupDelay:6000");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      t.check("four drops become one", await t.until(async () => (await countEntities(t, "type=minecraft:item")) === 1, { timeout: 4000 }));
      t.check("of 20", (await t.cmd("/execute if entity @e[type=minecraft:item,nbt={Item:{count:20}}]")).has("commands.execute.conditional.pass"));
    },
  },

  "item-despawn": {
    name: "Item despawning",
    description: "Item entities despawn after 5 minutes (6000 ticks of age).",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await item(t, t.at(2, 0, 0), "minecraft:dirt", 1, "Age:5980s,PickupDelay:32767");
      t.check("an item aged 5980 ticks is gone a few seconds later", await t.until(async () => (await countEntities(t, "type=minecraft:item")) === 0, { timeout: 4000 }));
      await item(t, t.at(2, 0, 0), "minecraft:dirt", 1, "Age:-32768s,PickupDelay:32767");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await t.sleep(1500);
      t.equal("an item with age -32768 never despawns", await countEntities(t, "type=minecraft:item"), 1);
    },
  },

  "item-hazards": {
    name: "Items in lava and cactus",
    description: "Items burn up in lava and fire and are destroyed by cactus; netherite items float on lava unharmed.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, -2, -1), t.at(3, -2, 1), "minecraft:stone");
      await t.setblock(t.at(2, -1, 0), "minecraft:lava");
      await item(t, t.at(2, 1, 0), "minecraft:oak_planks", 1, "PickupDelay:32767");
      await item(t, t.at(2, 1, 0), "minecraft:netherite_ingot", 1, "PickupDelay:32767");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      t.check("planks burn up in lava", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:oak_planks"}}')) === 0, { timeout: 4000 }));
      await t.sleep(1000);
      t.equal("netherite survives", await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:netherite_ingot"}}'), 1);
    },
  },

  "experience-orbs": {
    name: "Experience orbs",
    description: "Experience orbs drift to a nearby player and are absorbed, adding to their experience (Set Experience).",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/kill @e[type=minecraft:experience_orb,distance=..64]", { bot });
      await t.sleep(300);
      await t.sleep(300);
      const before = bot.experience.points;
      await t.cmd(`/summon minecraft:experience_orb ${t.at(2, 0, 0).x + 0.5} ${t.center.y + 0.2} ${t.center.z + 0.5} {Value:7s}`);
      t.check("the player gains 7 points", await t.until(() => bot.experience.points - before === 7, { timeout: 4000 }), { before, now: bot.experience.points });
    },
  },

  "experience-orb-merging": {
    name: "Experience orb merging",
    description: "Experience orbs of the same value close together merge (their count goes up), checked between orbs whose entity ids differ by a multiple of 40.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      for (let i = 0; i < 45; i++) await t.cmd(`/summon minecraft:experience_orb ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 0.1} ${t.center.z + 0.5} {Value:3s}`);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:experience_orb]"));
      t.check("45 orbs merge into fewer", await t.until(async () => (await countEntities(t, "type=minecraft:experience_orb")) < 45, { timeout: 5000 }));
    },
  },

  "primed-tnt": {
    name: "Primed TNT",
    description: "Primed TNT counts its fuse down (80 ticks by default) and then explodes.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      const blasts = t.capture(bot, ["explosion"]);
      await t.cmd(`/summon minecraft:tnt ${t.at(4, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {fuse:40s}`);
      const start = Date.now();
      t.check("it explodes", await t.until(() => blasts.first("explosion"), { timeout: 5000 }));
      const s = (Date.now() - start) / 1000;
      t.check("after its 40-tick fuse (about 2 s)", s > 1.6 && s < 2.8, s);
      blasts.stop();
      await t.fill(t.at(1, -2, -3), t.at(7, -1, 3), "minecraft:stone");
    },
  },

  "ender-pearls": {
    name: "Ender pearls",
    description: "A thrown ender pearl teleports its thrower to where it lands and deals them 5 fall damage.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/gamerule natural_health_regeneration false");
      t.onCleanup(() => t.cmd("/gamerule natural_health_regeneration true"));
      await t.tp(bot, t.at(-6, 0, 0).offset(0.5, 0, 0.5), -90, -20);
      await t.hold(bot, "minecraft:ender_pearl");
      await bot.lookAt(t.at(-1, -1, 0).offset(0.5, 1, 0.5), true);
      await t.sleep(300);
      const from = bot.entity.position.x;
      bot.activateItem();
      t.check("the thrower is teleported to where it lands", await t.until(() => bot.entity.position.x > from + 2, { timeout: 4000 }), bot.entity.position.minus(t.center));
      t.check("and takes 5 damage", await t.until(() => Math.abs(bot.health - 15) < 0.01, { timeout: 2000 }), bot.health);
    },
  },

  "fireworks": {
    name: "Fireworks",
    description: "A firework rocket flies up and explodes (Entity Event) after its flight time, hurting entities near a starred explosion.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const events = t.capture(bot, ["entity_status", "spawn_entity"]);
      await t.cmd(`/summon minecraft:firework_rocket ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 0.1} ${t.center.z + 0.5} {LifeTime:15,FireworksItem:{id:"minecraft:firework_rocket",count:1,components:{"minecraft:fireworks":{flight_duration:1,explosions:[{shape:"ball",colors:[I;16711680]}]}}}}`);
      const spawned = await t.until(() => events.first("spawn_entity", d => d.type === data.entitiesByName.firework_rocket.id), { timeout: 2000 });
      t.check("the rocket spawns", !!spawned);
      t.check("and explodes (entity event 17)", await t.until(() => events.first("entity_status", d => d.entityId === spawned?.entityId && d.entityStatus === 17), { timeout: 3000 }));
      events.stop();
    },
  },

  "splash-potions": {
    name: "Splash potions",
    description: "A splash potion breaks on impact (Level Event 2002) and applies its effect to entities in range.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.summon("minecraft:pig", t.at(3, 0, 0), '{NoAI:1b,Tags:["spl1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=spl1]"));
      const events = t.capture(bot, ["world_event"]);
      await t.cmd(`/summon minecraft:splash_potion ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 2} ${t.center.z + 0.5} {Item:{id:"minecraft:splash_potion",count:1,components:{"minecraft:potion_contents":{potion:"minecraft:slowness"}}}}`);
      t.check("it breaks (Level Event 2002)", await t.until(() => events.first("world_event", d => d.effectId === 2002), { timeout: 3000 }));
      t.check("and the pig is slowed", await t.until(async () => (await t.cmd('/execute if entity @e[tag=spl1,nbt={active_effects:[{id:"minecraft:slowness"}]}]')).has("commands.execute.conditional.pass"), { timeout: 2000 }));
      events.stop();
    },
  },

  "lingering-potions": {
    name: "Lingering potions",
    description: "A lingering potion leaves an area effect cloud that applies its effect to entities standing in it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:pig", t.at(3, 0, 0), '{NoAI:1b,Tags:["lng1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=lng1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:area_effect_cloud]"));
      await t.cmd(`/summon minecraft:lingering_potion ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 2} ${t.center.z + 0.5} {Item:{id:"minecraft:lingering_potion",count:1,components:{"minecraft:potion_contents":{potion:"minecraft:slowness"}}}}`);
      t.check("an area effect cloud appears", await t.until(async () => (await countEntities(t, "type=minecraft:area_effect_cloud")) >= 1, { timeout: 3000 }));
      t.check("and slows the pig in it", await t.until(async () => (await t.cmd('/execute if entity @e[tag=lng1,nbt={active_effects:[{id:"minecraft:slowness"}]}]')).has("commands.execute.conditional.pass"), { timeout: 4000 }));
    },
  },

  "experience-bottles": {
    name: "Bottles o' enchanting",
    description: "A bottle o' enchanting breaks into experience orbs worth 3 to 11 points.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.cmd(`/summon minecraft:experience_bottle ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5}`);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:experience_orb]"));
      t.check("experience orbs appear", await t.until(async () => (await countEntities(t, "type=minecraft:experience_orb")) >= 1, { timeout: 3000 }));
    },
  },

  "fireballs": {
    name: "Fireballs",
    description: "A ghast fireball explodes on impact; a small (blaze) fireball sets what it hits on fire.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      const blasts = t.capture(bot, ["explosion"]);
      await t.cmd(`/summon minecraft:fireball ${t.at(0, 2, 0).x + 0.5} ${t.center.y + 2} ${t.center.z + 0.5} {Motion:[0.0,-1.0,0.0],ExplosionPower:1b}`);
      t.check("a large fireball explodes on impact", await t.until(() => blasts.first("explosion"), { timeout: 4000 }));
      blasts.stop();
      await t.fill(t.at(-3, -2, -3), t.at(3, -1, 3), "minecraft:stone");
      await t.summon("minecraft:pig", t.at(3, 0, 0), '{NoAI:1b,Tags:["fb1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fb1]"));
      await t.cmd(`/summon minecraft:small_fireball ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 3} ${t.center.z + 0.5} {Motion:[0.0,-1.0,0.0]}`);
      t.check("a small fireball sets the pig alight", await t.until(async () => (await t.cmd("/execute if entity @e[tag=fb1,nbt=!{Fire:-1s}]")).has("commands.execute.conditional.pass") && !(await t.cmd("/execute if entity @e[tag=fb1,nbt={Fire:0s}]")).has("commands.execute.conditional.pass"), { timeout: 3000 }));
    },
  },

  "snowballs-eggs": {
    name: "Snowballs and eggs",
    description: "Thrown snowballs fly and hit (3 damage to a blaze); thrown eggs fly and break on landing.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-2, 0, 0).offset(0.5, 0, 0.5));
      const blaze = await t.summon("minecraft:blaze", t.at(2, 0, 0), '{Tags:["sb1"],NoAI:1b,Silent:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sb1]"));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:snowball 16", { bot });
      await t.sleep(300);
      await bot.lookAt(blaze.position.offset(0, 1, 0), true);
      bot.activateItem();
      t.check("the snowball hits the blaze for 3", await t.until(async () => (await hp(t, "@e[tag=sb1,limit=1]")) === 17, { timeout: 3000 }), await hp(t, "@e[tag=sb1,limit=1]"));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:egg 16", { bot });
      await t.sleep(300);
      await bot.lookAt(t.at(-2, -1, 3).offset(0.5, 1, 0.5), true);
      bot.activateItem();
      const egg = await t.until(() => Object.values(bot.entities).find(e => e.name === "egg"), { timeout: 2000 });
      t.check("the egg is thrown", !!egg);
      t.check("and breaks where it lands", !!egg && await t.until(() => !bot.entities[egg.id], { timeout: 3000 }));
      await t.cmd("/kill @e[type=minecraft:chicken,distance=..20]", { bot });
    },
  },
});
