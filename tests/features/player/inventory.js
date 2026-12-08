const { section } = require("../../lib/define");
const { ACTION, MODE, action, rawClick, count, inSlot } = require("../../lib/play");

const SLOT = { result: 0, grid: [1, 2, 3, 4], head: 5, chest: 6, legs: 7, feet: 8, main: 9, hotbar: 36, offhand: 45 };

async function survivor(t, suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  await t.cmd("/clear @s", { bot });
  await t.until(() => bot.inventory.items().length === 0, { timeout: 2000 });
  return bot;
}

async function click(t, bot, slot, button, mode) {
  rawClick(bot, slot, button, mode);
  await t.sleep(250);
}

module.exports = section("player", "inventory", {
  "creative-inventory": {
    name: "Creative inventory",
    description: "Creative players set any slot directly (Set Creative Mode Slot) and drop items from the creative menu; other game modes are refused.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.cmd("/clear @s");
      const Item = require("prismarine-item")(bot.registry);
      await bot.creative.setInventorySlot(SLOT.hotbar + 2, new Item(bot.registry.itemsByName.diamond_block.id, 5));
      t.check("a creative player sets a slot", await t.until(() => inSlot(t, bot, "hotbar.2", "minecraft:diamond_block[count=5]"), { timeout: 2000 }));
      bot._client.write("set_creative_slot", { slot: -1, item: Item.toNotch(new Item(bot.registry.itemsByName.emerald.id, 3)) });
      t.check("slot -1 drops the item into the world", !!(await t.until(() => t.entities("item", { near: bot.entity.position, radius: 4 }).length, { timeout: 2000 })));
      await t.cmd("/gamemode survival");
      await t.until(() => bot.game.gameMode === "survival", { timeout: 2000 });
      bot._client.write("set_creative_slot", { slot: SLOT.hotbar + 3, item: Item.toNotch(new Item(bot.registry.itemsByName.diamond.id, 64)) });
      await t.sleep(500);
      t.check("survival players are refused", !(await inSlot(t, bot, "hotbar.3", "minecraft:diamond")));
    },
  },

  "inventory-clicks": {
    name: "Inventory clicks",
    description: "Left and right clicks pick up, place, split, merge and swap stacks (Click Container mode 0), validated by the server.",
    weight: 0.4,
    async run(t) {
      const bot = await survivor(t);
      await t.give(bot, "minecraft:diamond", 10);
      await click(t, bot, SLOT.hotbar, 0, MODE.click);
      await click(t, bot, SLOT.main + 2, 0, MODE.click);
      t.check("left click moves a whole stack", await inSlot(t, bot, "inventory.2", "minecraft:diamond[count=10]"));
      await click(t, bot, SLOT.main + 2, 1, MODE.click);
      await click(t, bot, SLOT.main + 5, 0, MODE.click);
      t.check("right click picks up half", await inSlot(t, bot, "inventory.2", "minecraft:diamond[count=5]") && await inSlot(t, bot, "inventory.5", "minecraft:diamond[count=5]"));
      await click(t, bot, SLOT.main + 5, 0, MODE.click);
      await click(t, bot, SLOT.main + 8, 1, MODE.click);
      t.check("right click with a stack places one", await inSlot(t, bot, "inventory.8", "minecraft:diamond[count=1]"));
      await click(t, bot, SLOT.main + 2, 0, MODE.click);
      t.check("placing onto the same item merges", await inSlot(t, bot, "inventory.2", "minecraft:diamond[count=9]"));
      await t.give(bot, "minecraft:emerald", 3);
      await click(t, bot, SLOT.main + 8, 0, MODE.click);
      const emeraldSlot = bot.inventory.findInventoryItem(bot.registry.itemsByName.emerald.id)?.slot;
      await click(t, bot, emeraldSlot, 0, MODE.click);
      t.check("placing onto a different item swaps", await inSlot(t, bot, `container.${emeraldSlot >= 36 ? emeraldSlot - 36 : emeraldSlot}`, "minecraft:diamond"));
      await click(t, bot, SLOT.main + 20, 0, MODE.click);
      t.equal("nothing is lost or duplicated", [await count(t, bot, "minecraft:diamond"), await count(t, bot, "minecraft:emerald")], [10, 3]);
    },
  },

  "shift-click": {
    name: "Shift-click",
    description: "Shift-clicking moves stacks between the hotbar and main inventory, and armour into its slot (mode 1).",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.give(bot, "minecraft:cobblestone", 20);
      await click(t, bot, SLOT.hotbar, 0, MODE.shift);
      t.check("hotbar to main inventory", await inSlot(t, bot, "inventory.0", "minecraft:cobblestone[count=20]"));
      await click(t, bot, SLOT.main, 0, MODE.shift);
      t.check("main inventory to hotbar", await inSlot(t, bot, "hotbar.0", "minecraft:cobblestone[count=20]"));
      await t.give(bot, "minecraft:iron_boots");
      const boots = bot.inventory.findInventoryItem(bot.registry.itemsByName.iron_boots.id).slot;
      await click(t, bot, boots, 0, MODE.shift);
      t.check("armour goes to its slot", await inSlot(t, bot, "armor.feet", "minecraft:iron_boots"));
    },
  },

  "number-key-swap": {
    name: "Number key swap",
    description: "Pressing 1-9 or F over a slot swaps it with that hotbar slot or the offhand (mode 2).",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      await t.cmd("/item replace entity @s inventory.4 with minecraft:gold_ingot 6");
      await t.sleep(300);
      await click(t, bot, SLOT.main + 4, 3, MODE.swap);
      t.check("swaps into hotbar slot 4 (button 3)", await inSlot(t, bot, "hotbar.3", "minecraft:gold_ingot[count=6]"));
      await click(t, bot, SLOT.hotbar + 3, 40, MODE.swap);
      t.check("button 40 swaps with the offhand", await inSlot(t, bot, "weapon.offhand", "minecraft:gold_ingot[count=6]"));
    },
  },

  "middle-click-clone": {
    name: "Middle-click clone",
    description: "Creative players clone a full stack onto the cursor with the middle button (mode 3); survival players cannot.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.cmd("/clear @s");
      await t.cmd("/item replace entity @s hotbar.0 with minecraft:redstone 1");
      await t.sleep(300);
      await click(t, bot, SLOT.hotbar, 2, MODE.clone);
      await click(t, bot, SLOT.main + 1, 0, MODE.click);
      t.check("creative: a full stack is cloned", await inSlot(t, bot, "inventory.1", "minecraft:redstone[count=64]"));
    },
  },

  "item-drop": {
    name: "Dropping items",
    description: "Q drops one, Ctrl+Q the stack (Player Action), and throwing from a window (mode 4) or outside it drops too, as item entities with pickup delay.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.give(bot, "minecraft:apple", 10);
      bot.setQuickBarSlot(0);
      action(bot, ACTION.drop);
      await t.sleep(400);
      t.equal("Q drops one", await count(t, bot, "minecraft:apple"), 9);
      const dropped = t.entities("item", { near: bot.entity.position, radius: 5 });
      t.check("as an item entity", dropped.length > 0);
      await click(t, bot, SLOT.hotbar, 0, MODE.throw);
      t.equal("throwing from the window drops one", await count(t, bot, "minecraft:apple"), 8);
      await click(t, bot, SLOT.hotbar, 1, MODE.throw);
      t.equal("Ctrl-throwing drops the stack", await count(t, bot, "minecraft:apple"), 0);
      await t.give(bot, "minecraft:apple", 4);
      action(bot, ACTION.dropAll);
      await t.sleep(400);
      t.equal("Ctrl+Q drops the stack", await count(t, bot, "minecraft:apple"), 0);
      await t.give(bot, "minecraft:apple", 2);
      await click(t, bot, SLOT.hotbar, 0, MODE.click);
      await click(t, bot, -999, 0, MODE.click);
      t.equal("clicking outside the window drops the cursor", await count(t, bot, "minecraft:apple"), 0);
      await t.sleep(300);
      t.check("dropped items are not picked straight back up", (await count(t, bot, "minecraft:apple")) === 0);
    },
  },

  "offhand-swap": {
    name: "Offhand swap",
    description: "F swaps the main hand and offhand (Player Action 7); watchers are sent entity event 55 to swap the items themselves.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      await t.give(bot, "minecraft:shield");
      bot.setQuickBarSlot(0);
      await t.until(() => watcher.players[bot.username]?.entity, { timeout: 3000 });
      const seen = t.capture(watcher, ["entity_status", "entity_equipment"]);
      action(bot, ACTION.swapHands);
      t.check("the item moves to the offhand", await t.until(() => inSlot(t, bot, "weapon.offhand", "minecraft:shield"), { timeout: 2000 }));
      t.check("watchers get entity event 55 (swap hands)", !!(await seen.wait("entity_status", d => d.entityId === bot.entity.id && d.entityStatus === 55, 2000)));
      t.check("rather than a Set Equipment packet", !seen.first("entity_equipment", d => d.entityId === bot.entity.id));
      action(bot, ACTION.swapHands);
      t.check("and back", await t.until(() => inSlot(t, bot, "weapon.mainhand", "minecraft:shield"), { timeout: 2000 }));
      seen.stop();
    },
  },

  "hotbar-selection": {
    name: "Hotbar selection",
    description: "Set Carried Item changes the held slot; the server uses it for the main hand and shows it to others; out-of-range slots are ignored.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      await t.cmd("/item replace entity @s hotbar.5 with minecraft:golden_sword");
      await t.sleep(300);
      bot.setQuickBarSlot(5);
      t.check("the main hand follows the selected slot", await t.until(() => inSlot(t, bot, "weapon.mainhand", "minecraft:golden_sword"), { timeout: 2000 }));
      bot._client.write("held_item_slot", { slotId: 12 });
      await t.sleep(300);
      t.check("an out-of-range slot is ignored", await inSlot(t, bot, "weapon.mainhand", "minecraft:golden_sword") && !bot._client.ended);
      const seen = t.capture(bot, ["held_item_slot"]);
      await t.cmd("/item replace entity @s hotbar.1 with minecraft:stick");
      bot.setQuickBarSlot(1);
      await t.sleep(300);
      t.check("switching away works", await inSlot(t, bot, "weapon.mainhand", "minecraft:stick"));
      seen.stop();
    },
  },

  "pick-block": {
    name: "Pick block",
    description: "Middle-clicking a block (Pick Item From Block) selects it from the inventory, or in creative creates it in the hand.",
    weight: 0.2,
    since: "1.21.4",
    async run(t) {
      const bot = await t.bot("A");
      await t.cmd("/clear @s");
      const pos = t.at(2, 0, 0);
      await t.setblock(pos, "minecraft:gold_block");
      bot._client.write("pick_item_from_block", { position: pos, includeData: false });
      t.check("creative: the block appears in the hand", await t.until(() => inSlot(t, bot, "weapon.mainhand", "minecraft:gold_block"), { timeout: 2000 }));
      await t.cmd("/gamemode survival");
      await t.cmd("/clear @s");
      await t.cmd("/item replace entity @s inventory.10 with minecraft:gold_block 3");
      await t.sleep(300);
      bot._client.write("pick_item_from_block", { position: pos, includeData: false });
      t.check("survival: it is moved from the inventory to the hand", await t.until(() => inSlot(t, bot, "weapon.mainhand", "minecraft:gold_block[count=3]"), { timeout: 2000 }));
      await t.cmd("/clear @s");
      bot._client.write("pick_item_from_block", { position: pos, includeData: false });
      await t.sleep(400);
      t.check("survival without it: nothing is created", !(await inSlot(t, bot, "weapon.mainhand", "minecraft:gold_block")));
    },
  },

  "armor-equip": {
    name: "Equipping armour",
    description: "Using armour equips it (swapping with what is worn), armour slots only accept fitting items, and others see it.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      const seen = t.capture(watcher, ["entity_equipment"]);
      await t.give(bot, "minecraft:iron_helmet");
      bot.setQuickBarSlot(0);
      bot.activateItem();
      t.check("using a helmet equips it", await t.until(() => inSlot(t, bot, "armor.head", "minecraft:iron_helmet"), { timeout: 2000 }));
      t.check("others see it", !!(await seen.wait("entity_equipment", d => d.entityId === bot.entity.id, 2000)));
      await t.cmd("/item replace entity @s hotbar.0 with minecraft:diamond_helmet");
      await t.sleep(300);
      bot.activateItem();
      t.check("using another swaps them", await t.until(() => inSlot(t, bot, "armor.head", "minecraft:diamond_helmet"), { timeout: 2000 }) && await inSlot(t, bot, "hotbar.0", "minecraft:iron_helmet"));
      await t.cmd("/item replace entity @s hotbar.1 with minecraft:dirt");
      await t.sleep(300);
      await click(t, bot, SLOT.hotbar + 1, 0, MODE.click);
      await click(t, bot, SLOT.chest, 0, MODE.click);
      t.check("an armour slot refuses dirt", !(await inSlot(t, bot, "armor.chest", "minecraft:dirt")));
      await click(t, bot, SLOT.hotbar + 1, 0, MODE.click);
      seen.stop();
    },
  },

  "crafting-grid": {
    name: "Crafting (inventory grid)",
    description: "The 2x2 grid shows the matching recipe's result, taking it consumes the ingredients, and shift-click crafts as many as possible.",
    weight: 0.4,
    async run(t) {
      const bot = await survivor(t);
      await t.give(bot, "minecraft:oak_planks", 8);
      const result = t.capture(bot, ["set_slot"]);
      const planks = () => bot.inventory.findInventoryItem(bot.registry.itemsByName.oak_planks.id).slot;
      await click(t, bot, planks(), 0, MODE.click);
      for (const slot of SLOT.grid) await click(t, bot, slot, 1, MODE.click);
      await click(t, bot, SLOT.main + 20, 0, MODE.click);
      t.check("the result slot shows a crafting table", !!(await result.wait("set_slot", d => d.slot === SLOT.result && d.item && d.item.itemId === bot.registry.itemsByName.crafting_table.id, 2000)));
      await click(t, bot, SLOT.result, 0, MODE.shift);
      t.equal("shift-clicking the result crafts one per set of ingredients", await count(t, bot, "minecraft:crafting_table"), 1);
      t.equal("the ingredients are used", await count(t, bot, "minecraft:oak_planks"), 4);
      await t.give(bot, "minecraft:oak_log", 2);
      const log = bot.inventory.findInventoryItem(bot.registry.itemsByName.oak_log.id).slot;
      await click(t, bot, log, 0, MODE.click);
      await click(t, bot, SLOT.grid[0], 0, MODE.click);
      await click(t, bot, SLOT.result, 0, MODE.shift);
      t.equal("shift-click crafts as many as possible (2 logs -> 8 planks)", await count(t, bot, "minecraft:oak_planks"), 12);
      result.stop();
    },
  },

  "bundle-items": {
    name: "Bundles",
    description: "Left-clicking items onto a bundle stores them (up to its weight limit), right-clicking it takes one stack out, and Select Bundle Item picks which.",
    weight: 0.2,
    since: "1.21.2",
    async run(t) {
      const bot = await survivor(t);
      await t.cmd("/item replace entity @s inventory.0 with minecraft:bundle");
      await t.cmd("/item replace entity @s inventory.1 with minecraft:arrow 16");
      await t.cmd("/item replace entity @s inventory.2 with minecraft:ender_pearl 16");
      await t.sleep(300);
      await click(t, bot, SLOT.main + 1, 0, MODE.click);
      await click(t, bot, SLOT.main, 0, MODE.click);
      t.check("left-clicking a bundle with a stack stores it", await inSlot(t, bot, "inventory.0", 'minecraft:bundle[bundle_contents~{items:{contains:[{items:"minecraft:arrow"}]}}]') || (!(await inSlot(t, bot, "inventory.1", "minecraft:arrow")) && !(await inSlot(t, bot, "player.cursor", "*"))));
      await click(t, bot, SLOT.main + 2, 0, MODE.click);
      await click(t, bot, SLOT.main, 0, MODE.click);
      await click(t, bot, SLOT.main + 2, 0, MODE.click);
      t.check("only what fits goes in (12 pearls beside 16 arrows)", await inSlot(t, bot, "inventory.2", "minecraft:ender_pearl[count=4]"));
      bot._client.write("select_bundle_item", { slotId: SLOT.main, selectedItemIndex: 1 });
      await t.sleep(200);
      await click(t, bot, SLOT.main, 1, MODE.click);
      await click(t, bot, SLOT.main + 3, 0, MODE.click);
      t.check("right-clicking the bundle takes out the selected stack", await inSlot(t, bot, "inventory.3", "minecraft:arrow[count=16]"));
    },
  },

  "cursor-sync": {
    name: "Inventory resync",
    description: "Clicks the server disagrees with (stale state ids, wrong predicted contents) are corrected by resending the window, never trusted.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.give(bot, "minecraft:stick", 1);
      const fixes = t.capture(bot, ["window_items", "set_slot"]);
      bot._client.write("window_click", {
        windowId: 0,
        stateId: 99999,
        slot: SLOT.main + 3,
        mouseButton: 0,
        mode: MODE.click,
        changedSlots: [{ location: SLOT.main + 3, item: { itemId: bot.registry.itemsByName.diamond_block.id, itemCount: 64, components: [], removeComponents: [] } }],
        cursorItem: undefined,
      });
      t.check("the server resends the inventory", !!(await t.until(() => fixes.events.length, { timeout: 2000 })));
      t.check("the client's claim is not trusted", !(await inSlot(t, bot, "container.*", "minecraft:diamond_block")));
      t.equal("the real items are untouched", await count(t, bot, "minecraft:stick"), 1);
      fixes.stop();
    },
  },
});
