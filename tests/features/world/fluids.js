const { section } = require("../../lib/define");
const { waitState, countBlocks, coords } = require("../../lib/world");

const lvl = (fluid, level) => `minecraft:${fluid}[level=${level}]`;

module.exports = section("world", "fluids", {
  "water-flow": {
    name: "Water flow",
    description: "Water spreads 7 blocks across a flat floor, one level weaker per block, every 5 ticks.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-5, 0, 0), "minecraft:water");
      t.check("one block out it is level 1", await waitState(t, t.at(-4, 0, 0), lvl("water", 1), 2000));
      t.check("seven blocks out it is level 7", await waitState(t, t.at(2, 0, 0), lvl("water", 7), 4000));
      await t.sleep(1000);
      t.check("and it stops there", await t.isBlock(t.at(3, 0, 0), "minecraft:air"));
    },
  },

  "lava-flow": {
    name: "Lava flow",
    description: "In the Overworld lava spreads 3 blocks (two levels per block) every 30 ticks.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-5, 0, 0), "minecraft:lava");
      await t.sleep(700);
      t.check("it has not spread after 14 ticks (lava waits 30)", await t.isBlock(t.at(-4, 0, 0), "minecraft:air"));
      t.check("it reaches 3 blocks out (level 6)", await waitState(t, t.at(-2, 0, 0), lvl("lava", 6), 8000));
      await t.sleep(2000);
      t.check("and no further", await t.isBlock(t.at(-1, 0, 0), "minecraft:air"));
    },
  },

  "water-source-creation": {
    name: "Infinite water sources",
    description: "Flowing water between two sources, over a solid block, becomes a source itself (water_source_conversion).",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-1, 0, 0), "minecraft:water");
      await t.setblock(t.at(1, 0, 0), "minecraft:water");
      t.check("the gap between becomes a source", await waitState(t, t.at(0, 0, 0), lvl("water", 0), 3000));
    },
  },

  "lava-water-interaction": {
    name: "Lava meeting water",
    description: "Water reaching a lava source makes obsidian; water reaching flowing lava makes cobblestone; lava flowing down onto water makes stone; lava above soul soil beside blue ice makes basalt.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-6, 0, -4), "minecraft:lava");
      await t.setblock(t.at(-4, 0, -4), "minecraft:water");
      t.check("water + lava source = obsidian", await waitState(t, t.at(-6, 0, -4), "minecraft:obsidian", 4000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:water");
      await t.cmd(`/setblock ${coords(t.at(-3, 0, 0))} minecraft:lava[level=2]`);
      t.check("water + flowing lava = cobblestone", await waitState(t, t.at(-3, 0, 0), "minecraft:cobblestone", 3000));
      await t.setblock(t.at(4, 0, -4), "minecraft:water");
      await t.setblock(t.at(4, 2, -4), "minecraft:lava");
      t.check("lava falling onto water = stone", await waitState(t, t.at(4, 0, -4), "minecraft:stone", 4000));
      await t.setblock(t.at(4, -1, 3), "minecraft:soul_soil");
      await t.setblock(t.at(5, 0, 3), "minecraft:blue_ice");
      await t.setblock(t.at(4, 2, 3), "minecraft:lava");
      t.check("lava over soul soil beside blue ice = basalt", await waitState(t, t.at(4, 0, 3), "minecraft:basalt", 6000));
      await t.fill(t.at(-8, 0, -6), t.at(8, 3, 6), "minecraft:air");
    },
  },

  "waterlogging": {
    name: "Waterlogging",
    description: "Waterloggable blocks hold water (waterlogged=true) and act as a source that flows out of them; emptying a bucket into one waterlogs it.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_slab[type=bottom,waterlogged=true]");
      t.check("water flows out of a waterlogged slab", await waitState(t, t.at(3, 0, 0), "minecraft:water", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:oak_fence");
      await t.hold(bot, "minecraft:water_bucket");
      await bot.lookAt(t.at(-2, 0, 0).offset(0.5, 0.5, 0.5), true);
      bot.activateItem();
      t.check("a water bucket waterlogs a fence", await waitState(t, t.at(-2, 0, 0), "minecraft:oak_fence[waterlogged=true]", 2000));
    },
  },

  "bubble-columns": {
    name: "Bubble columns",
    description: "Water over soul sand becomes an upward bubble column (drag=false); over magma a downward one (drag=true).",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-3, -1, 0), "minecraft:soul_sand");
      await t.fill(t.at(-3, 0, 0), t.at(-3, 2, 0), "minecraft:water");
      await t.setblock(t.at(3, -1, 0), "minecraft:magma_block");
      await t.fill(t.at(3, 0, 0), t.at(3, 2, 0), "minecraft:water");
      t.check("soul sand: upward column to the top", await waitState(t, t.at(-3, 2, 0), "minecraft:bubble_column[drag=false]", 3000));
      t.check("magma: downward column", await waitState(t, t.at(3, 2, 0), "minecraft:bubble_column[drag=true]", 3000));
    },
  },

  "fluid-pickup-place": {
    name: "Buckets",
    description: "An empty bucket takes up a source (leaving air, giving a water bucket); a full bucket places a source and empties.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const hole = t.at(1, -1, 0);
      await t.setblock(t.at(1, -2, 0), "minecraft:stone");
      await t.setblock(hole, "minecraft:water");
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await t.hold(bot, "minecraft:bucket");
      await bot.lookAt(hole.offset(0.5, 0.9, 0.5), true);
      bot.activateItem();
      t.check("the source is taken up", await waitState(t, hole, "minecraft:air", 2000));
      t.check("into a water bucket", await t.until(async () => (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:water_bucket", { bot })).has("commands.execute.conditional.pass"), { timeout: 2000 }));
      await t.sleep(300);
      await bot.lookAt(hole.offset(0.5, 0.1, 0.5), true);
      bot.activateItem();
      const ok = await waitState(t, hole, lvl("water", 0), 2000);
      t.check("and placed back as a source", ok);
      t.check("leaving an empty bucket", await t.until(async () => (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:bucket", { bot })).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    },
  },

  "lava-fire": {
    name: "Lava starts fires",
    description: "Lava's random ticks set fire to flammable blocks near it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.cmd("/gamerule random_tick_speed 300");
      t.onCleanup(() => t.cmd("/gamerule random_tick_speed 3"));
      await t.fill(t.at(-2, 0, -2), t.at(2, 0, 2), "minecraft:oak_planks");
      await t.setblock(t.at(0, 0, 0), "minecraft:lava");
      const fire = await t.until(async () => (await countBlocks(t, t.at(-3, 0, -3), t.at(3, 3, 3), "minecraft:fire")) > 0, { timeout: 20000, interval: 250 });
      t.check("fire appears around the lava", !!fire);
      await t.cmd("/gamerule random_tick_speed 3");
      await t.fill(t.at(-4, 0, -4), t.at(4, 3, 4), "minecraft:air");
    },
  },
});
