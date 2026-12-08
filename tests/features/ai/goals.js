const { section } = require("../../lib/define");
const { countEntities, countBlocks, rule } = require("../../lib/world");
const { lastNumber } = require("../../lib/combat");
const { meta } = require("../../lib/entity");

const has = async (t, cmd) => (await t.cmd(cmd)).has("commands.execute.conditional.pass");

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

const dist = (a, b) => a.position.distanceTo(b.position);
const moved = (e, from) => e.position.distanceTo(from);

async function prey(t, suffix = "V") {
  const v = await t.bot(suffix, { gamemode: "survival" });
  await t.cmd("/effect give @s minecraft:resistance 300 4 true", { bot: v });
  await t.cmd("/effect give @s minecraft:regeneration 300 4 true", { bot: v });
  return v;
}

module.exports = section("ai", "goals", {
  "look-at-player": {
    name: "Looking at players",
    description: "LookAtPlayerGoal: an idle mob turns its head to watch a player standing near it (Rotate Head).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const heads = t.capture(bot, ["entity_head_rotation"]);
      const cow = await t.summon("minecraft:cow", t.at(3, 0, 0), '{Tags:["lk1"],Rotation:[0f,0f],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=lk1]"));
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      t.check("its head turns", await t.until(() => heads.of("entity_head_rotation").filter(d => d.entityId === cow.id).length >= 2, { timeout: 15000, interval: 250 }));
      heads.stop();
    },
  },

  "random-stroll": {
    name: "Wandering",
    description: "RandomStrollGoal: a mob left alone wanders about.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const pig = await t.summon("minecraft:pig", t.at(0, 0, 3), '{Tags:["rs1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=rs1]"));
      const from = pig.position.clone();
      t.check("it moves off within 30 s", await t.until(() => moved(pig, from) > 1, { timeout: 30000, interval: 250 }));
    },
  },

  "float": {
    name: "Floating",
    description: "FloatGoal: a land mob in deep water swims up and keeps its head above it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, -4, -2), t.at(5, -4, 2), "minecraft:stone");
      await t.fill(t.at(1, -3, -2), t.at(5, 1, 2), "minecraft:glass");
      await t.fill(t.at(2, -3, -1), t.at(4, 0, 1), "minecraft:water");
      const cow = await t.summon("minecraft:cow", t.at(3, -3, 0), '{Tags:["fl1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fl1]"));
      t.check("the cow rises to the surface", await t.until(() => cow.position.y > t.center.y - 0.9, { timeout: 6000 }), cow.position.y - t.center.y);
    },
  },

  "panic": {
    name: "Panicking",
    description: "PanicGoal: a hurt animal runs off at speed.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const chicken = await t.summon("minecraft:chicken", t.at(0, 0, 3), '{Tags:["pn1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pn1]"));
      const from = chicken.position.clone();
      await t.cmd(`/damage @e[tag=pn1,limit=1] 0.5 minecraft:player_attack by ${bot.username}`);
      t.check("it runs (over 2 blocks in 2 s)", await t.until(() => moved(chicken, from) > 2, { timeout: 2000 }), moved(chicken, from));
    },
  },

  "tempt": {
    name: "Tempting",
    description: "TemptGoal: an animal follows a player holding its food.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(-5, 0, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(3, 0, 0), '{Tags:["tm1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tm1]"));
      await holding(t, bot, "minecraft:wheat");
      t.check("the cow comes to the player", await t.until(() => dist(cow, bot.entity) < 3.5, { timeout: 10000 }), dist(cow, bot.entity));
    },
  },

  "follow-parent": {
    name: "Following parents",
    description: "FollowParentGoal: a baby animal stays close to an adult of its kind.",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const adult = await t.summon("minecraft:cow", t.at(-3, 0, 0), '{Tags:["fp1"],NoAI:1b}');
      const calf = await t.summon("minecraft:cow", t.at(4, 0, 0), '{Tags:["fp2"],Age:-24000}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fp1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=fp2]"));
      t.check("the calf goes to the adult", await t.until(() => dist(calf, adult) < 4, { timeout: 30000, interval: 500 }), dist(calf, adult));
    },
  },

  "avoid-entity": {
    name: "Avoiding",
    description: "AvoidEntityGoal: creepers keep away from cats.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const creeper = await t.summon("minecraft:creeper", t.at(1, 0, 0), '{Tags:["av1"],PersistenceRequired:1b}');
      await t.summon("minecraft:cat", t.at(-1, 0, 0), '{Tags:["av2"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=av1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=av2]"));
      t.check("the creeper backs away from the cat", await t.until(() => creeper.position.x > t.at(4, 0, 0).x, { timeout: 6000 }), creeper.position.x - t.center.x);
    },
  },

  "melee-attack": {
    name: "Melee attacks",
    description: "MeleeAttackGoal with NearestAttackableTargetGoal: a zombie goes for a survival player and hits them.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      const v = await t.bot("V", { gamemode: "survival" });
      await t.tp(v, t.at(-4, 0, 0).offset(0.5, 0, 0.5));
      await t.cmd("/gamerule natural_health_regeneration false");
      t.onCleanup(() => t.cmd("/gamerule natural_health_regeneration true"));
      await t.summon("minecraft:zombie", t.at(4, 0, 0), '{Tags:["ma1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ma1]"));
      t.check("it reaches the player and hits them", await t.until(() => v.health < 20, { timeout: 15000 }), v.health);
    },
  },

  "target-other-mobs": {
    name: "Targeting other mobs",
    description: "NearestAttackableTargetGoal: zombies hunt villagers, and iron golems hunt monsters.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.summon("minecraft:villager", t.at(-4, 0, 0), '{Tags:["tg1"],NoAI:1b,attributes:[{id:"minecraft:max_health",base:1000.0}],Health:1000f}');
      const z = await t.summon("minecraft:zombie", t.at(4, 0, 0), '{Tags:["tg2"],PersistenceRequired:1b,equipment:{head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=tg1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=tg2]"));
      t.check("the zombie heads for the villager", await t.until(() => z.position.x < t.at(0, 0, 0).x, { timeout: 10000 }), z.position.x - t.center.x);
    },
  },

  "hurt-by-target": {
    name: "Retaliating",
    description: "HurtByTargetGoal: a zombified piglin hit by a player becomes angry at them, and so do others nearby.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.summon("minecraft:zombified_piglin", t.at(4, 0, 0), '{Tags:["hb1"],PersistenceRequired:1b}');
      await t.summon("minecraft:zombified_piglin", t.at(4, 0, 4), '{Tags:["hb2"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=hb1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=hb2]"));
      await t.cmd(`/damage @e[tag=hb1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
      t.check("the one hit gets angry", await t.until(() => has(t, "/execute if entity @e[tag=hb1,nbt=!{anger_end_time:0L}] if data entity @e[tag=hb1,limit=1] angry_at"), { timeout: 3000 }));
      t.check("and so does its neighbour", await t.until(() => has(t, "/execute if data entity @e[tag=hb2,limit=1] angry_at"), { timeout: 3000 }));
    },
  },

  "ranged-bow-attack": {
    name: "Skeletons shooting",
    description: "RangedBowAttackGoal: a skeleton draws and shoots arrows at a survival player.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const v = await prey(t);
      await t.tp(v, t.at(-6, 0, 0).offset(0.5, 0, 0.5));
      await t.summon("minecraft:skeleton", t.at(6, 0, 0), '{Tags:["sk1"],PersistenceRequired:1b,equipment:{mainhand:{id:"minecraft:bow",count:1},head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sk1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:arrow]"));
      t.check("an arrow is fired", await t.until(() => Object.values(bot.entities).some(e => e.name === "arrow"), { timeout: 10000 }));
    },
  },

  "ranged-crossbow-attack": {
    name: "Pillagers shooting",
    description: "RangedCrossbowAttackGoal: a pillager charges its crossbow and fires at a survival player.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const v = await prey(t);
      await t.tp(v, t.at(-6, 0, 0).offset(0.5, 0, 0.5));
      await t.summon("minecraft:pillager", t.at(6, 0, 0), '{Tags:["pl1"],PersistenceRequired:1b,equipment:{mainhand:{id:"minecraft:crossbow",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pl1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:arrow]"));
      t.check("a bolt is fired", await t.until(() => Object.values(bot.entities).some(e => e.name === "arrow"), { timeout: 12000 }));
    },
  },

  "ranged-attack": {
    name: "Snow golems and witches",
    description: "RangedAttackGoal: snow golems throw snowballs at monsters; witches throw potions at players.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.summon("minecraft:snow_golem", t.at(-4, 0, 0), '{Tags:["ra1"],Pumpkin:0b}');
      await t.summon("minecraft:zombie", t.at(4, 0, 0), '{Tags:["ra2"],PersistenceRequired:1b,NoAI:1b,attributes:[{id:"minecraft:max_health",base:1000.0}],Health:1000f,equipment:{head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ra1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=ra2]"));
      t.check("the snow golem throws snowballs", await t.until(() => Object.values(bot.entities).some(e => e.name === "snowball"), { timeout: 8000 }));
      await t.cmd("/kill @e[tag=ra1]");
      await t.cmd("/kill @e[tag=ra2]");
      const v = await prey(t);
      await t.tp(v, t.at(-4, 0, 0).offset(0.5, 0, 0.5));
      await t.summon("minecraft:witch", t.at(4, 0, 0), '{Tags:["ra3"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ra3]"));
      t.check("the witch throws a potion", await t.until(() => Object.values(bot.entities).some(e => e.name === "splash_potion" || e.name === "lingering_potion"), { timeout: 10000 }));
    },
  },

  "swell": {
    name: "Creepers swelling",
    description: "SwellGoal: a creeper close to a survival player swells (its swell state goes to 1).",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const v = await prey(t);
      await t.tp(v, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await t.tp(bot, t.at(-8, 0, 8));
      const c = await t.summon("minecraft:creeper", t.at(2, 0, 0), '{Tags:["sw1"],PersistenceRequired:1b,Fuse:600s}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sw1]"));
      t.check("it swells", await t.until(() => meta(c, "swell_dir") === 1 || meta(c, "state") === 1, { timeout: 5000 }), c.metadata);
    },
  },

  "eat-block": {
    name: "Sheep grazing",
    description: "EatBlockGoal: a sheep eats grass (the block turns to dirt), with Entity Event 10.",
    weight: 0.2,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      await t.fill(t.at(1, -1, -1), t.at(5, -1, 1), "minecraft:grass_block");
      const events = t.capture(bot, ["entity_status"]);
      const sheep = await t.summon("minecraft:sheep", t.at(3, 0, 0), '{Tags:["eb1"],Sheared:1b,Age:-24000,attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=eb1]"));
      t.check("it eats (entity event 10)", await t.until(() => events.first("entity_status", d => d.entityId === sheep.id && d.entityStatus === 10), { timeout: 60000, interval: 500 }));
      t.check("and the grass becomes dirt", await t.until(async () => (await countBlocks(t, t.at(1, -1, -1), t.at(5, -1, 1), "minecraft:dirt")) > 0, { timeout: 8000, interval: 300 }));
      events.stop();
    },
  },

  "remove-block": {
    name: "Zombies trampling eggs",
    description: "RemoveBlockGoal: a zombie on a turtle egg tramples it (breaking it after a few seconds).",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-1, -1, 0), "minecraft:sand");
      await t.setblock(t.at(-1, 0, 0), "minecraft:turtle_egg[eggs=1]");
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.summon("minecraft:zombie", t.at(-1, 0.5, 0), '{Tags:["rb1"],PersistenceRequired:1b,equipment:{head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=rb1]"));
      t.check("the egg is trampled", await t.until(async () => !(await t.isBlock(t.at(-1, 0, 0), "minecraft:turtle_egg")), { timeout: 40000, interval: 500 }));
    },
  },

  "break-door": {
    name: "Zombies breaking doors",
    description: "BreakDoorGoal: on Hard, a zombie breaks down a wooden door between it and its target.",
    weight: 0.2,
    timeout: 170000,
    async run(t) {
      await t.bot("A");
      await t.cmd("/difficulty hard");
      t.onCleanup(() => t.cmd("/difficulty normal"));
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.fill(t.at(0, 0, -12), t.at(0, 5, 12), "minecraft:stone");
      await t.setblock(t.at(0, 0, 0), "minecraft:oak_door[half=lower,facing=east]");
      await t.setblock(t.at(0, 1, 0), "minecraft:oak_door[half=upper,facing=east]");
      await t.summon("minecraft:villager", t.at(-3, 0, 0), '{Tags:["bd1"],NoAI:1b,attributes:[{id:"minecraft:max_health",base:1000.0}],Health:1000f}');
      await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["bd2"],PersistenceRequired:1b,CanBreakDoors:1b,equipment:{head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bd1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=bd2]"));
      t.check("the door is broken", await t.until(async () => !(await t.isBlock(t.at(0, 0, 0), "minecraft:oak_door")), { timeout: 140000, interval: 500 }));
    },
  },

  "beg": {
    name: "Wolves begging",
    description: "BegGoal: a tamed wolf tilts its head at a player holding a bone (its interested flag).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const wolf = await t.summon("minecraft:wolf", t.at(2, 0, 0), '{Tags:["bg1"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bg1]"));
      await holding(t, bot, "minecraft:bone");
      await bot.lookAt(wolf.position.offset(0, 0.5, 0), true);
      t.check("it begs", await t.until(() => meta(wolf, "interested") === true, { timeout: 8000 }), wolf.metadata);
    },
  },

  "follow-owner": {
    name: "Following owners",
    description: "FollowOwnerGoal: a tamed wolf follows its owner, teleporting to them from 12 blocks away.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:wolf ${t.at(-8, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["fo1"]}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=fo1]"));
      await t.cmd(`/data modify entity @e[tag=fo1,limit=1] Owner set from entity ${bot.username} UUID`);
      await t.tp(bot, t.at(8, 0, 0).offset(0.5, 0, 0.5));
      const wolf = await t.until(() => Object.values(bot.entities).find(e => e.name === "wolf"), { timeout: 2000 });
      t.check("the wolf comes to its owner", await t.until(() => dist(wolf, bot.entity) < 5, { timeout: 8000 }), wolf && dist(wolf, bot.entity));
    },
  },

  "owner-hurt-target": {
    name: "Defending owners",
    description: "OwnerHurtTargetGoal: a tamed wolf attacks what its owner hits.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:wolf ${t.at(-2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["oh1"]}`);
      await t.cmd(`/data modify entity @e[tag=oh1,limit=1] Owner set from entity ${bot.username} UUID`);
      const pig = await t.summon("minecraft:pig", t.at(2, 0, 0), '{Tags:["oh2"],NoAI:1b,attributes:[{id:"minecraft:max_health",base:100.0}],Health:100f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=oh1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=oh2]"));
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(pig.position.offset(0, 0.5, 0), true);
      bot.attack(pig);
      t.check("the wolf bites the pig", await t.until(async () => lastNumber((await t.cmd("/data get entity @e[tag=oh2,limit=1] Health")).text) < 95, { timeout: 8000 }));
    },
  },

  "sit-when-ordered": {
    name: "Sitting on command",
    description: "SitWhenOrderedToGoal: using a tamed wolf makes it sit (and stay); using it again stands it up.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:wolf ${t.at(2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["so1"]}`);
      await t.cmd(`/data modify entity @e[tag=so1,limit=1] Owner set from entity ${bot.username} UUID`);
      t.onCleanup(() => t.cmd("/kill @e[tag=so1]"));
      const wolf = await t.until(() => Object.values(bot.entities).find(e => e.name === "wolf"), { timeout: 2000 });
      await holding(t, bot, "minecraft:air");
      await bot.lookAt(wolf.position.offset(0, 0.4, 0), true);
      bot.activateEntity(wolf);
      t.check("it sits", await t.until(() => has(t, "/execute if entity @e[tag=so1,nbt={Sitting:1b}]"), { timeout: 2000 }));
    },
  },

  "sun-burning": {
    name: "Burning in daylight",
    description: "Zombies and skeletons under open sky in daylight catch fire; a helmet protects them.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.cmd("/time set noon");
      await t.cmd("/weather clear");
      await t.summon("minecraft:zombie", t.at(3, 0, 0), '{Tags:["sb1"],PersistenceRequired:1b,NoAI:1b}');
      await t.summon("minecraft:zombie", t.at(-3, 0, 0), '{Tags:["sb2"],PersistenceRequired:1b,NoAI:1b,equipment:{head:{id:"minecraft:leather_helmet",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sb1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=sb2]"));
      t.check("the bare-headed zombie burns", await t.until(() => has(t, "/execute if entity @e[tag=sb1,nbt=!{Fire:-1s}] unless entity @e[tag=sb1,nbt={Fire:0s}]"), { timeout: 5000 }));
      t.check("the helmeted one does not", !(await has(t, "/execute if entity @e[tag=sb2,nbt=!{Fire:-1s}] unless entity @e[tag=sb2,nbt={Fire:0s}]")));
    },
  },

  "breath-air": {
    name: "Dolphins surfacing",
    description: "Dolphins (and other air-breathing swimmers) surface for air when it runs low.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, -5, -3), t.at(7, -5, 3), "minecraft:stone");
      await t.fill(t.at(1, -4, -3), t.at(7, 1, 3), "minecraft:glass");
      await t.fill(t.at(2, -4, -2), t.at(6, 0, 2), "minecraft:water");
      const d = await t.summon("minecraft:dolphin", t.at(4, -4, 0), '{Tags:["ba1"],Air:10}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ba1]"));
      t.check("it swims up for air", await t.until(() => d.position.y > t.center.y - 1.5, { timeout: 8000 }), d.position.y - t.center.y);
    },
  },

  "land-on-shoulder": {
    name: "Parrots on shoulders",
    description: "LandOnOwnersShoulderGoal: a tamed parrot lands on its owner's shoulder (shown in the player's data).",
    weight: 0.1,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:parrot ${t.at(1, 1, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5} {Tags:["ls1"]}`);
      await t.cmd(`/data modify entity @e[tag=ls1,limit=1] Owner set from entity ${bot.username} UUID`);
      t.onCleanup(() => t.cmd("/kill @e[tag=ls1]"));
      t.check("it lands on the player's shoulder", await t.until(() => has(t, `/execute if data entity ${bot.username} ShoulderEntityLeft.id`) || has(t, `/execute if data entity ${bot.username} ShoulderEntityRight.id`), { timeout: 40000, interval: 500 }));
    },
  },

  "defend-village": {
    name: "Iron golems defending",
    description: "Iron golems attack monsters near them (DefendVillageTargetGoal and NearestAttackableTargetGoal), flinging them up.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:iron_golem", t.at(-2, 0, 0), '{Tags:["dv1"]}');
      await t.summon("minecraft:zombie", t.at(2, 0, 0), '{Tags:["dv2"],PersistenceRequired:1b,NoAI:1b,attributes:[{id:"minecraft:max_health",base:200.0}],Health:200f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=dv1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=dv2]"));
      t.check("the golem hits the zombie", await t.until(async () => lastNumber((await t.cmd("/data get entity @e[tag=dv2,limit=1] Health")).text) < 200, { timeout: 8000 }));
    },
  },

  "cat-sit-on-block": {
    name: "Cats sitting on chests",
    description: "CatSitOnBlockGoal: a tamed cat sits on a nearby chest, which then cannot be opened.",
    weight: 0.1,
    timeout: 150000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(1, 0, 0), "minecraft:chest");
      await t.tp(bot, t.at(-4, 0, 5).offset(0.5, 0, 0.5));
      await t.cmd(`/summon minecraft:cat ${t.at(-1, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["cs1"]}`);
      await t.cmd(`/data modify entity @e[tag=cs1,limit=1] Owner set from entity ${bot.username} UUID`);
      t.onCleanup(() => t.cmd("/kill @e[tag=cs1]"));
      const cat = await t.until(() => Object.values(bot.entities).find(e => e.name === "cat"), { timeout: 2000 });
      t.check("it ends up on the chest", await t.until(() => cat.position.distanceTo(t.at(1, 1, 0).offset(0.5, -0.1, 0.5)) < 0.8, { timeout: 120000, interval: 500 }), cat.position.minus(t.center));
    },
  },

  "llama-caravan": {
    name: "Llama caravans",
    description: "LlamaFollowCaravanGoal: a llama led on a lead is followed by other llamas nearby in a line.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const lead = await t.summon("minecraft:llama", t.at(1, 0, 0), '{Tags:["lc1"],Tame:1b}');
      const other = await t.summon("minecraft:llama", t.at(1, 0, 4), '{Tags:["lc2"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=lc1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=lc2]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:leash_knot]"));
      await holding(t, bot, "minecraft:lead");
      await bot.lookAt(lead.position.offset(0, 1, 0), true);
      bot.activateEntity(lead);
      await t.sleep(300);
      await t.tp(bot, t.at(-8, 0, 0).offset(0.5, 0, 0.5));
      t.check("the second llama follows on", await t.until(() => other.position.x < t.at(-1, 0, 0).x, { timeout: 10000 }), other.position.minus(t.center));
    },
  },
});
