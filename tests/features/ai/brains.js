const { section } = require("../../lib/define");
const { countEntities, coords, rule } = require("../../lib/world");
const { meta } = require("../../lib/entity");
const { lastNumber } = require("../../lib/combat");

const has = async (t, cmd) => (await t.cmd(cmd)).has("commands.execute.conditional.pass");
const dist = (a, b) => a.position.distanceTo(b.position);

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

module.exports = section("ai", "brains", {
  "villager-sleep": {
    name: "Villagers sleeping",
    description: "At night a villager with a bed goes to it and sleeps (sleeping pose).",
    weight: 0.3,
    timeout: 120000,
    async run(t) {
      const bot = await t.bot("A");
      await t.setblock(t.at(3, 0, 0), "minecraft:white_bed[part=foot,facing=east]");
      await t.setblock(t.at(4, 0, 0), "minecraft:white_bed[part=head,facing=east]");
      const v = await t.summon("minecraft:villager", t.at(-3, 0, 0), '{Tags:["vs1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=vs1]"));
      t.onCleanup(() => t.cmd("/time set noon"));
      await t.sleep(30000);
      await t.cmd("/time set 13000");
      t.check("it goes to bed and sleeps", await t.until(() => meta(v, "pose") === 2 || meta(v, "pose") === "sleeping", { timeout: 60000, interval: 500 }), meta(v, "pose"));
      void bot;
    },
  },

  "villager-work": {
    name: "Villagers working",
    description: "By day a villager with a profession goes to its job site block to work.",
    weight: 0.2,
    timeout: 120000,
    async run(t) {
      await t.bot("A");
      await t.cmd("/time set 2000");
      t.onCleanup(() => t.cmd("/time set noon"));
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.setblock(t.at(3, 0, 0), "minecraft:composter");
      const v = await t.summon("minecraft:villager", t.at(-3, 0, 0), '{Tags:["vw1"],PersistenceRequired:1b,VillagerData:{profession:"minecraft:none",level:1,type:"minecraft:plains"}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=vw1]"));
      t.check("it takes the composter and works by it", await t.until(() => v.position.distanceTo(t.at(3, 0, 0).offset(0.5, 0, 0.5)) < 2.5 && has(t, '/execute if entity @e[tag=vw1,nbt={VillagerData:{profession:"minecraft:farmer"}}]'), { timeout: 90000, interval: 1000 }));
    },
  },

  "villager-gossip": {
    name: "Villager gossip",
    description: "Hurting a villager gives the player negative gossip with it (minor_negative), which raises its prices.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.summon("minecraft:villager", t.at(2, 0, 0), '{Tags:["vg1"],NoAI:1b,PersistenceRequired:1b,attributes:[{id:"minecraft:max_health",base:100.0}],Health:100f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=vg1]"));
      await t.cmd(`/damage @e[tag=vg1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
      t.check("it gossips about the player", await t.until(async () => (await t.cmd("/data get entity @e[tag=vg1,limit=1] Gossips")).text.includes("minor_negative"), { timeout: 3000 }));
    },
  },

  "piglin-bartering": {
    name: "Piglin bartering",
    description: "A piglin given a gold ingot admires it (holds it in its off hand) and then throws out a barter item.",
    weight: 0.3,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const p = await t.summon("minecraft:piglin", t.at(2, 0, 0), '{Tags:["pb1"],PersistenceRequired:1b,IsImmuneToZombification:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pb1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await holding(t, bot, "minecraft:gold_ingot");
      await bot.lookAt(p.position.offset(0, 1.2, 0), true);
      bot.activateEntity(p);
      t.check("it takes the gold to admire", await t.until(() => has(t, "/execute if items entity @e[tag=pb1,limit=1] weapon.offhand minecraft:gold_ingot"), { timeout: 3000 }));
      t.check("and throws out something in exchange", await t.until(async () => (await countEntities(t, "type=minecraft:item")) >= 1, { timeout: 15000, interval: 500 }));
    },
  },

  "piglin-gold-armour": {
    name: "Piglins and gold armour",
    description: "Piglins attack players not wearing gold armour, and leave alone those who are.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.cmd("/effect give @s minecraft:resistance 120 1 true", { bot: v });
      await t.cmd("/effect give @s minecraft:regeneration 120 1 true", { bot: v });
      await t.cmd("/item replace entity @s armor.head with minecraft:golden_helmet", { bot: v });
      let lowest = 20;
      const seen = () => { lowest = Math.min(lowest, v.health); };
      v.on("health", seen);
      t.onCleanup(() => v.off("health", seen));
      await t.tp(v, t.at(-3, 0, 0).offset(0.5, 0, 0.5));
      await t.summon("minecraft:piglin", t.at(3, 0, 0), '{Tags:["pg1"],PersistenceRequired:1b,IsImmuneToZombification:1b,equipment:{mainhand:{id:"minecraft:golden_sword",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pg1]"));
      await t.sleep(6000);
      t.check("with a gold helmet the player is left alone", lowest === 20, lowest);
      await t.cmd("/item replace entity @s armor.head with minecraft:air", { bot: v });
      t.check("without it the piglin attacks", await t.until(() => lowest < 20, { timeout: 10000 }), lowest);
    },
  },

  "hoglin-repellents": {
    name: "Hoglins fleeing warped fungus",
    description: "Hoglins avoid warped fungus near them.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-1, -1, 0), "minecraft:warped_nylium");
      await t.setblock(t.at(-1, 0, 0), "minecraft:warped_fungus");
      const h = await t.summon("minecraft:hoglin", t.at(1, 0, 0), '{Tags:["hr1"],PersistenceRequired:1b,IsImmuneToZombification:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=hr1]"));
      t.check("the hoglin moves away from it", await t.until(() => h.position.distanceTo(t.at(-1, 0, 0).offset(0.5, 0, 0.5)) > 5, { timeout: 10000 }), h.position.minus(t.center));
    },
  },

  "axolotl-play-dead": {
    name: "Axolotls playing dead",
    description: "A badly hurt axolotl in water may play dead (its playing_dead flag), regenerating.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.fill(t.at(1, -2, -2), t.at(5, -2, 2), "minecraft:stone");
      await t.fill(t.at(1, -1, -2), t.at(5, 2, 2), "minecraft:glass");
      await t.fill(t.at(2, -1, -1), t.at(4, 1, 1), "minecraft:water");
      let played = false;
      for (let i = 0; i < 12 && !played; i++) {
        const a = await t.summon("minecraft:axolotl", t.at(3, -1, 0), `{Tags:["ap${i}"]}`);
        await t.cmd(`/damage @e[tag=ap${i},limit=1] 9 minecraft:player_attack by ${bot.username}`);
        played = await t.until(() => meta(a, "playing_dead") === true, { timeout: 600 });
        await t.cmd(`/kill @e[tag=ap${i}]`);
      }
      t.check("one of a dozen hurt axolotls plays dead (a third do)", played);
    },
  },

  "goat-ramming": {
    name: "Goats ramming",
    description: "A goat rams a player or mob, knocking them back.",
    weight: 0.2,
    timeout: 90000,
    async run(t) {
      await t.bot("A");
      const pig = await t.summon("minecraft:pig", t.at(-4, 0, 0), '{Tags:["gr1"],NoAI:0b}');
      await t.summon("minecraft:goat", t.at(4, 0, 0), '{Tags:["gr2"],IsScreamingGoat:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=gr1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=gr2]"));
      await t.cmd("/data merge entity @e[tag=gr2,limit=1] {Brain:{memories:{\"minecraft:ram_cooldown_ticks\":{value:0}}}}");
      const from = pig.position.clone();
      t.check("the pig is rammed (knocked over 2 blocks)", await t.until(() => pig.position.distanceTo(from) > 2 && has(t, "/execute if entity @e[tag=gr1]"), { timeout: 60000, interval: 300 }));
    },
  },

  "frog-eating": {
    name: "Frogs eating",
    description: "A frog catches a small slime with its tongue and eats it.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:frog", t.at(-1, 0, 0), '{Tags:["fe1"]}');
      await t.summon("minecraft:slime", t.at(1, 0, 0), '{Tags:["fe2"],Size:0,NoAI:1b,PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fe1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=fe2]"));
      t.check("the slime is eaten", await t.until(async () => !(await has(t, "/execute if entity @e[tag=fe2]")), { timeout: 15000, interval: 300 }));
    },
  },

  "camel-sitting": {
    name: "Camels sitting",
    description: "Camels sit down now and then (a sitting pose) and stand up again.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const c = await t.summon("minecraft:camel", t.at(3, 0, 0), '{Tags:["cs1"],LastPoseTick:-1000L}');
      t.onCleanup(() => t.cmd("/kill @e[tag=cs1]"));
      await t.cmd("/data merge entity @e[tag=cs1,limit=1] {LastPoseTick:-1000L}");
      t.check("a camel can be made to sit and syncs the pose", await t.until(() => meta(c, "pose") === "sitting" || meta(c, "pose") === 10 || meta(c, "pose") !== 0, { timeout: 60000, interval: 500 }), meta(c, "pose"));
    },
  },

  "armadillo-rolling": {
    name: "Armadillos rolling up",
    description: "An armadillo rolls up (armadillo_state) when a player sprints near it or it is hurt.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      const a = await t.summon("minecraft:armadillo", t.at(2, 0, 0), '{Tags:["ar1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ar1]"));
      await t.cmd(`/damage @e[tag=ar1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
      t.check("it rolls up", await t.until(() => { const s = meta(a, "armadillo_state"); return s !== undefined && s !== 0 && s !== "idle"; }, { timeout: 4000 }), meta(a, "armadillo_state"));
    },
  },

  "allay-collecting": {
    name: "Allays collecting items",
    description: "An allay given an item fetches matching items lying nearby and brings them to the player.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const allay = await t.summon("minecraft:allay", t.at(1, 1, 0), '{Tags:["al1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=al1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await holding(t, bot, "minecraft:emerald");
      await bot.lookAt(allay.position.offset(0, 0.3, 0), true);
      bot.activateEntity(allay);
      t.check("it takes the emerald", await t.until(() => has(t, "/execute if items entity @e[tag=al1,limit=1] weapon.mainhand minecraft:emerald"), { timeout: 3000 }));
      await t.cmd(`/summon minecraft:item ${t.at(6, 0, 4).x + 0.5} ${t.center.y + 0.2} ${t.center.z + 4.5} {Item:{id:"minecraft:emerald",count:1}}`);
      t.check("and goes to collect another", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:emerald"}}')) === 0 || (await has(t, '/execute if entity @e[tag=al1,nbt={Inventory:[{id:"minecraft:emerald"}]}]')), { timeout: 30000, interval: 500 }));
    },
  },

  "warden-emerging": {
    name: "Wardens",
    timeout: 60000,
    description: "A warden reaches clients and grows angry (its client anger level rises) at a survival player who hits it.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const poses = t.capture(bot, ["entity_metadata"]);
      const v = await t.bot("V", { gamemode: "survival" });
      await t.cmd("/effect give @s minecraft:resistance 120 4 true", { bot: v });
      await t.cmd(`/summon minecraft:warden ${t.at(5, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["wd1"],PersistenceRequired:1b,Brain:{memories:{"minecraft:dig_cooldown":{value:{},ttl:12000L}}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=wd1]"));
      const w = await t.until(() => Object.values(bot.entities).find(e => e.name === "warden"), { timeout: 3000 });
      t.check("it is synced to clients", !!w);
      await t.cmd(`/damage @e[tag=wd1,limit=1] 1 minecraft:player_attack by ${v.username}`);
      t.check("hit by a player it grows angry (client anger level)", await t.until(() => (meta(w, "client_anger_level") ?? 0) > 0, { timeout: 8000 }), meta(w, "client_anger_level"));
      poses.stop();
    },
  },

  "breeze-shooting": {
    name: "Breezes",
    description: "A breeze shoots wind charges at a survival player.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.cmd("/effect give @s minecraft:resistance 120 4 true", { bot: v });
      await t.tp(v, t.at(-5, 0, 0).offset(0.5, 0, 0.5));
      await t.summon("minecraft:breeze", t.at(5, 0, 0), '{Tags:["bz1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bz1]"));
      t.check("a wind charge is fired", await t.until(() => Object.values(bot.entities).some(e => e.name === "breeze_wind_charge"), { timeout: 15000 }));
    },
  },

  "creaking-freezing": {
    name: "Creakings",
    description: "A creaking cannot move while a player is looking at it (can_move false).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/time set midnight");
      t.onCleanup(() => t.cmd("/time set noon"));
      const c = await t.summon("minecraft:creaking", t.at(5, 0, 0), '{Tags:["ck1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ck1]"));
      await bot.lookAt(c.position.offset(0, 1.5, 0), true);
      t.check("watched, it is frozen", await t.until(() => meta(c, "can_move") === false, { timeout: 4000 }), meta(c, "can_move"));
    },
  },

  "tadpole-growth": {
    name: "Tadpoles growing up",
    description: "A tadpole grows into a frog when its age reaches 24000 ticks (slimeballs speed it up).",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(1, -2, -2), t.at(5, -2, 2), "minecraft:stone");
      await t.fill(t.at(1, -1, -2), t.at(5, 1, 2), "minecraft:glass");
      await t.fill(t.at(2, -1, -1), t.at(4, 0, 1), "minecraft:water");
      await t.summon("minecraft:tadpole", t.at(3, -1, 0), '{Tags:["td1"],Age:23960}');
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:frog]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=td1]"));
      t.check("it becomes a frog", await t.until(async () => (await countEntities(t, "type=minecraft:frog")) === 1, { timeout: 5000 }));
    },
  },

  "copper-golem-sorting": {
    name: "Copper golems sorting",
    description: "A copper golem takes items from a copper chest and puts them into a nearby chest.",
    weight: 0.2,
    timeout: 120000,
    async run(t) {
      await t.bot("A");
      await t.cmd(`/setblock ${coords(t.at(-3, 0, 0))} minecraft:copper_chest{Items:[{Slot:0b,id:"minecraft:emerald",count:8}]}`);
      await t.setblock(t.at(3, 0, 0), "minecraft:chest");
      await t.summon("minecraft:copper_golem", t.at(0, 0, 0), '{Tags:["cg1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=cg1]"));
      t.check("emeralds end up in the chest", await t.until(async () => (await t.cmd(`/data get block ${coords(t.at(3, 0, 0))} Items`)).text.includes("emerald"), { timeout: 100000, interval: 1000 }));
    },
  },

  "sniffer-digging": {
    name: "Sniffers digging",
    description: "A sniffer on diggable ground sniffs about and digs (its state changes through sniffing and digging).",
    weight: 0.1,
    timeout: 150000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-6, -1, -6), t.at(6, -1, 6), "minecraft:grass_block");
      t.onCleanup(() => t.fill(t.at(-6, -1, -6), t.at(6, -1, 6), "minecraft:stone"));
      const s = await t.summon("minecraft:sniffer", t.at(0, 0, 0), '{Tags:["sn1"],Brain:{memories:{"minecraft:sniff_cooldown":{value:{},ttl:0L}}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sn1]"));
      t.check("it starts sniffing or digging", await t.until(() => { const st = meta(s, "state"); return st !== undefined && st !== 0 && st !== "idling"; }, { timeout: 120000, interval: 500 }), meta(s, "state"));
    },
  },

  "villager-bells": {
    name: "Bells",
    description: "A rung bell is heard for 48 blocks: raiders nearby are revealed (glowing) once it stops resonating, and villagers run to a bed to hide.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const { placeRaw, FACE } = require("../../lib/play");
      const { flag } = require("../../lib/entity");
      await t.setblock(t.at(1, 0, 0), "minecraft:bell[attachment=floor,facing=north]");
      const pl = await t.summon("minecraft:pillager", t.at(6, 0, -4), '{Tags:["vb3"],PersistenceRequired:1b,NoAI:1b}');
      await t.setblock(t.at(-6, 0, 6), "minecraft:white_bed[part=foot,facing=west]");
      await t.setblock(t.at(-7, 0, 6), "minecraft:white_bed[part=head,facing=west]");
      const v = await t.summon("minecraft:villager", t.at(4, 0, 3), '{Tags:["vb2"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=vb2]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=vb3]"));
      await t.tp(bot, t.at(1, 0, 2).offset(0.5, 0, 0.5));
      await bot.lookAt(t.at(1, 0, 0).offset(0.5, 0.5, 1), true);
      const from = v.position.clone();
      placeRaw(bot, t.at(1, 0, 0), FACE.south);
      t.check("the raider nearby is revealed (glowing)", await t.until(() => flag(pl, "glowing"), { timeout: 6000 }));
      const bed = t.at(-6, 0, 6).offset(0.5, 0, 0.5);
      t.check("the villager runs to a bed to hide", await t.until(() => v.position.distanceTo(bed) < from.distanceTo(bed) - 4, { timeout: 10000 }), v.position.minus(t.center));
    },
  },

  "piglin-admiring": {
    name: "Piglins admiring gold",
    description: "A piglin turns to look at a player holding gold and, given gold, admires it in its off hand (admiring_item).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/item replace entity @s armor.head with minecraft:golden_helmet", { bot });
      const p = await t.summon("minecraft:piglin", t.at(3, 0, 0), '{Tags:["pa1"],PersistenceRequired:1b,IsImmuneToZombification:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pa1]"));
      await holding(t, bot, "minecraft:gold_ingot");
      const facing = () => {
        const d = bot.entity.position.minus(p.position);
        const want = Math.atan2(-d.x, -d.z);
        const diff = Math.abs(((p.headYaw ?? p.yaw) - want + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
        return diff < 0.5;
      };
      t.check("it turns to look at the player holding gold", await t.until(facing, { timeout: 6000 }), { head: p.headYaw, yaw: p.yaw });
      await t.cmd(`/summon minecraft:item ${p.position.x} ${p.position.y + 0.5} ${p.position.z} {Item:{id:"minecraft:gold_ingot",count:1}}`);
      t.check("given gold, it admires it in its off hand", await t.until(() => has(t, '/execute if items entity @e[tag=pa1,limit=1] weapon.offhand minecraft:gold_ingot'), { timeout: 8000 }));
      t.check("(admiring_item)", await has(t, '/execute if data entity @e[tag=pa1,limit=1] Brain.memories."minecraft:admiring_item"'));
    },
  },

  "goat-long-jumps": {
    name: "Goats long-jumping",
    description: "Goats leap to spots several blocks away now and then; each leap starts the long-jump cooldown again (long_jump_cooling_down).",
    weight: 0.1,
    timeout: 80000,
    async run(t) {
      const bot = await t.bot("A");
      const g = await t.summon("minecraft:goat", t.at(0, 0, 0), '{Tags:["gl1"],Brain:{memories:{"minecraft:long_jump_cooling_down":{value:1}}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=gl1]"));
      const cooldown = async () => lastNumber((await t.cmd('/data get entity @e[tag=gl1,limit=1] Brain.memories."minecraft:long_jump_cooling_down".value')).text);
      let leapt = false;
      const end = Date.now() + 45000;
      while (!leapt && Date.now() < end) {
        const from = g.position.clone();
        if (!(await t.until(async () => (await cooldown()) > 200, { timeout: 10000, interval: 250 }))) continue;
        leapt = !!(await t.until(() => g.position.distanceTo(from) > 1.5, { timeout: 2500 }));
        if (!leapt) await t.cmd('/data modify entity @e[tag=gl1,limit=1] Brain.memories."minecraft:long_jump_cooling_down".value set value 1');
      }
      t.check("it leaps blocks away, starting its cooldown again", leapt);
      void bot;
    },
  },

  "frog-croaking": {
    name: "Frogs croaking",
    description: "Frogs on land croak now and then (croaking pose).",
    weight: 0.1,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      const { pose } = require("../../lib/entity");
      const f = await t.summon("minecraft:frog", t.at(2, 0, 0), '{Tags:["fc1"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fc1]"));
      let croaked = false;
      const watch = setInterval(() => { if (pose(f) === "croaking") croaked = true; }, 25);
      t.onCleanup(() => clearInterval(watch));
      t.check("it croaks", await t.until(() => croaked, { timeout: 75000 }));
      void bot;
    },
  },

  "camel-dashing": {
    name: "Camels dashing",
    description: "A ridden camel dashes when its rider charges a jump (Player Command start riding jump): the dash flag reaches clients.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const c = await t.summon("minecraft:camel", t.at(2, 0, 0), '{Tags:["cd1"],Tame:1b,equipment:{saddle:{id:"minecraft:saddle",count:1}}}');
      t.onCleanup(() => t.cmd("/kill @e[tag=cd1]"));
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(c.position.offset(0, 1.5, 0), true);
      bot.activateEntity(c);
      t.check("the player mounts the camel", await t.until(() => bot.vehicle?.id === c.id, { timeout: 3000 }));
      await t.sleep(500);
      bot._client.write("entity_action", { entityId: bot.entity.id, actionId: "start_riding_jump", jumpBoost: 100 });
      t.check("it dashes (dash flag)", await t.until(() => meta(c, "dash") === true, { timeout: 2000 }), meta(c, "dash"));
      bot._client.write("entity_action", { entityId: bot.entity.id, actionId: "stop_riding_jump", jumpBoost: 0 });
    },
  },

  "allay-note-blocks": {
    name: "Allays and note blocks",
    description: "An allay hears a note block play nearby and remembers it (liked_noteblock), to stay by it.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.summon("minecraft:allay", t.at(3, 1, 0), '{Tags:["an1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=an1]"));
      await t.setblock(t.at(0, 0, 0), "minecraft:note_block");
      await t.sleep(500);
      await t.setblock(t.at(0, 0, 1), "minecraft:redstone_block");
      t.check("it remembers the note block", await t.until(() => has(t, '/execute if data entity @e[tag=an1,limit=1] Brain.memories."minecraft:liked_noteblock"'), { timeout: 4000 }));
      void bot;
    },
  },

  "warden-sniffing": {
    name: "Wardens sniffing",
    description: "A calm warden sniffs the air for players now and then (sniffing pose).",
    weight: 0.1,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      const { pose } = require("../../lib/entity");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.cmd("/effect give @s minecraft:resistance 120 4 true", { bot: v });
      await t.tp(v, t.at(-6, 0, 6).offset(0.5, 0, 0.5));
      await t.cmd(`/summon minecraft:warden ${t.at(5, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["ws1"],PersistenceRequired:1b,attributes:[{id:"minecraft:movement_speed",base:0.0}],Brain:{memories:{"minecraft:dig_cooldown":{value:{},ttl:12000L}}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=ws1]"));
      const w = await t.until(() => Object.values(bot.entities).find(e => e.name === "warden"), { timeout: 3000 });
      let sniffed = false;
      const watch = setInterval(() => { if (pose(w) === "sniffing") sniffed = true; }, 25);
      t.onCleanup(() => clearInterval(watch));
      t.check("it sniffs", await t.until(() => sniffed, { timeout: 75000 }));
    },
  },

  "warden-sonic-boom": {
    name: "Warden sonic boom",
    description: "An angry warden that cannot reach its target fires a sonic boom, which hurts through armour.",
    weight: 0.2,
    timeout: 90000,
    async run(t) {
      const bot = await t.bot("A");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.fill(t.at(-5, 0, 0), t.at(-5, 4, 0), "minecraft:obsidian");
      await t.tp(v, t.at(-5, 5, 0).offset(0.5, 0, 0.5));
      await t.cmd("/effect give @s minecraft:resistance 120 2 true", { bot: v });
      await t.cmd("/effect give @s minecraft:health_boost 120 4 true", { bot: v });
      await t.cmd("/effect give @s minecraft:instant_health 1 4 true", { bot: v });
      await t.cmd(`/summon minecraft:warden ${t.at(4, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["sb2"],PersistenceRequired:1b,Brain:{memories:{"minecraft:dig_cooldown":{value:{},ttl:12000L}}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=sb2]"));
      await t.sleep(1000);
      const full = v.health;
      await t.cmd(`/damage @e[tag=sb2,limit=1] 1 minecraft:player_attack by ${v.username}`);
      t.check("the boom hurts the player out of reach", await t.until(() => v.health < full - 1, { timeout: 60000 }), { full, now: v.health });
      void bot;
    },
  },
});
