const { section } = require("../../lib/define");
const { waitState, countEntities, coords } = require("../../lib/world");
const { placeRaw, FACE } = require("../../lib/play");

async function place(t, bot, item, below) {
  await t.hold(bot, item);
  await bot.lookAt(below.offset(0.5, 1, 0.5), true);
  placeRaw(bot, below, FACE.up);
  await t.sleep(300);
}

module.exports = section("world", "block-updates", {
  "support-checks": {
    name: "Support checks",
    description: "Blocks that need support (torches, carpets, flowers, ladders, buttons) break and drop when it is removed.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:stone");
      await t.setblock(t.at(2, 1, 0), "minecraft:torch");
      await t.setblock(t.at(-2, 0, 0), "minecraft:dirt");
      await t.setblock(t.at(-2, 1, 0), "minecraft:poppy");
      await t.setblock(t.at(0, 0, 3), "minecraft:stone");
      await t.setblock(t.at(0, 0, 2), "minecraft:ladder[facing=north]");
      await t.setblock(t.at(2, 0, 0), "minecraft:air", { mode: "destroy" });
      await t.setblock(t.at(-2, 0, 0), "minecraft:air", { mode: "destroy" });
      await t.setblock(t.at(0, 0, 3), "minecraft:air", { mode: "destroy" });
      t.check("a torch breaks without its block", await waitState(t, t.at(2, 1, 0), "minecraft:air", 2000));
      t.check("a flower breaks without its dirt", await waitState(t, t.at(-2, 1, 0), "minecraft:air", 2000));
      t.check("a ladder breaks without its wall", await waitState(t, t.at(0, 0, 2), "minecraft:air", 2000));
      t.check("and they drop as items", await t.until(async () => (await Promise.all(["torch", "poppy", "ladder"].map(i => countEntities(t, `type=minecraft:item,nbt={Item:{id:"minecraft:${i}"}}`)))).every(n => n >= 1), { timeout: 2000 }));
    },
  },

  "shape-updates": {
    name: "Shape updates",
    description: "Fences, walls, panes and stairs change shape to connect to blocks placed next to them.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "creative" });
      await t.setblock(t.at(1, 0, 2), "minecraft:oak_fence");
      await place(t, bot, "minecraft:oak_fence", t.at(2, -1, 2));
      t.check("a fence connects to a new fence beside it", await waitState(t, t.at(1, 0, 2), "minecraft:oak_fence[east=true]", 2000));
      await t.setblock(t.at(1, 0, -2), "minecraft:glass_pane");
      await place(t, bot, "minecraft:stone", t.at(2, -1, -2));
      t.check("a pane connects to a solid block", await waitState(t, t.at(1, 0, -2), "minecraft:glass_pane[east=true]", 2000));
      await t.setblock(t.at(-2, 0, 2), "minecraft:cobblestone_wall");
      await place(t, bot, "minecraft:cobblestone_wall", t.at(-3, -1, 2));
      t.check("a wall connects to a wall", await waitState(t, t.at(-2, 0, 2), "minecraft:cobblestone_wall[west=low]", 2000));
      await t.setblock(t.at(-2, 0, -2), "minecraft:oak_stairs[facing=north]");
      await t.setblock(t.at(-3, 0, -2), "minecraft:oak_stairs[facing=east]");
      await t.setblock(t.at(-2, 0, -2), "minecraft:oak_stairs[facing=north]", { mode: "replace" });
      t.check("stairs turn into corners", await t.until(async () => !(await t.isBlock(t.at(-2, 0, -2), "minecraft:oak_stairs[shape=straight]")) || !(await t.isBlock(t.at(-3, 0, -2), "minecraft:oak_stairs[shape=straight]")), { timeout: 2000 }));
    },
  },

  "gravity-blocks": {
    name: "Gravity blocks",
    description: "Sand, gravel, concrete powder and anvils with nothing under them fall as falling blocks and land as blocks.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      const spawns = t.capture(bot, ["spawn_entity"]);
      await t.setblock(t.at(2, 4, 0), "minecraft:sand");
      await t.setblock(t.at(-2, 4, 0), "minecraft:gravel");
      await t.setblock(t.at(0, 4, 2), "minecraft:anvil");
      const falling = require("minecraft-data")(require("../../lib/harness").VERSION).entitiesByName.falling_block.id;
      t.check("they fall as falling block entities", await t.until(() => spawns.of("spawn_entity").filter(d => d.type === falling).length >= 3, { timeout: 2000 }));
      t.check("sand lands on the floor", await waitState(t, t.at(2, 0, 0), "minecraft:sand", 3000));
      t.check("gravel lands", await waitState(t, t.at(-2, 0, 0), "minecraft:gravel", 3000));
      t.check("the anvil lands", await waitState(t, t.at(0, 0, 2), "#minecraft:anvil", 3000));
      spawns.stop();
    },
  },

  "concrete-hardening": {
    name: "Concrete hardening",
    description: "Concrete powder touching water turns into concrete, whether it lands in it or water flows to it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:water");
      await t.setblock(t.at(2, 4, 0), "minecraft:white_concrete_powder");
      t.check("powder falling into water hardens", await waitState(t, t.at(2, 0, 0), "minecraft:white_concrete", 3000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:red_concrete_powder");
      await t.setblock(t.at(-2, 0, 2), "minecraft:water");
      t.check("water flowing beside powder hardens it", await waitState(t, t.at(-2, 0, 0), "minecraft:red_concrete", 3000));
    },
  },

  "neighbour-updates": {
    name: "Neighbour updates",
    description: "Changing a block updates its neighbours: sand left unsupported falls, and sugar cane whose block below goes breaks.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:dirt");
      await t.setblock(t.at(2, 1, 0), "minecraft:sand");
      await t.setblock(t.at(2, 0, 0), "minecraft:air");
      t.check("sand falls when the block under it goes", await waitState(t, t.at(2, 0, 0), "minecraft:sand", 3000));
      await t.fill(t.at(-4, -2, -1), t.at(-1, -2, 1), "minecraft:stone");
      await t.setblock(t.at(-2, -1, 0), "minecraft:sand");
      await t.setblock(t.at(-3, -1, 0), "minecraft:water");
      await t.setblock(t.at(-2, 0, 0), "minecraft:sugar_cane");
      await t.sleep(300);
      await t.cmd(`/setblock ${coords(t.at(-2, -1, 0))} minecraft:stone`);
      t.check("sugar cane breaks when the block under it changes", await waitState(t, t.at(-2, 0, 0), "minecraft:air", 3000));
    },
  },
});
