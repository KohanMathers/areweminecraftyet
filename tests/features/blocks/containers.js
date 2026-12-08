const { section } = require("../../lib/define");
const { open, hotbarSlot } = require("../../lib/blocks");
const { waitState, coords, countEntities } = require("../../lib/world");
const data = require("minecraft-data")(require("../../lib/harness").VERSION);

async function dispense(t, items, dx = 0, block = "dispenser") {
  const at = t.at(dx, 0, 0);
  await t.cmd(`/setblock ${coords(at)} minecraft:${block}[facing=east]{Items:[${items}]}`);
  await t.sleep(200);
  await t.setblock(t.at(dx, 1, 0), "minecraft:redstone_block");
  return t.at(dx + 1, 0, 0);
}

const item = (id, count = 1, slot = 0) => `{Slot:${slot}b,id:"${id}",count:${count}}`;

async function blockItems(t, pos) {
  return (await t.cmd(`/data get block ${coords(pos)} Items`)).text;
}

module.exports = section("blocks", "containers", {
  "chests": {
    name: "Chests",
    description: "A chest opens a 9x3 menu (container.chest), shows its items, and plays its lid animation (Block Event) to everyone; two chests side by side form a 9x6 double chest.",
    weight: 0.5,
    async run(t) {
      const bot = await t.bot("A");
      const watcher = await t.bot("B");
      const c = t.at(2, 0, 0);
      await t.setblock(c, "minecraft:chest[facing=west]");
      await t.cmd(`/item replace block ${coords(c)} container.4 with minecraft:emerald 9`);
      const lids = t.capture(watcher, ["block_action"]);
      const win = await open(t, bot, c);
      t.equal("a 9x3 menu", win?.menu, "generic_9x3");
      t.check("titled container.chest", !!win?.title?.includes("container.chest"), win?.title);
      t.check("showing its items", win?.item(4) === "emerald" && win.count(4) === 9, win && win.item(4));
      t.check("others see the lid open (Block Event 1, 1 viewer)", await t.until(() => lids.first("block_action", d => d.location.x === c.x && d.location.z === c.z && d.byte1 === 1 && d.byte2 === 1), { timeout: 2000 }));
      win?.close();
      t.check("and close (0 viewers)", await t.until(() => lids.first("block_action", d => d.location.x === c.x && d.byte1 === 1 && d.byte2 === 0), { timeout: 2000 }));
      lids.stop();
      const d1 = t.at(-2, 0, 2);
      await t.setblock(d1, "minecraft:chest[facing=north,type=left]");
      await t.setblock(t.at(-1, 0, 2), "minecraft:chest[facing=north,type=right]");
      const dbl = await open(t, bot, d1);
      t.equal("a double chest opens a 9x6 menu", dbl?.menu, "generic_9x6");
      t.check("titled container.chestDouble", !!dbl?.title?.includes("container.chestDouble"), dbl?.title);
      dbl?.close();
    },
  },

  "barrels": {
    name: "Barrels",
    description: "A barrel opens a 9x3 menu (container.barrel) and shows open=true while anyone has it open.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const b = t.at(2, 0, 0);
      await t.setblock(b, "minecraft:barrel[facing=up]");
      const win = await open(t, bot, b);
      t.equal("a 9x3 menu", win?.menu, "generic_9x3");
      t.check("titled container.barrel", !!win?.title?.includes("container.barrel"), win?.title);
      t.check("the barrel shows open", await waitState(t, b, "minecraft:barrel[open=true]", 2000));
      win?.close();
      t.check("and closed again after", await waitState(t, b, "minecraft:barrel[open=false]", 3000));
    },
  },

  "ender-chests": {
    name: "Ender chests",
    description: "An ender chest opens the player's own ender inventory: what one player keeps there, another does not see.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const other = await t.bot("B");
      const e = t.at(2, 0, 0);
      await t.setblock(e, "minecraft:ender_chest[facing=west]");
      await t.cmd("/item replace entity @s enderchest.0 with minecraft:diamond 3", { bot });
      await t.cmd("/item replace entity @s enderchest.0 with minecraft:air", { bot: other });
      const mine = await open(t, bot, e);
      t.equal("a 9x3 menu", mine?.menu, "generic_9x3");
      t.check("showing the player's own ender items", mine?.item(0) === "diamond", mine && mine.item(0));
      mine?.close();
      await t.tp(other, t.at(0, 0, 1));
      const theirs = await open(t, other, e);
      t.check("another player sees their own (empty) one", !!theirs && theirs.item(0) === null, theirs && theirs.item(0));
      theirs?.close();
      await t.cmd("/item replace entity @s enderchest.0 with minecraft:air", { bot });
    },
  },

  "shulker-boxes": {
    name: "Shulker boxes",
    description: "A shulker box opens its own menu type (container.shulkerBox) and, broken, drops as an item that keeps its contents.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const s = t.at(2, 0, 0);
      await t.setblock(s, "minecraft:shulker_box[facing=up]");
      await t.cmd(`/item replace block ${coords(s)} container.0 with minecraft:gold_ingot 5`);
      const win = await open(t, bot, s);
      t.equal("a shulker box menu", win?.menu, "shulker_box");
      t.check("titled container.shulkerBox", !!win?.title?.includes("container.shulkerBox"), win?.title);
      win?.close();
      await t.sleep(500);
      await t.cmd(`/setblock ${coords(s)} minecraft:air destroy`);
      await t.sleep(500);
      const c = t.center;
      const kept = await t.cmd(`/execute positioned ${coords(c)} run data get entity @e[type=minecraft:item,distance=..6,limit=1,sort=nearest] Item.components."minecraft:container"`);
      t.check("the dropped box keeps the gold", kept.text.includes("gold_ingot"), kept.text.slice(0, 200));
    },
  },

  "hoppers": {
    name: "Hoppers",
    description: "Hoppers pull items from the container above and push them into the one they face, one every 8 ticks.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      const top = t.at(2, 2, 0), hop = t.at(2, 1, 0), bottom = t.at(2, 0, 0);
      await t.setblock(bottom, "minecraft:chest");
      await t.setblock(hop, "minecraft:hopper[facing=down]");
      await t.cmd(`/setblock ${coords(top)} minecraft:chest{Items:[${item("minecraft:iron_ingot", 4)}]}`);
      t.check("the items end up in the chest below", await t.until(async () => (await blockItems(t, bottom)).match(/count: 4/) !== null, { timeout: 5000, interval: 250 }), await blockItems(t, bottom));
      t.check("and the top chest is empty", !(await blockItems(t, top)).includes("iron_ingot"));
    },
  },

  "dispenser-projectiles": {
    name: "Dispensers: projectiles",
    description: "A powered dispenser fires arrows, snowballs and the like as projectiles.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-4, 0, 3));
      const spawns = t.capture(bot, ["spawn_entity"]);
      await dispense(t, item("minecraft:arrow", 3));
      t.check("it fires an arrow", await t.until(() => spawns.first("spawn_entity", d => d.type === data.entitiesByName.arrow.id), { timeout: 2000 }));
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:arrow]");
    },
  },

  "dispenser-buckets": {
    name: "Dispensers: buckets",
    description: "A dispenser empties a water bucket in front of it (keeping the empty bucket) and fills an empty one from a source.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const front = await dispense(t, item("minecraft:water_bucket"));
      t.check("water appears in front", await waitState(t, front, "minecraft:water", 2000));
      t.check("and the dispenser now holds an empty bucket", (await blockItems(t, t.at(0, 0, 0))).includes("minecraft:bucket"));
      await t.setblock(t.at(0, 1, 0), "minecraft:air");
      await t.sleep(200);
      await t.setblock(t.at(0, 1, 0), "minecraft:redstone_block");
      t.check("fired again it takes the water back up", await waitState(t, front, "minecraft:air", 2000));
    },
  },

  "dispenser-fire": {
    name: "Dispensers: flint and steel",
    description: "A dispenser with flint and steel lights a fire in front of it (and ignites TNT).",
    weight: 0.15,
    async run(t) {
      await t.bot("A");
      const front = await dispense(t, item("minecraft:flint_and_steel"));
      t.check("fire appears in front", await waitState(t, front, "minecraft:fire", 2000));
      await t.setblock(front, "minecraft:air");
    },
  },

  "dispenser-bonemeal": {
    name: "Dispensers: bone meal",
    description: "A dispenser uses bone meal on the crop in front of it.",
    weight: 0.15,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(1, -2, 0), "minecraft:stone");
      await t.setblock(t.at(1, -1, 0), "minecraft:farmland[moisture=7]");
      await t.setblock(t.at(1, 0, 0), "minecraft:wheat[age=0]");
      await dispense(t, item("minecraft:bone_meal", 8));
      t.check("the wheat grows", await t.until(async () => !(await t.isBlock(t.at(1, 0, 0), "minecraft:wheat[age=0]")), { timeout: 2000 }));
    },
  },

  "dispenser-armor": {
    name: "Dispensers: armour",
    description: "A dispenser puts armour on the player (or armour stand) in front of it.",
    weight: 0.15,
    async run(t) {
      await t.bot("A");
      const wearer = await t.bot("B", { gamemode: "survival" });
      await t.cmd("/item replace entity @s armor.head with minecraft:air", { bot: wearer });
      await t.tp(wearer, t.at(1, 0, 0).offset(0.5, 0, 0.5));
      await t.sleep(300);
      await dispense(t, item("minecraft:iron_helmet"));
      t.check("the player in front is wearing it", await t.until(async () => (await t.cmd("/execute if items entity @s armor.head minecraft:iron_helmet", { bot: wearer })).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    },
  },

  "dispenser-blocks": {
    name: "Dispensers: TNT and blocks",
    description: "A dispenser primes TNT in front of it and places shulker boxes and carved pumpkins.",
    weight: 0.15,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-6, 0, 6));
      await dispense(t, item("minecraft:shulker_box"), -3);
      t.check("a shulker box is placed", await waitState(t, t.at(-2, 0, 0), "minecraft:shulker_box", 2000));
      const spawns = t.capture(bot, ["spawn_entity"]);
      await dispense(t, item("minecraft:tnt"), 3);
      t.check("TNT comes out primed", await t.until(() => spawns.first("spawn_entity", d => d.type === data.entitiesByName.tnt.id), { timeout: 2000 }));
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:tnt]");
    },
  },

  "droppers": {
    name: "Droppers",
    description: "A powered dropper drops one item in front of it, or passes it into a container it faces.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:item]"));
      await dispense(t, item("minecraft:cobblestone", 5), -3, "dropper");
      t.check("it drops an item", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:cobblestone"}}')) >= 1, { timeout: 2000 }));
      await t.setblock(t.at(3, 0, 0), "minecraft:chest");
      await dispense(t, item("minecraft:diamond", 5), 2, "dropper");
      t.check("into a chest it faces", await t.until(async () => (await blockItems(t, t.at(3, 0, 0))).includes("diamond"), { timeout: 2000 }));
    },
  },

  "furnaces": {
    name: "Furnaces",
    description: "A furnace with fuel smelts an item in 200 ticks (10 s), shows lit=true while burning, and sends its progress to the open menu.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A");
      const f = t.at(2, 0, 0);
      await t.cmd(`/setblock ${coords(f)} minecraft:furnace[facing=west]{Items:[${item("minecraft:coal", 1, 1)}]}`);
      await t.cmd("/item replace entity @s hotbar.0 with minecraft:raw_iron", { bot });
      await t.sleep(300);
      const win = await open(t, bot, f);
      t.equal("a furnace menu", win?.menu, "furnace");
      if (!win) return;
      win.click(hotbarSlot(3, 0));
      await t.sleep(150);
      win.click(0);
      t.check("it lights", await waitState(t, f, "minecraft:furnace[lit=true]", 2000));
      t.check("with cook progress sent (property 2)", await t.until(() => (win.properties.get(2) ?? 0) > 0, { timeout: 3000 }), [...win.properties]);
      await t.sleep(3000);
      t.check("not done after 5 s", !(await blockItems(t, f)).includes("iron_ingot"));
      t.check("an ingot after about 10 s", await t.until(async () => (await blockItems(t, f)).includes("iron_ingot"), { timeout: 8000, interval: 250 }));
      win?.close();
    },
  },

  "blast-furnaces": {
    name: "Blast furnaces",
    description: "A blast furnace smelts ores twice as fast (100 ticks) and refuses food.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const f = t.at(2, 0, 0);
      await t.cmd(`/setblock ${coords(f)} minecraft:blast_furnace[facing=west]{Items:[${item("minecraft:raw_gold", 1, 0)},${item("minecraft:coal", 1, 1)}]}`);
      t.check("an ingot in about 5 s", await t.until(async () => (await blockItems(t, f)).includes("gold_ingot"), { timeout: 7500, interval: 250 }));
      const g = t.at(-2, 0, 0);
      await t.cmd(`/setblock ${coords(g)} minecraft:blast_furnace[facing=east]{Items:[${item("minecraft:beef", 1, 0)},${item("minecraft:coal", 1, 1)}]}`);
      await t.sleep(1500);
      t.check("food does not cook (and the fuel is not lit)", await t.isBlock(g, "minecraft:blast_furnace[lit=false]"));
    },
  },

  "smokers": {
    name: "Smokers",
    description: "A smoker cooks food twice as fast (100 ticks) and refuses ores.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const f = t.at(2, 0, 0);
      await t.cmd(`/setblock ${coords(f)} minecraft:smoker[facing=west]{Items:[${item("minecraft:beef", 1, 0)},${item("minecraft:coal", 1, 1)}]}`);
      t.check("cooked beef in about 5 s", await t.until(async () => (await blockItems(t, f)).includes("cooked_beef"), { timeout: 7500, interval: 250 }));
      const g = t.at(-2, 0, 0);
      await t.cmd(`/setblock ${coords(g)} minecraft:smoker[facing=east]{Items:[${item("minecraft:raw_iron", 1, 0)},${item("minecraft:coal", 1, 1)}]}`);
      await t.sleep(1500);
      t.check("ores do not smelt", await t.isBlock(g, "minecraft:smoker[lit=false]"));
    },
  },

  "campfires": {
    name: "Campfires",
    description: "Raw food placed on a lit campfire cooks in 30 seconds and pops off; campfires hurt what stands on them.",
    weight: 0.3,
    timeout: 80000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const c = t.at(2, 0, 0);
      await t.setblock(c, "minecraft:campfire[lit=true]");
      await t.hold(bot, "minecraft:beef");
      await bot.lookAt(c.offset(0.5, 0.5, 0.5), true);
      require("../../lib/play").placeRaw(bot, c, 1);
      t.check("the beef goes on the fire", await t.until(async () => (await blockItems(t, c)).includes("beef"), { timeout: 2000 }));
      await t.tp(bot, t.at(-8, 0, 8));
      t.check("and comes off cooked after 30 s", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:cooked_beef"}}')) >= 1, { timeout: 50000, interval: 500 }));
    },
  },
});
