const { section } = require("../../lib/define");
const { coords } = require("../../lib/world");

async function lightAt(t, pos) {
  for (let level = 15; level >= 0; level--) {
    const r = await t.cmd(`/execute positioned ${coords(pos)} if predicate {type:"minecraft:location_check",predicate:{light:{light:${level}}}}`);
    if (r.has("commands.execute.conditional.pass")) return level;
  }
  return null;
}

async function box(t, dx) {
  await t.fill(t.at(dx - 2, 0, -2), t.at(dx + 2, 4, 2), "minecraft:stone");
  await t.fill(t.at(dx - 1, 1, -1), t.at(dx + 1, 3, 1), "minecraft:air");
}

module.exports = section("world", "lighting", {
  "block-light": {
    name: "Block light",
    description: "Light sources emit their level (glowstone 15, torches 14) and it falls by one per block of travel.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await box(t, 5);
      await t.setblock(t.at(4, 1, -1), "minecraft:glowstone");
      t.equal("1 block from glowstone: 14", await lightAt(t, t.at(5, 1, -1)), 14);
      t.equal("4 blocks of travel away: 11", await lightAt(t, t.at(6, 2, 0)), 11);
      await t.setblock(t.at(4, 1, -1), "minecraft:torch");
      t.equal("1 block from a torch: 13", await lightAt(t, t.at(5, 1, -1)), 13);
    },
  },

  "sky-light": {
    name: "Sky light",
    description: "Open sky gives light 15 by day; a sealed roof cuts it to 0, and opening the roof lets it back in.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.cmd("/time set noon");
      t.equal("open sky at noon: 15", await lightAt(t, t.at(-3, 0, 0)), 15);
      await box(t, -5);
      t.equal("inside a sealed box: 0", await lightAt(t, t.at(-5, 2, 0)), 0);
      await t.fill(t.at(-5, 4, 0), t.at(-5, 4, 0), "minecraft:air");
      t.equal("under a hole in the roof: 15", await lightAt(t, t.at(-5, 3, 0)), 15);
    },
  },

  "light-updates": {
    name: "Light update packets",
    description: "When light changes, clients get a Light Update for the section, with block light data.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const light = t.capture(bot, ["update_light"]);
      await t.setblock(t.at(3, 0, 3), "minecraft:glowstone");
      const update = await t.until(() => light.first("update_light"), { timeout: 3000 });
      t.check("a Light Update arrives", !!update);
      t.check("with block light data", !!update && (update.blockLight?.length > 0 || update.blockLightMask?.length > 0), update && Object.keys(update));
      light.stop();
    },
  },

  "light-in-chunks": {
    name: "Light in chunk data",
    description: "Chunk data sent on join carries sky and block light for its sections.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { arena: false });
      const chunks = t.capture(bot, ["map_chunk"]);
      await t.cmd(`/tp @s ${t.center.x + 600} 200 ${t.center.z}`, { bot });
      const chunk = await t.until(() => chunks.first("map_chunk"), { timeout: 5000 });
      t.check("chunks arrive", !!chunk);
      t.check("with sky light sections", !!chunk && (chunk.skyLight?.length > 0), chunk && Object.keys(chunk));
      chunks.stop();
    },
  },
});
