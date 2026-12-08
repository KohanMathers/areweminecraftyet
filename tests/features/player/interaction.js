const { section } = require("../../lib/define");
const packets = require("../../lib/packets");
const { ACTION, FACE, action, placeRaw, within, count, itemCount } = require("../../lib/play");
const { health } = require("../../lib/entity");

async function survivor(t) {
  const bot = await t.bot("A", { gamemode: "survival" });
  await t.until(() => bot.game.gameMode === "survival", { timeout: 2000 });
  return bot;
}

module.exports = section("player", "interaction", {
  "creative-breaking": {
    name: "Creative Block Breaking",
    description: "In creative a single start-digging action removes the block at once, with no drop.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const pos = t.at(2, 0, 0);
      await t.setblock(pos, "minecraft:stone");
      action(bot, ACTION.start, pos, FACE.up);
      t.check("block is removed at once", await t.waitBlock(pos, "air", 1500), t.blockName(pos));
      await t.sleep(500);
      t.equal("nothing drops", t.entities("item", { near: pos, radius: 3 }).length, 0);
    },
  },

  "survival-digging": {
    name: "Survival Digging & Drops",
    description: "Survival digging takes the block's time for the tool used, and drops what its loot table gives only with a correct tool.",
    weight: 0.5,
    timeout: 60000,
    async run(t) {
      const bot = await survivor(t);
      const dirt = t.at(1, 0, 0);
      await t.setblock(dirt, "minecraft:dirt");
      let started = Date.now();
      const dug = await within(bot.dig(t.block(dirt), true), 5000);
      const dirtTime = (Date.now() - started) / 1000;
      t.check("dirt breaks by hand", dug.ok && t.blockName(dirt) === "air", dug.error);
      t.near("in 0.75 s", dirtTime, 0.75, 0.35);
      t.check("and drops dirt", await t.until(() => itemCount(bot, "dirt") > 0 || t.entities("item", { near: dirt, radius: 3 }).length, { timeout: 3000 }));

      const stone = t.at(-1, 0, 0);
      await t.setblock(stone, "minecraft:stone");
      await t.hold(bot, "minecraft:wooden_pickaxe");
      started = Date.now();
      const mined = await within(bot.dig(t.block(stone), true), 5000);
      const stoneTime = (Date.now() - started) / 1000;
      t.check("stone breaks with a pickaxe", mined.ok && t.blockName(stone) === "air", mined.error);
      t.near("in 1.15 s with wood", stoneTime, 1.15, 0.4);
      t.check("and drops cobblestone", await t.until(() => itemCount(bot, "cobblestone") > 0, { timeout: 3000 }));

      const bare = t.at(0, 0, 2);
      await t.setblock(bare, "minecraft:stone");
      bot.setQuickBarSlot((bot.quickBarSlot + 4) % 9);
      const before = new Set(Object.keys(bot.entities));
      const punched = await within(bot.dig(t.block(bare), true), 12000);
      await t.sleep(800);
      t.check("stone breaks by hand too", punched.ok && t.blockName(bare) === "air", punched.error);
      const drops = t.entities("item", { near: bare, radius: 3 }).filter(e => !before.has(String(e.id)));
      t.equal("but drops nothing", drops.length + itemCount(bot, "stone") + itemCount(bot, "cobblestone") - 1, 0);
    },
  },

  "dig-time-validation": {
    name: "Dig Time Validation",
    description: "The server times digging itself (ServerPlayerGameMode): finishing a block too soon is refused and the block put back.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      const pos = t.at(2, 0, 0);
      await t.setblock(pos, "minecraft:obsidian");
      await bot.lookAt(pos.offset(0.5, 0.5, 0.5), true);
      action(bot, ACTION.start, pos, FACE.up);
      await t.sleep(100);
      action(bot, ACTION.finish, pos, FACE.up);
      await t.sleep(1000);
      t.equal("obsidian is still there", t.blockName(pos), "obsidian");
      t.equal("and nothing dropped", t.entities("item", { near: pos, radius: 3 }).length, 0);
      const punch = t.at(-2, 0, 0);
      await t.setblock(punch, "minecraft:dirt");
      await bot.lookAt(punch.offset(0.5, 0.5, 0.5), true);
      action(bot, ACTION.start, punch, FACE.up);
      await t.sleep(400);
      t.equal("a single punch does not break dirt in 26.3", t.blockName(punch), "dirt");
      action(bot, ACTION.abort, punch, FACE.up);
    },
  },

  "block-placing": {
    name: "Block Placing",
    description: "Using a block item on a face places the block there (in survival using one item), acknowledged with the action's sequence number.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.hold(bot, "minecraft:oak_planks", 3);
      const ground = t.block(t.at(2, -1, 0));
      const acks = t.capture(bot, ["acknowledge_player_digging"]);
      const placed = await within(bot.placeBlock(ground, { x: 0, y: 1, z: 0 }), 3000);
      t.check("block appears", placed.ok && (await t.waitBlock(t.at(2, 0, 0), "oak_planks", 2000)), placed.error);
      t.check("placement is acknowledged", !!(await acks.wait("acknowledge_player_digging", null, 2000)));
      acks.stop();
      t.equal("one item used", await count(t, bot, "minecraft:oak_planks"), 2);
      const inside = t.at(0, 0, 0);
      await bot.lookAt(inside.offset(0.5, -0.5, 0.5), true);
      placeRaw(bot, t.at(0, -1, 0), FACE.up);
      await t.sleep(600);
      t.check("cannot place inside a player", t.blockName(inside) !== "oak_planks", t.blockName(inside));
    },
  },

  "placement-orientation": {
    name: "Placement Orientation",
    description: "Placed blocks take their state from the context: log axis from the face, stairs and furnaces from the player's facing, slabs from the hit half, torches on walls.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      const wall = t.at(3, 0, 0);
      await t.setblock(wall, "minecraft:stone");
      await t.hold(bot, "minecraft:oak_log");
      await within(bot.placeBlock(t.block(wall), { x: -1, y: 0, z: 0 }), 3000);
      const log = await t.waitBlock(t.at(2, 0, 0), "oak_log", 2000);
      t.equal("log on a side face lies along x", log?.getProperties().axis, "x");

      await t.tp(bot, t.at(0, 0, 0));
      await bot.look(-Math.PI / 2, 0, true);
      await t.sleep(200);
      await t.hold(bot, "minecraft:oak_stairs");
      placeRaw(bot, t.at(1, -1, 2), FACE.up);
      const stairs = await t.waitBlock(t.at(1, 0, 2), "oak_stairs", 2000);
      t.equal("stairs face the way the player looks", stairs?.getProperties().facing, "east");

      await t.hold(bot, "minecraft:furnace");
      placeRaw(bot, t.at(1, -1, -2), FACE.up);
      const furnace = await t.waitBlock(t.at(1, 0, -2), "furnace", 2000);
      t.equal("furnaces face the player", furnace?.getProperties().facing, "west");

      await t.hold(bot, "minecraft:torch");
      await within(bot.placeBlock(t.block(wall), { x: 0, y: 0, z: 1 }), 3000);
      const torch = await t.waitBlock(t.at(3, 0, 1), "wall_torch", 2000);
      t.equal("torch on a wall becomes a wall torch facing out", torch?.getProperties().facing, "south");
    },
  },

  "reach-limit": {
    name: "Block Reach Limit",
    description: "Using or breaking blocks beyond the player's block interaction range (4.5, plus vanilla's leeway) is ignored.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      await t.hold(bot, "minecraft:stone", 4);
      const far = t.at(9, -1, 0);
      placeRaw(bot, far, FACE.up);
      await t.sleep(800);
      t.check("placing 9 blocks away is refused", t.blockName(t.at(9, 0, 0)) === "air", t.blockName(t.at(9, 0, 0)));
      const near = t.at(2, -1, 0);
      await bot.lookAt(near.offset(0.5, 1, 0.5), true);
      placeRaw(bot, near, FACE.up);
      t.check("placing 2 blocks away works", await t.waitBlock(t.at(2, 0, 0), "stone", 2000));
      await t.setblock(t.at(9, 0, 0), "minecraft:dirt");
      action(bot, ACTION.start, t.at(9, 0, 0), FACE.up);
      await t.sleep(1500);
      action(bot, ACTION.finish, t.at(9, 0, 0), FACE.up);
      await t.sleep(600);
      t.equal("breaking 9 blocks away is refused", t.blockName(t.at(9, 0, 0)), "dirt");
    },
  },

  "adventure-restrictions": {
    name: "Adventure Mode Restrictions",
    description: "Adventure players cannot break or place blocks unless the item's can_break/can_place_on component allows that block.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "adventure" });
      const stone = t.at(2, 0, 0);
      await t.setblock(stone, "minecraft:stone");
      await t.hold(bot, "minecraft:diamond_pickaxe");
      await within(bot.dig(t.block(stone), true), 3000);
      await t.sleep(300);
      t.check("cannot break without can_break", await t.isBlock(stone, "minecraft:stone"));
      await t.cmd('/item replace entity @s weapon.mainhand with minecraft:diamond_pickaxe[can_break={blocks:"minecraft:stone"}]');
      await t.until(() => bot.heldItem?.name === "diamond_pickaxe", { timeout: 2000 });
      const allowed = await within(bot.dig(t.block(stone), true), 4000);
      t.check("can break what can_break lists", allowed.ok && t.blockName(stone) === "air", allowed.error);
      await t.hold(bot, "minecraft:dirt", 2);
      placeRaw(bot, t.at(-2, -1, 0), FACE.up);
      await t.sleep(700);
      t.check("cannot place without can_place_on", await t.isBlock(t.at(-2, 0, 0), "minecraft:air"));
    },
  },

  "entity-reach": {
    name: "Entity Reach Limit",
    description: "Attacks on entities beyond the entity interaction range (3, plus leeway) are ignored; within reach they land.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      const far = await t.summon("minecraft:cow", t.at(8, 0, 0), "{NoAI:1b}");
      const near = await t.summon("minecraft:cow", t.at(0, 0, 2), "{NoAI:1b}");
      packets.attack(bot, far.id);
      await t.sleep(600);
      t.equal("a cow 8 blocks away is not hurt", health(far), 10);
      await bot.lookAt(near.position.offset(0, 1.5, 0), true);
      packets.attack(bot, near.id);
      t.check("a cow 2 blocks away is", await t.until(() => health(near) < 10, { timeout: 2000 }), health(near));
    },
  },

  "item-cooldowns": {
    name: "Item Cooldowns",
    description: "Items with a use cooldown (ender pearls, chorus fruit, shields after an axe, wind charges) send Set Cooldown and cannot be used until it ends.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      await t.hold(bot, "minecraft:ender_pearl", 4);
      const cooldowns = t.capture(bot, ["set_cooldown"]);
      bot.activateItem();
      const cooldown = await cooldowns.wait("set_cooldown", null, 2000);
      t.check("throwing a pearl starts a cooldown", !!cooldown);
      t.equal("of 20 ticks", cooldown?.cooldownTicks ?? cooldown?.ticks, 20);
      const left = await count(t, bot, "minecraft:ender_pearl");
      bot.activateItem();
      await t.sleep(300);
      t.equal("using it again during the cooldown does nothing", await count(t, bot, "minecraft:ender_pearl"), left);
      cooldowns.stop();
    },
  },
});
