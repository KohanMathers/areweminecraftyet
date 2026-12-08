const { section } = require("../../lib/define");
const { lastNumber } = require("../../lib/combat");

const FAR = { x: 20000, z: 20000 };

module.exports = section("world", "storage", {
  "region-persistence": {
    name: "Blocks persist",
    description: "Blocks placed in the world (and their states) are still there after the server restarts.",
    weight: 0.4,
    requires: ["restart"],
    timeout: 240000,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_stairs[facing=west,half=top]");
      await t.setblock(t.at(-2, 0, 0), "minecraft:diamond_block");
      await t.restart();
      await t.bot("A", { arena: false });
      t.check("a block is still there", await t.isBlock(t.at(-2, 0, 0), "minecraft:diamond_block"));
      t.check("with its block state", await t.isBlock(t.at(2, 0, 0), "minecraft:oak_stairs[facing=west,half=top]"));
    },
  },

  "entity-persistence": {
    name: "Entities persist",
    description: "Entities (with their data: name, health, items) are saved and come back after a restart.",
    weight: 0.4,
    requires: ["restart"],
    timeout: 240000,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:husk", t.at(3, 0, 0), '{NoAI:1b,Tags:["keep1"],PersistenceRequired:1b,CustomName:"Keeper",Health:13f,equipment:{mainhand:{id:"minecraft:iron_sword",count:1}}}');
      await t.restart();
      await t.bot("A", { arena: false });
      const sel = "@e[tag=keep1,limit=1]";
      await t.until(async () => (await t.cmd(`/execute if entity ${sel}`)).has("commands.execute.conditional.pass"), { timeout: 5000 });
      t.check("the husk is back", (await t.cmd(`/execute if entity ${sel}`)).has("commands.execute.conditional.pass"));
      t.near("with its health", lastNumber((await t.cmd(`/data get entity ${sel} Health`)).text), 13, 0.01);
      t.check("its name", (await t.cmd(`/data get entity ${sel} CustomName`)).text.includes("Keeper"));
      t.check("and its sword", (await t.cmd(`/execute if items entity ${sel} weapon.mainhand minecraft:iron_sword`)).has("commands.execute.conditional.pass"));
      await t.cmd(`/kill ${sel}`);
    },
  },

  "block-entity-persistence": {
    name: "Block entities persist",
    description: "Block entity contents (a chest's items, a sign's text) survive a restart.",
    weight: 0.3,
    requires: ["restart"],
    timeout: 240000,
    async run(t) {
      await t.bot("A");
      const c = t.at(2, 0, 0);
      await t.cmd(`/setblock ${c.x} ${c.y} ${c.z} minecraft:chest{Items:[{Slot:4b,id:"minecraft:emerald",count:17}]}`);
      const s = t.at(-2, 0, 0);
      await t.cmd(`/setblock ${s.x} ${s.y} ${s.z} minecraft:oak_sign{front_text:{messages:["\\"kept\\"","\\"\\"","\\"\\"","\\"\\""]}}`);
      await t.restart();
      await t.bot("A", { arena: false });
      t.check("the chest still holds 17 emeralds", (await t.cmd(`/data get block ${c.x} ${c.y} ${c.z} Items[0].count`)).text.match(/17/) !== null);
      t.check("the sign still reads 'kept'", (await t.cmd(`/data get block ${s.x} ${s.y} ${s.z} front_text.messages[0]`)).text.includes("kept"));
    },
  },

  "level-data-persistence": {
    name: "Level data persists",
    description: "World-wide state (game rules, time, scoreboards, the world border) survives a restart.",
    weight: 0.3,
    requires: ["restart"],
    timeout: 240000,
    async run(t) {
      await t.bot("A", { arena: false });
      await t.cmd("/gamerule max_entity_cramming 31");
      await t.cmd("/scoreboard objectives add parity_keep dummy");
      await t.cmd("/scoreboard players set kept parity_keep 42");
      await t.cmd("/time set 6000");
      t.onCleanup(async () => {
        await t.cmd("/gamerule max_entity_cramming 24");
        await t.cmd("/scoreboard objectives remove parity_keep");
      });
      await t.restart();
      await t.bot("A", { arena: false });
      t.check("a game rule", (await t.cmd("/gamerule max_entity_cramming")).text.includes("31"));
      t.equal("a score", lastNumber((await t.cmd("/scoreboard players get kept parity_keep")).text), 42);
      const time = lastNumber((await t.cmd("/time query day")).text.replace(/\D+$/, ""));
      t.check("the time of day (the minecraft:day timeline at 6000)", Math.abs(time - 6000) <= 2, time);
    },
  },

  "player-data-persistence": {
    name: "Player data persists",
    description: "A player's inventory, position, health, experience and game mode are saved on leaving and restored on joining.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("P", { gamemode: "survival" });
      await t.cmd("/item replace entity @s hotbar.3 with minecraft:golden_apple 5", { bot });
      await t.cmd("/xp set @s 7 levels", { bot });
      await t.cmd("/damage @s 6 minecraft:generic", { bot });
      await t.tp(bot, t.at(3, 0, 2));
      await t.sleep(500);
      await t.disconnect("P");
      const back = await t.bot("P", { arena: false, reset: false });
      await t.sleep(500);
      t.check("the inventory", (await t.cmd("/execute if items entity @s hotbar.3 minecraft:golden_apple[count=5]", { bot: back })).has("commands.execute.conditional.pass")
        || (await t.cmd("/clear @s minecraft:golden_apple 0", { bot: back })).text.includes("5"));
      t.check("the position", back.entity.position.distanceTo(t.at(3, 0, 2).offset(0.5, 0, 0.5)) < 1.5, back.entity.position);
      t.check("the health", back.health < 20, back.health);
      t.equal("the experience level", back.experience.level, 7);
      t.equal("the game mode", back.game.gameMode, "survival");
    },
  },

  "chunk-unload-reload": {
    name: "Chunks unload and reload",
    description: "A chunk with no players or tickets unloads, and when loaded again it has kept its changes.",
    weight: 0.3,
    timeout: 120000,
    async run(t) {
      await t.bot("A", { arena: false });
      const p = { x: FAR.x + 7, y: 120, z: FAR.z + 7 };
      await t.cmd(`/forceload add ${p.x} ${p.z}`);
      await t.until(async () => (await t.cmd(`/execute if loaded ${p.x} ${p.y} ${p.z}`)).has("commands.execute.conditional.pass"), { timeout: 30000, interval: 500 });
      await t.cmd(`/setblock ${p.x} ${p.y} ${p.z} minecraft:emerald_block`);
      await t.cmd(`/forceload remove ${p.x} ${p.z}`);
      t.check("the chunk unloads", await t.until(async () => (await t.cmd(`/execute if loaded ${p.x} ${p.y} ${p.z}`)).has("commands.execute.conditional.fail"), { timeout: 60000, interval: 1000 }));
      await t.cmd(`/forceload add ${p.x} ${p.z}`);
      t.onCleanup(() => t.cmd(`/forceload remove ${p.x} ${p.z}`));
      await t.until(async () => (await t.cmd(`/execute if loaded ${p.x} ${p.y} ${p.z}`)).has("commands.execute.conditional.pass"), { timeout: 30000, interval: 500 });
      t.check("and comes back with the change", (await t.cmd(`/execute if block ${p.x} ${p.y} ${p.z} minecraft:emerald_block`)).has("commands.execute.conditional.pass"));
      await t.cmd(`/setblock ${p.x} ${p.y} ${p.z} minecraft:air`);
    },
  },
});
