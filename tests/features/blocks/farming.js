const { section } = require("../../lib/define");
const { placeRaw, FACE } = require("../../lib/play");
const { waitState, countEntities } = require("../../lib/world");

async function use(t, bot, pos, face = FACE.up) {
  await bot.lookAt(pos.offset(0.5, face === FACE.up ? 1 : 0.5, 0.5), true);
  placeRaw(bot, pos, face);
  await t.sleep(300);
}

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

async function farmer(t) {
  const bot = await t.bot("A", { gamemode: "survival" });
  await t.fill(t.at(-5, -2, -5), t.at(5, -2, 5), "minecraft:stone");
  return bot;
}

module.exports = section("blocks", "farming", {
  "hoe-tilling": {
    name: "Tilling with a hoe",
    description: "A hoe turns grass and dirt with air above into farmland, and coarse dirt into dirt.",
    weight: 0.3,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:grass_block");
      await t.setblock(t.at(-2, -1, 0), "minecraft:coarse_dirt");
      await holding(t, bot, "minecraft:iron_hoe");
      await use(t, bot, t.at(2, -1, 0));
      t.check("grass becomes farmland", await waitState(t, t.at(2, -1, 0), "minecraft:farmland", 2000));
      await use(t, bot, t.at(-2, -1, 0));
      t.check("coarse dirt becomes dirt", await waitState(t, t.at(-2, -1, 0), "minecraft:dirt", 2000));
    },
  },

  "crop-planting-harvest": {
    name: "Planting and harvesting crops",
    description: "Seeds plant only on farmland; a grown crop broken drops its produce and seeds, an unripe one only seeds.",
    weight: 0.4,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:farmland[moisture=7]");
      await t.setblock(t.at(-2, -1, 0), "minecraft:stone");
      await holding(t, bot, "minecraft:wheat_seeds 4");
      await use(t, bot, t.at(2, -1, 0));
      t.check("seeds plant on farmland", await waitState(t, t.at(2, 0, 0), "minecraft:wheat[age=0]", 2000));
      await use(t, bot, t.at(-2, -1, 0));
      t.check("but not on stone", await t.isBlock(t.at(-2, 0, 0), "minecraft:air"));
      await t.setblock(t.at(0, -1, 2), "minecraft:farmland[moisture=7]");
      await t.setblock(t.at(0, 0, 2), "minecraft:wheat[age=7]");
      await t.cmd(`/setblock ${t.at(0, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} minecraft:air destroy`);
      t.check("ripe wheat drops wheat", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:wheat"}}')) >= 1, { timeout: 2000 }));
    },
  },

  "bone-meal": {
    name: "Bone meal",
    description: "Bone meal advances crops, grows saplings and spreads grass and flowers on grass blocks.",
    weight: 0.3,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:farmland[moisture=7]");
      await t.setblock(t.at(2, 0, 0), "minecraft:carrots[age=0]");
      await holding(t, bot, "minecraft:bone_meal 32");
      await use(t, bot, t.at(2, 0, 0));
      t.check("carrots grow", await t.until(async () => !(await t.isBlock(t.at(2, 0, 0), "minecraft:carrots[age=0]")), { timeout: 2000 }));
      await t.fill(t.at(-4, -1, -2), t.at(-1, -1, 2), "minecraft:grass_block");
      await use(t, bot, t.at(-2, -1, 0));
      t.check("grass sprouts plants around", await t.until(async () => {
        for (let dx = -4; dx <= -1; dx++) for (let dz = -2; dz <= 2; dz++) if (!(await t.isBlock(t.at(dx, 0, dz), "minecraft:air"))) return true;
        return false;
      }, { timeout: 2000 }));
    },
  },

  "farmland-trampling": {
    name: "Trampling farmland",
    description: "Falling onto farmland (more than half a block) tramples it back to dirt.",
    weight: 0.2,
    async run(t) {
      await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:farmland[moisture=7]");
      await t.summon("minecraft:pig", t.at(2, 3, 0), '{Tags:["trm1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=trm1]"));
      t.check("a pig landing on it turns it to dirt", await waitState(t, t.at(2, -1, 0), "minecraft:dirt", 4000));
    },
  },

  "sugar-cane": {
    name: "Sugar cane planting",
    description: "Sugar cane plants only on sand, dirt or grass with water right next to it.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:sand");
      await t.setblock(t.at(3, -1, 0), "minecraft:water");
      await t.setblock(t.at(-2, -1, 0), "minecraft:sand");
      await holding(t, bot, "minecraft:sugar_cane 4");
      await use(t, bot, t.at(2, -1, 0));
      t.check("it plants beside water", await waitState(t, t.at(2, 0, 0), "minecraft:sugar_cane", 2000));
      await use(t, bot, t.at(-2, -1, 0));
      t.check("not away from water", await t.isBlock(t.at(-2, 0, 0), "minecraft:air"));
    },
  },

  "cocoa": {
    name: "Cocoa",
    description: "Cocoa beans plant only on the side of jungle logs.",
    weight: 0.1,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, 0, 0), "minecraft:jungle_log");
      await holding(t, bot, "minecraft:cocoa_beans 4");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("cocoa grows on the jungle log", await waitState(t, t.at(1, 0, 0), "minecraft:cocoa[facing=east]", 2000));
    },
  },

  "nether-wart": {
    name: "Nether wart",
    description: "Nether wart plants only on soul sand.",
    weight: 0.1,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:soul_sand");
      await holding(t, bot, "minecraft:nether_wart 4");
      await use(t, bot, t.at(2, -1, 0));
      t.check("it plants on soul sand", await waitState(t, t.at(2, 0, 0), "minecraft:nether_wart", 2000));
    },
  },

  "sweet-berries": {
    name: "Sweet berry bushes",
    description: "A ripe sweet berry bush picked by hand drops berries and goes back to age 1.",
    weight: 0.1,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:grass_block");
      await t.setblock(t.at(2, 0, 0), "minecraft:sweet_berry_bush[age=3]");
      await holding(t, bot, "minecraft:air");
      await use(t, bot, t.at(2, 0, 0));
      t.check("picking it resets it to age 1", await waitState(t, t.at(2, 0, 0), "minecraft:sweet_berry_bush[age=1]", 2000));
      t.check("and drops berries", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:sweet_berries"}}')) >= 1 || (await t.cmd("/clear @s minecraft:sweet_berries 0", { bot })).text.match(/[1-9]/), { timeout: 2000 }));
    },
  },

  "saplings-to-trees": {
    name: "Bone meal on saplings",
    description: "Bone meal grows a sapling into a tree (a few uses), and 2x2 spruce saplings into a giant spruce.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:dirt");
      await t.setblock(t.at(2, 0, 0), "minecraft:birch_sapling");
      await holding(t, bot, "minecraft:bone_meal 64");
      for (let i = 0; i < 10 && (await t.isBlock(t.at(2, 0, 0), "minecraft:birch_sapling")); i++) await use(t, bot, t.at(2, 0, 0));
      t.check("it grows into a birch", await waitState(t, t.at(2, 0, 0), "minecraft:birch_log", 2000));
    },
  },

  "mushrooms": {
    name: "Mushrooms",
    description: "Mushrooms survive only in low light or on mycelium/podzol, and bone meal grows them into huge mushrooms.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:mycelium");
      await t.setblock(t.at(2, 0, 0), "minecraft:red_mushroom");
      await holding(t, bot, "minecraft:bone_meal 64");
      for (let i = 0; i < 12 && (await t.isBlock(t.at(2, 0, 0), "minecraft:red_mushroom")); i++) await use(t, bot, t.at(2, 0, 0));
      t.check("it grows into a huge mushroom", await waitState(t, t.at(2, 0, 0), "minecraft:mushroom_stem", 2000));
    },
  },

  "pumpkin-carving": {
    name: "Carving pumpkins",
    description: "Shears on a pumpkin carve it (carved_pumpkin facing the player) and drop pumpkin seeds.",
    weight: 0.1,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, 0, 0), "minecraft:pumpkin");
      await holding(t, bot, "minecraft:shears");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("it is carved", await waitState(t, t.at(2, 0, 0), "minecraft:carved_pumpkin[facing=west]", 2000));
      t.check("dropping seeds", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:pumpkin_seeds"}}')) >= 1 || (await t.cmd("/clear @s minecraft:pumpkin_seeds 0", { bot })).text.match(/[1-9]/), { timeout: 2000 }));
    },
  },

  "axe-stripping": {
    name: "Stripping logs",
    description: "An axe strips logs and wood (keeping their axis) and costs durability.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_log[axis=x]");
      await holding(t, bot, "minecraft:iron_axe");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("the log is stripped, same axis", await waitState(t, t.at(2, 0, 0), "minecraft:stripped_oak_log[axis=x]", 2000));
      t.check("the axe takes 1 damage", (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:iron_axe[damage=1]", { bot })).has("commands.execute.conditional.pass"));
    },
  },

  "copper-waxing-scraping": {
    name: "Waxing and scraping copper",
    description: "Honeycomb waxes copper; an axe scrapes off wax, then a stage of oxidation.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, 0, 0), "minecraft:copper_block");
      await holding(t, bot, "minecraft:honeycomb");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("honeycomb waxes it", await waitState(t, t.at(2, 0, 0), "minecraft:waxed_copper_block", 2000));
      await holding(t, bot, "minecraft:iron_axe");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("an axe scrapes the wax off", await waitState(t, t.at(2, 0, 0), "minecraft:copper_block", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:weathered_copper");
      await use(t, bot, t.at(-2, 0, 0), FACE.east);
      t.check("and a stage of oxidation", await waitState(t, t.at(-2, 0, 0), "minecraft:exposed_copper", 2000));
    },
  },

  "shovel-paths": {
    name: "Shovels: paths and campfires",
    description: "A shovel turns grass into a dirt path and puts out lit campfires.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, -1, 0), "minecraft:grass_block");
      await holding(t, bot, "minecraft:iron_shovel");
      await use(t, bot, t.at(2, -1, 0));
      t.check("grass becomes a path", await waitState(t, t.at(2, -1, 0), "minecraft:dirt_path", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:campfire[lit=true]");
      await use(t, bot, t.at(-2, 0, 0));
      t.check("a campfire is put out", await waitState(t, t.at(-2, 0, 0), "minecraft:campfire[lit=false]", 2000));
    },
  },

  "candles": {
    name: "Candles",
    description: "Candles stack up to four in a block, flint and steel lights them, and a candle on a cake makes a candle cake.",
    weight: 0.2,
    async run(t) {
      const bot = await farmer(t);
      await t.setblock(t.at(2, 0, 0), "minecraft:candle[candles=1]");
      await holding(t, bot, "minecraft:candle 4");
      await use(t, bot, t.at(2, 0, 0));
      t.check("another candle joins it", await waitState(t, t.at(2, 0, 0), "minecraft:candle[candles=2]", 2000));
      await holding(t, bot, "minecraft:flint_and_steel");
      await use(t, bot, t.at(2, 0, 0));
      t.check("flint and steel lights them", await waitState(t, t.at(2, 0, 0), "minecraft:candle[lit=true]", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:cake");
      await holding(t, bot, "minecraft:white_candle");
      await use(t, bot, t.at(-2, 0, 0));
      t.check("a candle on a cake makes a candle cake", await waitState(t, t.at(-2, 0, 0), "minecraft:white_candle_cake", 2000));
    },
  },
});
