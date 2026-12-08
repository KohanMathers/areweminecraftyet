const { section } = require("../../lib/define");
const { coords } = require("../../lib/world");

module.exports = section("server", "data", {
  "datapacks": {
    name: "Datapacks",
    description: "The built-in vanilla pack is enabled (/datapack list), and the available list can be queried (26.3 ships no optional feature packs).",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      const list = (await t.cmd("/datapack list")).text;
      t.check("the vanilla pack is enabled", list.includes("vanilla"), list);
      const available = (await t.cmd("/datapack list available")).text;
      const r = await t.cmd("/datapack list available");
      t.check("the available list answers", r.has("commands.datapack.list.available.none") || r.has("commands.datapack.list.available.success"), available);
    },
  },

  "functions": {
    name: "Functions",
    description: "Functions in datapacks run with /function; a datapack's function tags (load/tick) are known.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const r = await t.cmd("/function #minecraft:tick");
      t.check("the tick function tag exists (even if empty)", !/unknown|Unknown/.test(r.text) || r.has("commands.function.success.multiple") || r.has("commands.function.success.single"), r.text);
    },
  },

  "command-blocks": {
    name: "Command blocks",
    description: "A command block stores its command and runs it (here always active), reporting the result as its LastOutput. 26.3 has no enable-command-block setting: the command_blocks_work rule governs them.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      const c = t.at(2, 0, 0);
      await t.cmd(`/setblock ${coords(c)} minecraft:command_block{Command:"setblock ${coords(t.at(4, 0, 0))} minecraft:gold_block",auto:1b}`);
      t.check("the command is stored", (await t.cmd(`/data get block ${coords(c)} Command`)).text.includes("gold_block"));
      await t.sleep(500);
      const ran = await t.isBlock(t.at(4, 0, 0), "minecraft:gold_block");
      const out = (await t.cmd(`/data get block ${coords(c)} LastOutput`)).text;
      t.check("it runs the command", ran, out);
      t.check("and records the result as its last output", out.includes("commands.setblock.success") || out.includes("Changed the block"), out);
    },
  },

  "structure-blocks": {
    name: "Structure blocks",
    description: "A structure block in save mode saves the blocks in its box as a structure, and /place template places it back.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      const s = t.at(-3, 0, 0);
      await t.setblock(t.at(-2, 0, 0), "minecraft:emerald_block");
      await t.cmd(`/setblock ${coords(s)} minecraft:structure_block{mode:"SAVE",name:"parity:test",posX:1,posY:0,posZ:0,sizeX:1,sizeY:1,sizeZ:1,showboundingbox:1b}`);
      await t.setblock(s.offset(0, 0, 1), "minecraft:redstone_block");
      await t.sleep(500);
      await t.cmd(`/place template parity:test ${coords(t.at(3, 0, 0))}`);
      t.check("the saved structure places back", await t.until(async () => t.isBlock(t.at(3, 0, 0), "minecraft:emerald_block"), { timeout: 2000 }));
    },
  },

  "game-tests": {
    name: "Game tests",
    description: "The /test command is available and lists or runs registered game tests.",
    weight: 0.1,
    since: "1.21.5",
    compliance: "optional",
    async run(t) {
      await t.bot("A");
      const r = await t.cmd("/test clearall");
      t.check("/test is a known command", !r.has("command.unknown.command"), r.text);
    },
  },
});
