const { section } = require("../../lib/define");
const { countEntities } = require("../../lib/world");
const { lastNumber } = require("../../lib/combat");

function interact(bot, entity) {
  bot.activateEntity(entity);
}

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

const riding = (t, bot, timeout = 2000) => t.until(() => !!bot.vehicle, { timeout });

const ridingOnServer = async (t, bot) => (await t.cmd(`/execute as ${bot.username} on vehicle if entity @s`)).has("commands.execute.conditional.pass");

async function sneakOff(t, bot) {
  bot._client.write("player_input", { inputs: {} });
  await t.sleep(100);
  bot._client.write("player_input", { inputs: { shift: true } });
  const off = await t.until(async () => !(await ridingOnServer(t, bot)), { timeout: 2000 });
  bot._client.write("player_input", { inputs: {} });
  return off;
}

module.exports = section("entities", "vehicles", {
  "boats": {
    name: "Boats",
    description: "Using a boat mounts it (Set Passengers); a boat holds two, and sneaking dismounts.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const boat = await t.summon("minecraft:oak_boat", t.at(2, 0, 0));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:oak_boat]"));
      await bot.lookAt(boat.position.offset(0, 0.3, 0), true);
      interact(bot, boat);
      t.check("the player gets in", await riding(t, bot));
      const b2 = await t.bot("B", { gamemode: "survival" });
      await t.tp(b2, t.at(2, 0, 1).offset(0.5, 0, 0.5));
      const seen = b2.entities[boat.id] || Object.values(b2.entities).find(e => e.name === "oak_boat");
      await b2.lookAt(seen.position.offset(0, 0.3, 0), true);
      interact(b2, seen);
      t.check("a second player fits", await riding(t, b2));
      const c = await t.bot("C", { gamemode: "survival" });
      await t.tp(c, t.at(2, 0, -1).offset(0.5, 0, 0.5));
      const seen3 = Object.values(c.entities).find(e => e.name === "oak_boat");
      await c.lookAt(seen3.position.offset(0, 0.3, 0), true);
      interact(c, seen3);
      await t.sleep(800);
      t.check("a third does not", !c.vehicle);
      t.check("sneaking gets out", await sneakOff(t, bot));
    },
  },

  "chest-boats": {
    name: "Boats with chests",
    description: "A chest boat seats one and opens a 27-slot chest menu when its passenger opens the inventory, or when used while sneaking.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const boat = await t.summon("minecraft:oak_chest_boat", t.at(2, 0, 0));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:oak_chest_boat]"));
      const opened = t.capture(bot, ["open_window"]);
      await bot.lookAt(boat.position.offset(0, 0.3, 0), true);
      bot._client.write("player_input", { inputs: { shift: true } });
      await t.sleep(200);
      bot._client.write("use_entity", { target: boat.id, hand: "main_hand", location: { x: 0, y: 0.3, z: 0 }, sneaking: true });
      t.check("sneak-using it opens its chest", await t.until(() => opened.first("open_window"), { timeout: 2000 }));
      bot._client.write("player_input", { inputs: {} });
      opened.stop();
    },
  },

  "minecarts": {
    name: "Minecarts",
    description: "A minecart can be ridden, follows rails, and slows to a stop on flat track.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-6, 0, 2), t.at(6, 0, 2), "minecraft:rail");
      const cart = await t.summon("minecraft:minecart", t.at(-5, 0, 2));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:minecart]"));
      await bot.lookAt(cart.position.offset(0, 0.3, 0), true);
      interact(bot, cart);
      t.check("the player gets in", await riding(t, bot));
      await t.cmd("/data merge entity @e[type=minecraft:minecart,limit=1,sort=nearest] {Motion:[0.4,0.0,0.0]}");
      await t.sleep(1500);
      const z = cart.position.z - (t.center.z + 2.5);
      t.check("it rolls along the rails", cart.position.x > t.at(-3, 0, 0).x, cart.position.x - t.center.x);
      t.check("staying on them", Math.abs(z) < 0.1, z);
    },
  },

  "special-minecarts": {
    name: "Minecarts with blocks",
    description: "Chest and hopper minecarts hold items (and a hopper minecart picks them up); a furnace minecart burns coal to push itself.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-6, 0, 2), t.at(6, 0, 2), "minecraft:rail");
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:hopper_minecart]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:furnace_minecart]"));
      await t.summon("minecraft:hopper_minecart", t.at(4, 0, 2));
      await t.cmd(`/summon minecraft:item ${t.at(4, 1, 2).x + 0.5} ${t.center.y + 1.2} ${t.center.z + 2.5} {Item:{id:"minecraft:emerald",count:1}}`);
      t.check("a hopper minecart picks up an item above it", await t.until(async () => (await t.cmd('/execute if entity @e[type=minecraft:hopper_minecart,nbt={Items:[{id:"minecraft:emerald"}]}]')).has("commands.execute.conditional.pass"), { timeout: 4000 }));
      const furnace = await t.summon("minecraft:furnace_minecart", t.at(-5, 0, 2));
      await holding(t, bot, "minecraft:coal");
      await t.tp(bot, t.at(-7, 0, 2).offset(0.5, 0, 0.5));
      await bot.lookAt(furnace.position.offset(0, 0.4, 0), true);
      const x0 = furnace.position.x;
      interact(bot, furnace);
      t.check("coal makes a furnace minecart move off", await t.until(() => Math.abs(furnace.position.x - x0) > 1, { timeout: 4000 }), furnace.position.x - x0);
    },
  },

  "horses": {
    name: "Horses",
    description: "A tamed, saddled horse can be ridden, and the rider moves it (Move Vehicle, which the server accepts and applies).",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:horse ${t.at(2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tame:1b,Tags:["hr1"],equipment:{saddle:{id:"minecraft:saddle",count:1}},attributes:[{id:"minecraft:movement_speed",base:0.3}]}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=hr1]"));
      const horse = await t.until(() => Object.values(bot.entities).find(e => e.name === "horse"), { timeout: 2000 });
      await bot.lookAt(horse.position.offset(0, 1, 0), true);
      interact(bot, horse);
      t.check("the player mounts the tamed horse", await riding(t, bot));
      const start = horse.position.clone();
      for (let i = 1; i <= 10; i++) {
        bot._client.write("vehicle_move", { x: start.x + i * 0.2, y: start.y, z: start.z, yaw: -90, pitch: 0, onGround: true });
        await t.sleep(50);
      }
      await t.sleep(300);
      const x = Number((await t.cmd("/data get entity @e[tag=hr1,limit=1] Pos[0]")).text.match(/-?\d+\.\d+/)?.[0]);
      t.check("the server moves the horse where the rider steers it", Math.abs(x - (start.x + 2)) < 0.3, { start: start.x, now: x });
    },
  },

  "pigs-striders": {
    name: "Pigs and striders",
    description: "A saddled pig can be ridden; an unsaddled one cannot.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:pig ${t.at(2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tags:["pg1"],equipment:{saddle:{id:"minecraft:saddle",count:1}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=pg1]"));
      const pig = await t.until(() => Object.values(bot.entities).find(e => e.name === "pig"), { timeout: 2000 });
      await holding(t, bot, "minecraft:carrot_on_a_stick");
      await bot.lookAt(pig.position.offset(0, 0.5, 0), true);
      interact(bot, pig);
      t.check("the player mounts the saddled pig", await riding(t, bot));
      await sneakOff(t, bot);
      const bare = await t.summon("minecraft:pig", t.at(-2, 0, 0), '{Tags:["pg2"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pg2]"));
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(bare.position.offset(0, 0.5, 0), true);
      interact(bot, bare);
      await t.sleep(800);
      t.check("an unsaddled pig cannot be ridden", !(await ridingOnServer(t, bot)));
    },
  },

  "camels": {
    name: "Camels",
    description: "A saddled camel seats two players.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:camel ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} {Tame:1b,Tags:["cm1"],equipment:{saddle:{id:"minecraft:saddle",count:1}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=cm1]"));
      const camel = await t.until(() => Object.values(bot.entities).find(e => e.name === "camel"), { timeout: 2000 });
      await t.tp(bot, t.at(2, 0, 0).offset(0.0, 0, 0.5));
      await bot.lookAt(camel.position.offset(0, 1.2, 0), true);
      interact(bot, camel);
      t.check("the first rider gets on", await riding(t, bot));
      const b = await t.bot("B", { gamemode: "survival" });
      await t.tp(b, t.at(3, 0, 1).offset(0.5, 0, 0.9));
      const seen = Object.values(b.entities).find(e => e.name === "camel");
      await b.lookAt(seen.position.offset(0, 1.2, 0), true);
      interact(b, seen);
      t.check("and a second", await riding(t, b));
    },
  },

  "happy-ghast": {
    name: "Happy ghasts",
    description: "A happy ghast in a harness carries up to four riders.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd(`/summon minecraft:happy_ghast ${t.at(4, 1, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5} {Tags:["hg1"],equipment:{body:{id:"minecraft:white_harness",count:1}}}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=hg1]"));
      const ghast = await t.until(() => Object.values(bot.entities).find(e => e.name === "happy_ghast"), { timeout: 2000 });
      await t.tp(bot, t.at(1, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(ghast.position.offset(0, 2, 0), true);
      interact(bot, ghast);
      t.check("the player climbs aboard", await riding(t, bot));
    },
  },

  "leads": {
    name: "Leads",
    description: "A lead attaches a mob to the player (Link Entities) and can be tied to a fence post (a leash knot).",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const links = t.capture(bot, ["attach_entity"]);
      const cow = await t.summon("minecraft:cow", t.at(2, 0, 0), '{Tags:["ld1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ld1]"));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:leash_knot]"));
      await holding(t, bot, "minecraft:lead");
      await bot.lookAt(cow.position.offset(0, 0.8, 0), true);
      interact(bot, cow);
      t.check("the cow is leashed to the player (Link Entities)", await t.until(() => links.first("attach_entity", d => d.entityId === cow.id && d.vehicleId === bot.entity.id), { timeout: 2000 }));
      await t.setblock(t.at(-1, 0, 0), "minecraft:oak_fence");
      await bot.lookAt(t.at(-1, 0, 0).offset(0.5, 0.5, 0.5), true);
      require("../../lib/play").placeRaw(bot, t.at(-1, 0, 0), 2);
      t.check("and tied to a fence (a leash knot appears)", await t.until(async () => (await countEntities(t, "type=minecraft:leash_knot")) === 1, { timeout: 2000 }));
      links.stop();
    },
  },

  "name-tags": {
    name: "Name tags",
    description: "A named name tag used on a mob names it (CustomName) and stops it despawning.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const pig = await t.summon("minecraft:pig", t.at(2, 0, 0), '{Tags:["nt1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=nt1]"));
      await holding(t, bot, 'minecraft:name_tag[custom_name="Parity"]');
      await bot.lookAt(pig.position.offset(0, 0.5, 0), true);
      interact(bot, pig);
      t.check("the pig is named", await t.until(async () => (await t.cmd("/data get entity @e[tag=nt1,limit=1] CustomName")).text.includes("Parity"), { timeout: 2000 }));
      t.check("and kept from despawning", (await t.cmd("/execute if entity @e[tag=nt1,nbt={PersistenceRequired:1b}]")).has("commands.execute.conditional.pass"));
    },
  },

  "armor-stands": {
    name: "Armor stands",
    description: "Using an armor stand with armour puts it on the stand; using it empty-handed takes it back.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const stand = await t.summon("minecraft:armor_stand", t.at(2, 0, 0), '{Tags:["as1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=as1]"));
      await holding(t, bot, "minecraft:iron_helmet");
      await bot.lookAt(stand.position.offset(0, 1.8, 0), true);
      bot.activateEntityAt(stand, stand.position.offset(0, 1.8, 0));
      t.check("the helmet goes onto the stand", await t.until(async () => (await t.cmd('/execute if items entity @e[tag=as1,limit=1] armor.head minecraft:iron_helmet')).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    },
  },

  "item-frames": {
    name: "Item frames",
    description: "An item frame takes the item used on it and rotates it in eighths each time it is used again; a comparator reads the rotation.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(3, 0, 0), "minecraft:stone");
      await t.cmd(`/summon minecraft:item_frame ${t.at(2, 0, 0).x + 0.97} ${t.center.y + 0.5} ${t.center.z + 0.5} {Facing:4b,Tags:["if1"]}`);
      t.onCleanup(() => t.cmd("/kill @e[tag=if1]"));
      const frame = await t.until(() => Object.values(bot.entities).find(e => e.name === "item_frame"), { timeout: 2000 });
      await holding(t, bot, "minecraft:compass");
      await bot.lookAt(frame.position, true);
      interact(bot, frame);
      t.check("the compass goes in", await t.until(async () => (await t.cmd('/execute if entity @e[tag=if1,nbt={Item:{id:"minecraft:compass"}}]')).has("commands.execute.conditional.pass"), { timeout: 2000 }));
      await t.sleep(300);
      interact(bot, frame);
      t.check("using it again turns it", await t.until(async () => (await t.cmd("/execute if entity @e[tag=if1,nbt={ItemRotation:1b}]")).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    },
  },

  "paintings": {
    name: "Paintings",
    description: "A painting placed on a wall picks a variant that fits, and drops when its wall is removed (it checks every 100 ticks).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(3, 0, -2), t.at(3, 3, 2), "minecraft:stone");
      await holding(t, bot, "minecraft:painting");
      await bot.lookAt(t.at(3, 1, 0).offset(0, 0.5, 0.5), true);
      require("../../lib/play").placeRaw(bot, t.at(3, 1, 0), 4);
      t.check("a painting hangs on the wall", await t.until(async () => (await countEntities(t, "type=minecraft:painting")) === 1, { timeout: 2000 }));
      await t.cmd(`/fill ${t.at(3, 0, -2).x} ${t.center.y} ${t.center.z - 2} ${t.at(3, 3, 2).x} ${t.center.y + 3} ${t.center.z + 2} minecraft:air`);
      t.check("and drops when the wall goes", await t.until(async () => (await countEntities(t, "type=minecraft:painting")) === 0 && (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:painting"}}')) === 1, { timeout: 8000 }));
      await t.cmd("/kill @e[type=minecraft:item]");
    },
  },

  "mannequins": {
    name: "Mannequins",
    description: "Mannequins (player-shaped display entities) reach clients with their pose, profile, immovable flag and description.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const { meta, pose } = require("../../lib/entity");
      const m = await t.summon("minecraft:mannequin", t.at(2, 0, 0), '{Tags:["mq1"],pose:"crouching",immovable:1b,description:"Shop sign"}');
      t.onCleanup(() => t.cmd("/kill @e[tag=mq1]"));
      t.check("the mannequin reaches the client", !!m);
      t.check("crouching, as summoned", await t.until(() => pose(m) === "crouching", { timeout: 2000 }), pose(m));
      t.check("immovable", meta(m, "immovable") === true, meta(m, "immovable"));
      t.check("with its description", JSON.stringify(meta(m, "description") ?? "").includes("Shop sign"), meta(m, "description"));
      await t.cmd('/data merge entity @e[tag=mq1,limit=1] {pose:"standing"}');
      t.check("a pose change is synced", await t.until(() => pose(m) === "standing", { timeout: 2000 }), pose(m));
      void bot;
    },
  },
});
