const { section } = require("../../lib/define");
const { waitState, fastTicks, rule } = require("../../lib/world");

async function field(t, x, z, crop) {
  await t.setblock(t.at(x, -2, z), "minecraft:stone");
  await t.setblock(t.at(x, -1, z), "minecraft:farmland[moisture=7]");
  await t.setblock(t.at(x + 1, -2, z), "minecraft:stone");
  await t.setblock(t.at(x + 1, -1, z), "minecraft:water");
  await t.setblock(t.at(x, 0, z), crop);
}

module.exports = section("world", "random-ticks", {
  "crop-growth": {
    name: "Crop growth",
    description: "Crops on hydrated farmland in light grow through their ages on random ticks (wheat to age 7, beetroot to 3).",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await field(t, -3, 0, "minecraft:wheat[age=0]");
      await field(t, 2, 0, "minecraft:beetroots[age=0]");
      await fastTicks(t);
      t.check("wheat grows to age 7", await waitState(t, t.at(-3, 0, 0), "minecraft:wheat[age=7]", 15000));
      t.check("beetroot grows to age 3", await waitState(t, t.at(2, 0, 0), "minecraft:beetroots[age=3]", 15000));
    },
  },

  "grass-spread": {
    name: "Grass and mycelium spread",
    description: "Grass spreads to lit dirt next to it, and grass under an opaque block dies back to dirt.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-1, -1, 0), "minecraft:grass_block");
      await t.setblock(t.at(0, -1, 0), "minecraft:dirt");
      await t.setblock(t.at(3, -1, 0), "minecraft:grass_block");
      await t.setblock(t.at(3, 0, 0), "minecraft:stone");
      await fastTicks(t);
      t.check("grass spreads to the dirt", await waitState(t, t.at(0, -1, 0), "minecraft:grass_block", 15000));
      t.check("smothered grass turns to dirt", await waitState(t, t.at(3, -1, 0), "minecraft:dirt", 15000));
    },
  },

  "leaf-decay": {
    name: "Leaf decay",
    description: "Leaves more than 6 blocks from a log (distance=7, not persistent) decay; leaves by a log or placed by players stay.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-3, 0, 0), "minecraft:oak_leaves[persistent=false]");
      await t.setblock(t.at(0, 0, 0), "minecraft:oak_log");
      await t.setblock(t.at(1, 0, 0), "minecraft:oak_leaves[persistent=false]");
      await t.setblock(t.at(3, 0, 3), "minecraft:oak_leaves[persistent=true]");
      t.check("a lone leaf has distance 7", await waitState(t, t.at(-3, 0, 0), "minecraft:oak_leaves[distance=7]", 2000));
      await fastTicks(t);
      t.check("and decays", await waitState(t, t.at(-3, 0, 0), "minecraft:air", 15000));
      t.check("a leaf by a log stays (distance 1)", await t.isBlock(t.at(1, 0, 0), "minecraft:oak_leaves[distance=1]"));
      t.check("a persistent leaf stays", await t.isBlock(t.at(3, 0, 3), "minecraft:oak_leaves"));
    },
  },

  "ice-snow": {
    name: "Ice and snow melting",
    description: "Ice and snow layers melt in block light above 11: ice becomes water, snow disappears.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-2, -2, 0), "minecraft:stone");
      await t.setblock(t.at(-2, -1, 0), "minecraft:ice");
      await t.setblock(t.at(-2, 0, 1), "minecraft:glowstone");
      await t.setblock(t.at(2, 0, 0), "minecraft:snow[layers=1]");
      await t.setblock(t.at(2, 0, 1), "minecraft:glowstone");
      await fastTicks(t);
      t.check("ice by glowstone melts to water", await waitState(t, t.at(-2, -1, 0), "minecraft:water", 15000));
      t.check("snow by glowstone melts away", await waitState(t, t.at(2, 0, 0), "minecraft:air", 15000));
    },
  },

  "fire-spread": {
    name: "Fire burning and spreading",
    description: "Fire on flammable blocks burns them away and spreads to flammable blocks nearby; fire on netherrack burns forever.",
    weight: 0.3,
    timeout: 150000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-4, 0, -1), t.at(-1, 0, 1), "minecraft:oak_planks");
      await t.setblock(t.at(-4, 1, 0), "minecraft:fire");
      await t.setblock(t.at(3, 0, 0), "minecraft:netherrack");
      await t.setblock(t.at(3, 1, 0), "minecraft:fire");
      t.check("the burning planks are consumed", await t.until(async () => (await t.isBlock(t.at(-4, 0, 0), "minecraft:air")) || (await t.isBlock(t.at(-4, 0, 0), "minecraft:fire")), { timeout: 30000, interval: 300 }));
      t.check("and fire spreads across the planks", await t.until(async () => {
        for (const dx of [-3, -2, -1]) for (const dz of [-1, 0, 1]) if (!(await t.isBlock(t.at(dx, 0, dz), "minecraft:oak_planks"))) return true;
        return false;
      }, { timeout: 60000, interval: 1000 }));
      t.check("fire on netherrack keeps burning", await t.isBlock(t.at(3, 1, 0), "minecraft:fire"));
      await t.fill(t.at(-6, 0, -3), t.at(4, 3, 3), "minecraft:air");
    },
  },

  "plant-growth": {
    name: "Plant growth",
    description: "Sugar cane grows to 3 tall and cactus to 3 (or 2 and a flower), bamboo grows up, kelp grows in water, on random ticks.",
    weight: 0.3,
    timeout: 150000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-5, -2, -2), t.at(5, -2, 2), "minecraft:stone");
      await t.setblock(t.at(-4, -1, 0), "minecraft:sand");
      await t.setblock(t.at(-4, -1, 1), "minecraft:water");
      await t.setblock(t.at(-4, 0, 1), "minecraft:glass");
      await t.setblock(t.at(-4, 0, 0), "minecraft:sugar_cane");
      await t.setblock(t.at(-1, -1, 0), "minecraft:sand");
      await t.setblock(t.at(-1, 0, 0), "minecraft:cactus");
      await t.setblock(t.at(2, -1, 0), "minecraft:dirt");
      await t.setblock(t.at(2, 0, 0), "minecraft:bamboo");
      await t.fill(t.at(3, -1, -1), t.at(5, 4, 1), "minecraft:glass");
      await t.setblock(t.at(4, -1, 0), "minecraft:sand");
      await t.fill(t.at(4, 0, 0), t.at(4, 3, 0), "minecraft:water");
      await t.setblock(t.at(4, 0, 0), "minecraft:kelp[age=0]");
      await fastTicks(t);
      t.check("sugar cane reaches 3 tall", await waitState(t, t.at(-4, 2, 0), "minecraft:sugar_cane", 20000));
      t.check("and no taller", await t.isBlock(t.at(-4, 3, 0), "minecraft:air"));
      t.check("cactus grows to 3 tall, or 2 with a flower", await t.until(async () => (await t.isBlock(t.at(-1, 2, 0), "minecraft:cactus")) || ((await t.isBlock(t.at(-1, 1, 0), "minecraft:cactus")) && (await t.isBlock(t.at(-1, 2, 0), "minecraft:cactus_flower"))), { timeout: 20000, interval: 300 }));
      t.check("bamboo grows", await waitState(t, t.at(2, 1, 0), "minecraft:bamboo", 20000));
      t.check("kelp grows (the old top becomes kelp_plant)", await waitState(t, t.at(4, 0, 0), "minecraft:kelp_plant", 20000));
    },
  },

  "vine-spread": {
    name: "Vine spread",
    description: "Vines grow down beneath themselves and spread along walls.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-2, 0, 3), t.at(2, 5, 3), "minecraft:stone");
      await t.setblock(t.at(0, 5, 2), "minecraft:vine[south=true]");
      await fastTicks(t);
      t.check("the vine grows downward", await waitState(t, t.at(0, 4, 2), "minecraft:vine", 20000));
    },
  },

  "copper-oxidation": {
    name: "Copper oxidation",
    description: "Copper blocks age on random ticks: copper to exposed, weathered and oxidized; waxed copper never ages.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-2, 0, 0), "minecraft:copper_block");
      await t.setblock(t.at(2, 0, 0), "minecraft:waxed_copper_block");
      await fastTicks(t, 4096);
      const aged = async () => {
        for (const stage of ["exposed", "weathered", "oxidized"]) if (await t.isBlock(t.at(-2, 0, 0), `minecraft:${stage}_copper`)) return true;
        return false;
      };
      t.check("copper ages (to exposed copper, and on)", await t.until(aged, { timeout: 30000, interval: 100 }));
      t.check("waxed copper does not age", await t.isBlock(t.at(2, 0, 0), "minecraft:waxed_copper_block"));
    },
  },

  "sapling-growth": {
    name: "Sapling growth",
    description: "Saplings with light and room advance a stage and then grow into a tree.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, -1, 0), "minecraft:dirt");
      await t.setblock(t.at(0, 0, 0), "minecraft:oak_sapling");
      await fastTicks(t);
      t.check("it grows into a tree (a log where it stood)", await waitState(t, t.at(0, 0, 0), "minecraft:oak_log", 30000));
      t.check("with leaves above", await t.until(async () => (await t.isBlock(t.at(0, 4, 0), "#minecraft:leaves")) || (await t.isBlock(t.at(0, 5, 0), "#minecraft:leaves")) || (await t.isBlock(t.at(1, 3, 0), "#minecraft:leaves")), { timeout: 2000 }));
    },
  },

  "farmland-moisture": {
    name: "Farmland moisture",
    description: "Farmland within 4 blocks of water becomes fully moist; dry farmland with nothing planted turns back to dirt.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-5, -2, -1), t.at(5, -2, 1), "minecraft:stone");
      await t.setblock(t.at(-4, -1, 0), "minecraft:water");
      await t.setblock(t.at(-2, -1, 0), "minecraft:farmland[moisture=0]");
      await t.setblock(t.at(4, -1, 0), "minecraft:farmland[moisture=0]");
      await fastTicks(t);
      t.check("farmland near water becomes moist", await waitState(t, t.at(-2, -1, 0), "minecraft:farmland[moisture=7]", 15000));
      t.check("dry, empty farmland reverts to dirt", await waitState(t, t.at(4, -1, 0), "minecraft:dirt", 15000));
    },
  },
});
