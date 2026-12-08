const { section } = require("../../lib/define");
const { open, hotbarSlot } = require("../../lib/blocks");
const { coords } = require("../../lib/world");

async function hotbar(t, bot, items) {
  for (const [i, it] of items.entries()) await t.cmd(`/item replace entity @s hotbar.${i} with ${it}`, { bot });
  await t.sleep(300);
}

async function put(t, win, own, n, to) {
  win.click(hotbarSlot(own, n));
  await t.sleep(150);
  win.click(to);
  await t.sleep(250);
}

const resultIs = (t, win, slot, name, timeout = 2000) => t.until(() => win.item(slot) === name, { timeout });

module.exports = section("blocks", "workstations", {
  "crafting-table": {
    name: "Crafting table",
    description: "A crafting table opens a 3x3 crafting menu; a recipe in the grid shows its result, and taking it uses up the ingredients.",
    weight: 0.5,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:oak_log"]);
      await t.setblock(t.at(2, 0, 0), "minecraft:crafting_table");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a crafting menu", win?.menu, "crafting");
      if (!win) return;
      await put(t, win, 10, 0, 1);
      t.check("a log in the grid shows 4 planks", await resultIs(t, win, 0, "oak_planks") && win.count(0) === 4, win.item(0));
      win.click(0);
      await t.sleep(300);
      t.check("taking them uses up the log", win.item(1) === null, win.item(1));
    },
  },

  "stonecutter": {
    name: "Stonecutter",
    description: "A stonecutter opens its menu; choosing a recipe for the input (Container Button Click) shows the result.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:stone 4"]);
      await t.setblock(t.at(2, 0, 0), "minecraft:stonecutter");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a stonecutter menu", win?.menu, "stonecutter");
      if (!win) return;
      await put(t, win, 2, 0, 0);
      bot._client.write("enchant_item", { windowId: win.id, enchantment: 0 });
      t.check("choosing the first recipe gives a result", await t.until(() => win.item(1) !== null, { timeout: 2000 }), win.item(1));
    },
  },

  "smithing-table": {
    name: "Smithing table",
    description: "A smithing table upgrades diamond gear to netherite with an upgrade template and an ingot.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:netherite_upgrade_smithing_template", "minecraft:diamond_sword", "minecraft:netherite_ingot"]);
      await t.setblock(t.at(2, 0, 0), "minecraft:smithing_table");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a smithing menu", win?.menu, "smithing");
      if (!win) return;
      await put(t, win, 4, 0, 0);
      await put(t, win, 4, 1, 1);
      await put(t, win, 4, 2, 2);
      t.check("the result is a netherite sword", await resultIs(t, win, 3, "netherite_sword"), win.item(3));
    },
  },

  "anvil": {
    name: "Anvil",
    description: "An anvil renames items (Rename Item), showing the level cost in the menu; a used anvil can chip.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "creative" });
      await hotbar(t, bot, ["minecraft:diamond_sword"]);
      await t.setblock(t.at(2, 0, 0), "minecraft:anvil[facing=north]");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("an anvil menu", win?.menu, "anvil");
      if (!win) return;
      await put(t, win, 3, 0, 0);
      bot._client.write("name_item", { name: "Parity Blade" });
      t.check("renaming shows the sword as the result", await resultIs(t, win, 2, "diamond_sword"));
      t.check("with a level cost (property 0)", await t.until(() => (win.properties.get(0) ?? 0) >= 1, { timeout: 2000 }), [...win.properties]);
      win.click(2);
      await t.sleep(200);
      win.click(hotbarSlot(3, 1));
      await t.sleep(300);
      t.check("the taken sword has the name", (await t.cmd("/data get entity @s Inventory[{Slot:1b}].components", { bot })).text.includes("Parity Blade"));
    },
  },

  "grindstone": {
    name: "Grindstone",
    description: "A grindstone strips enchantments (except curses) from an item.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ['minecraft:diamond_sword[enchantments={"minecraft:sharpness":3}]']);
      await t.setblock(t.at(2, 0, 0), "minecraft:grindstone[face=floor]");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a grindstone menu", win?.menu, "grindstone");
      if (!win) return;
      await put(t, win, 3, 0, 0);
      t.check("the result is the sword", await resultIs(t, win, 2, "diamond_sword"));
      win.click(2);
      await t.sleep(200);
      win.click(hotbarSlot(3, 1));
      await t.sleep(300);
      const taken = (await t.cmd(`/data get entity ${bot.username} Inventory[{Slot:1b}]`)).text;
      t.check("without its enchantments", taken.includes("diamond_sword") && !taken.includes("sharpness"), taken);
    },
  },

  "loom": {
    name: "Loom",
    description: "A loom applies a banner pattern in a dye colour (Container Button Click picks the pattern).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:white_banner", "minecraft:red_dye"]);
      await t.setblock(t.at(2, 0, 0), "minecraft:loom");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a loom menu", win?.menu, "loom");
      if (!win) return;
      await put(t, win, 4, 0, 0);
      await put(t, win, 4, 1, 1);
      bot._client.write("enchant_item", { windowId: win.id, enchantment: 1 });
      t.check("a patterned banner is the result", await resultIs(t, win, 3, "white_banner"), win.item(3));
    },
  },

  "cartography-table": {
    name: "Cartography table",
    description: "A cartography table zooms out a map with paper (and copies or locks it).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:map", "minecraft:paper"]);
      bot.activateItem();
      t.check("using an empty map makes a filled map", await t.until(async () => (await t.cmd("/execute if items entity @s hotbar.0 minecraft:filled_map", { bot })).has("commands.execute.conditional.pass"), { timeout: 2000 }));
      await t.setblock(t.at(2, 0, 0), "minecraft:cartography_table");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a cartography menu", win?.menu, "cartography_table");
      if (!win) return;
      await put(t, win, 3, 0, 0);
      await put(t, win, 3, 1, 1);
      t.check("map and paper give a (zoomed) map", await resultIs(t, win, 2, "filled_map"), win.item(2));
    },
  },

  "enchanting-table": {
    name: "Enchanting table",
    description: "An enchanting table offers three enchantments (costs in menu properties), up to level 30 with 15 bookshelves, and enchanting uses lapis.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/experience add @s 30 levels", { bot });
      await hotbar(t, bot, ["minecraft:diamond_sword", "minecraft:lapis_lazuli 3"]);
      const e = t.at(4, 0, 0);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) === 2 || Math.abs(dz) === 2) await t.cmd(`/setblock ${coords(e.offset(dx, 0, dz))} minecraft:bookshelf`);
      }
      await t.setblock(e, "minecraft:enchanting_table");
      await t.tp(bot, e.offset(-1, 0, 0).offset(0.5, 0, 0.5));
      const win = await open(t, bot, e);
      t.equal("an enchantment menu", win?.menu, "enchantment");
      if (!win) return;
      await put(t, win, 2, 0, 0);
      await put(t, win, 2, 1, 1);
      t.check("three offers appear", await t.until(() => [0, 1, 2].every(i => (win.properties.get(i) ?? 0) > 0), { timeout: 2000 }), [...win.properties]);
      t.equal("the third costs 30 levels with 15 bookshelves", win.properties.get(2), 30);
      bot._client.write("enchant_item", { windowId: win.id, enchantment: 0 });
      t.check("enchanting uses a lapis", await t.until(() => win.count(1) === 2, { timeout: 2000 }), win.count(1));
    },
  },

  "brewing-stand": {
    name: "Brewing stand",
    description: "A brewing stand, fuelled with blaze powder, brews water bottles and nether wart into awkward potions in 20 seconds.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const b = t.at(2, 0, 0);
      const water = '{Slot:0b,id:"minecraft:potion",count:1,components:{"minecraft:potion_contents":{potion:"minecraft:water"}}}';
      await t.cmd(`/setblock ${coords(b)} minecraft:brewing_stand{Items:[${water},{Slot:3b,id:"minecraft:nether_wart",count:1},{Slot:4b,id:"minecraft:blaze_powder",count:1}]}`);
      await t.sleep(1000);
      t.check("it starts brewing (the bottle shows in the stand)", await t.isBlock(b, "minecraft:brewing_stand[has_bottle_0=true]"));
      t.check("an awkward potion after 20 s", await t.until(async () => (await t.cmd(`/data get block ${coords(b)} Items`)).text.includes("minecraft:awkward"), { timeout: 23000, interval: 500 }));
    },
  },

  "beacon": {
    name: "Beacon",
    description: "A beacon on an iron pyramid under open sky activates (levels in its menu), and paying it an ingot with Set Beacon Effect gives players nearby the chosen effect.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await hotbar(t, bot, ["minecraft:iron_ingot"]);
      const b = t.at(3, 1, 0);
      await t.fill(t.at(2, 0, -1), t.at(4, 0, 1), "minecraft:iron_block");
      await t.setblock(b, "minecraft:beacon");
      await t.sleep(4500);
      const win = await open(t, bot, b);
      t.equal("a beacon menu", win?.menu, "beacon");
      if (!win) return;
      t.check("showing one pyramid level (property 0)", await t.until(() => win.properties.get(0) === 1, { timeout: 5000 }), [...win.properties]);
      await put(t, win, 1, 0, 0);
      bot._client.write("set_beacon_effect", { primary_effect: 0, secondary_effect: undefined });
      win.close();
      t.check("the player gets Speed", await t.until(async () => (await t.cmd("/execute if entity @s[nbt={active_effects:[{id:\"minecraft:speed\"}]}]", { bot })).has("commands.execute.conditional.pass"), { timeout: 8000, interval: 500 }));
    },
  },
});
