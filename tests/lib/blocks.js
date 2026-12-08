const data = require("minecraft-data")(require("./harness").VERSION);
const { placeRaw, rawClick, MODE, FACE } = require("./play");
const { vec } = require("./harness");

const MENUS = ["generic_9x1", "generic_9x2", "generic_9x3", "generic_9x4", "generic_9x5", "generic_9x6", "generic_3x3",
  "crafter_3x3", "anvil", "beacon", "blast_furnace", "brewing_stand", "crafting", "enchantment", "furnace", "grindstone",
  "hopper", "lectern", "loom", "merchant", "shulker_box", "smithing", "smoker", "cartography_table", "stonecutter"];

const itemName = item => (item && item.itemCount > 0 ? data.items[item.itemId]?.name ?? null : null);

async function open(t, bot, pos, { face = FACE.up, timeout = 2500 } = {}) {
  const p = vec(pos);
  const win = { id: null, type: null, menu: null, title: null, slots: new Map(), properties: new Map() };
  const onOpen = d => {
    if (win.id !== null) return;
    win.id = d.windowId;
    win.type = d.inventoryType;
    win.menu = MENUS[d.inventoryType] ?? null;
    win.title = JSON.stringify(d.windowTitle);
  };
  const onItems = d => {
    if (d.windowId !== win.id) return;
    win.slots = new Map(d.items.map((item, i) => [i, item]));
  };
  const onSlot = d => {
    if (d.windowId === win.id) win.slots.set(d.slot, d.item);
  };
  const onProp = d => {
    if (d.windowId === win.id) win.properties.set(d.property, d.value);
  };
  bot._client.on("open_window", onOpen);
  bot._client.on("window_items", onItems);
  bot._client.on("set_slot", onSlot);
  bot._client.on("craft_progress_bar", onProp);
  win.stop = () => {
    bot._client.removeListener("open_window", onOpen);
    bot._client.removeListener("window_items", onItems);
    bot._client.removeListener("set_slot", onSlot);
    bot._client.removeListener("craft_progress_bar", onProp);
  };
  win.close = () => {
    if (win.id !== null) bot._client.write("close_window", { windowId: win.id });
    win.stop();
  };
  win.item = slot => itemName(win.slots.get(slot));
  win.count = slot => win.slots.get(slot)?.itemCount ?? 0;
  win.click = (slot, button = 0, mode = MODE.click) => rawClick(bot, slot, button, mode, win.id);
  t.onCleanup(() => win.close());
  await bot.lookAt(p.offset(0.5, 1, 0.5), true);
  placeRaw(bot, p, face);
  const opened = await t.until(() => win.id !== null && win.slots.size > 0, { timeout });
  return opened ? win : (win.stop(), null);
}

const hotbarSlot = (own, n) => own + 27 + n;

module.exports = { MENUS, itemName, open, hotbarSlot };
