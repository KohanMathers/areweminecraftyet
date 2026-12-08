const { section } = require("../../lib/define");
const { translateKeys, normalize } = require("../../lib/chat");
const { rootCommands } = require("../../lib/harness");

const lastNum = text => {
  const all = String(text).match(/-?\d+(?:\.\d+)?/g);
  return all ? Number(all[all.length - 1]) : null;
};

const kickKeys = bot => translateKeys(normalize(bot.recorder.kicked));

async function guest(t, suffix = "Guest") {
  const bot = await t.bot(suffix, { op: false, arena: false });
  t.onCleanup(async () => {
    await t.run([`/deop ${bot.username}`, `/pardon ${bot.username}`, "/whitelist off"]);
  });
  return bot;
}

module.exports = section("commands", "admin", {
  "cmd-op": {
    name: "/op",
    description: "Makes a player an operator: they are told, sent the operator command tree and permission level, and it is saved.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const g = await guest(t);
      t.check("a guest has no operator commands", !rootCommands(g.recorder.commandTree).includes("gamemode"));
      const status = t.capture(g, ["entity_status", "declare_commands"]);
      const reply = await t.cmd(`/op ${g.username}`);
      t.check("reports", reply.has("commands.op.success"), reply.keys);
      t.check("their command tree is resent with operator commands", await t.until(() => rootCommands(g.recorder.commandTree).includes("gamemode"), { timeout: 3000 }));
      t.check("their permission level is sent (entity status 28)", !!status.first("entity_status", d => d.entityStatus === 28));
      const again = await t.cmd(`/op ${g.username}`);
      t.check("opping twice fails", again.has("commands.op.failed"), again.keys);
      status.stop();
    },
  },

  "cmd-deop": {
    name: "/deop",
    description: "Removes operator status: the player loses the operator commands at once.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const g = await guest(t);
      await t.cmd(`/op ${g.username}`);
      await t.until(() => rootCommands(g.recorder.commandTree).includes("gamemode"), { timeout: 3000 });
      const reply = await t.cmd(`/deop ${g.username}`);
      t.check("reports", reply.has("commands.deop.success"), reply.keys);
      t.check("operator commands are taken away", await t.until(() => !rootCommands(g.recorder.commandTree).includes("gamemode"), { timeout: 3000 }));
      const again = await t.cmd(`/deop ${g.username}`);
      t.check("deopping a non-operator fails", again.has("commands.deop.failed"), again.keys);
    },
  },

  "cmd-kick": {
    name: "/kick",
    description: "Disconnects a player with the given reason (or multiplayer.disconnect.kicked).",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const g = await guest(t);
      const reply = await t.cmd(`/kick ${g.username} Testing kicks`, { quiet: 500, expect: 2, timeout: 5000 });
      t.check("reports", reply.has("commands.kick.success"), reply.keys);
      await t.until(() => g.recorder.kicked, { timeout: 3000 });
      t.check("the player is disconnected with the reason", JSON.stringify(g.recorder.kicked || "").includes("Testing kicks"), g.recorder.kicked);
      t.bots.delete("Guest");
      const g2 = await guest(t, "Guest2");
      await t.cmd(`/kick ${g2.username}`);
      await t.until(() => g2.recorder.kicked, { timeout: 3000 });
      t.check("without a reason, multiplayer.disconnect.kicked", kickKeys(g2).includes("multiplayer.disconnect.kicked"), g2.recorder.kicked);
      t.bots.delete("Guest2");
    },
  },

  "cmd-ban": {
    name: "/ban and /pardon",
    description: "Bans a player (kicking them, refusing them afterwards with the reason) and pardons them.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const g = await guest(t);
      const name = g.username;
      const reply = await t.cmd(`/ban ${name} Rule breaking`);
      t.check("ban reports", reply.has("commands.ban.success"), reply.keys);
      await t.until(() => g.recorder.kicked, { timeout: 3000 });
      t.check("the player is kicked as banned", kickKeys(g).includes("multiplayer.disconnect.banned"), g.recorder.kicked);
      t.bots.delete("Guest");
      let refused = null;
      try {
        await t.bot("Guest", { op: false, arena: false });
      } catch (e) {
        refused = e.message;
      }
      t.check("rejoining is refused with the reason", refused && /banned|Rule breaking/i.test(refused), refused);
      const list = await t.cmd("/banlist players");
      t.check("banlist shows them", list.text.includes(name), list.text);
      const pardon = await t.cmd(`/pardon ${name}`);
      t.check("pardon reports", pardon.has("commands.pardon.success"), pardon.keys);
      t.bots.delete("Guest");
      const back = await t.bot("Guest", { op: false, arena: false }).catch(() => null);
      t.check("after a pardon they can join", !!back);
    },
  },

  "cmd-ban-ip": {
    name: "/ban-ip and /pardon-ip",
    description: "Bans and pardons IP addresses (and a player's address), listed by /banlist ips.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const ban = await t.cmd("/ban-ip 203.0.113.7 Testing");
      t.check("ban-ip reports", ban.has("commands.banip.success"), ban.keys);
      const list = await t.cmd("/banlist ips");
      t.check("banlist ips lists it", list.text.includes("203.0.113.7"), list.text);
      const twice = await t.cmd("/ban-ip 203.0.113.7");
      t.check("banning twice fails", twice.has("commands.banip.failed"), twice.keys);
      const bad = await t.cmd("/ban-ip not_an_address_or_player");
      t.check("invalid addresses are an error", bad.has("commands.banip.invalid"), bad.keys);
      const pardon = await t.cmd("/pardon-ip 203.0.113.7");
      t.check("pardon-ip reports", pardon.has("commands.pardonip.success"), pardon.keys);
    },
  },

  "cmd-banlist": {
    name: "/banlist",
    description: "Lists player and IP bans with who banned them and why, or says there are none.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const empty = await t.cmd("/banlist");
      t.check("no bans", empty.has("commands.banlist.none") || empty.has("commands.banlist.list"), empty.keys);
      await t.cmd("/ban-ip 198.51.100.9 Because");
      const list = await t.cmd("/banlist ips", { quiet: 400 });
      t.check("lists entries with the reason", list.has("commands.banlist.entry") && list.text.includes("Because"), list.text);
      await t.cmd("/pardon-ip 198.51.100.9");
    },
  },

  "cmd-whitelist": {
    name: "/whitelist",
    description: "Turns the whitelist on and off, adds, removes and lists players, refuses unlisted players and kicks them on reload.",
    weight: 0.2,
    async run(t) {
      const op = await t.bot();
      const g = await guest(t);
      const name = g.username;
      await t.cmd(`/whitelist add ${op.username}`);
      const on = await t.cmd("/whitelist on");
      t.check("on reports", on.has("commands.whitelist.enabled"), on.keys);
      const add = await t.cmd(`/whitelist add ${name}`);
      t.check("add reports", add.has("commands.whitelist.add.success"), add.keys);
      const list = await t.cmd("/whitelist list");
      t.check("list shows them", list.text.includes(name), list.text);
      const remove = await t.cmd(`/whitelist remove ${name}`);
      t.check("remove reports", remove.has("commands.whitelist.remove.success"), remove.keys);
      await t.cmd("/whitelist reload");
      await t.sleep(800);
      t.check("without enforce-whitelist, a reload does not kick", !g.recorder.kicked, g.recorder.kicked);
      await t.disconnect("Guest");
      let refused = null;
      try {
        await t.bot("Guest", { op: false, arena: false });
      } catch (e) {
        refused = e.message;
      }
      t.check("and refused when joining", refused && /white/i.test(refused), refused);
      const off = await t.cmd("/whitelist off");
      t.check("off reports", off.has("commands.whitelist.disabled"), off.keys);
      await t.cmd(`/whitelist remove ${op.username}`);
    },
  },

  "cmd-stop": {
    name: "/stop",
    description: "Saves and shuts the server down, disconnecting players (with multiplayer.disconnect.server_shutdown, when the reason gets out before the connection closes).",
    weight: 0.1,
    requires: ["restart"],
    timeout: 240000,
    async run(t) {
      const bot = await t.bot("A", { arena: false });
      const reply = await t.cmd("/stop", { timeout: 3000 });
      t.check("reports stopping", reply.has("commands.stop.stopping"), reply.keys);
      t.check("players are disconnected", await t.until(() => bot.recorder.kicked || bot._client.ended, { timeout: 30000 }));
      t.check("with server_shutdown, if a reason arrives", !bot.recorder.kicked || kickKeys(bot).includes("multiplayer.disconnect.server_shutdown"), bot.recorder.kicked);
      t.bots.delete("A");
      await t.restart();
      const back = await t.bot("A", { arena: false }).catch(() => null);
      t.check("the server comes back after a restart", !!back);
    },
  },

  "cmd-reload": {
    name: "/reload",
    description: "Reloads data packs, reporting Reloading! and success, keeping the game running.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const reply = await t.cmd("/reload", { timeout: 15000, expect: 2 });
      t.check("reports reloading", reply.has("commands.reload.success"), reply.keys);
      t.check("players stay connected", !bot._client.ended && !bot.recorder.kicked);
    },
  },

  "cmd-datapack": {
    name: "/datapack",
    description: "Lists enabled and available packs (vanilla built-in), creates new packs, and refuses to disable the vanilla pack.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const list = await t.cmd("/datapack list enabled");
      t.check("vanilla is enabled", list.has("commands.datapack.list.enabled.success") && list.text.includes("vanilla"), list.text);
      const available = await t.cmd("/datapack list available");
      t.check("available packs are listed", available.ok && available.messages.length > 0, available.keys);
      const id = `parity_${Date.now() % 100000}`;
      const create = await t.cmd(`/datapack create ${id} "Parity test pack"`);
      t.check("create makes a pack", create.ok && create.has("commands.datapack.create"), create.keys);
      const unknown = await t.cmd("/datapack enable no_such_pack");
      t.check("unknown packs are an error", unknown.error, unknown.keys);
    },
  },

  "cmd-function": {
    name: "/function and /schedule",
    description: "Runs functions and function tags, schedules and clears them, refusing unknown functions.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const missing = await t.cmd("/function parity:missing");
      t.check("unknown functions are an error", missing.has("arguments.function.unknown"), missing.keys);
      const schedule = await t.cmd("/schedule function parity:missing 1t");
      t.check("scheduling an unknown function is an error", schedule.error, schedule.keys);
      const clear = await t.cmd("/schedule clear parity:missing");
      t.check("clearing nothing reports so", clear.has("commands.schedule.cleared.failure"), clear.keys);
      const tag = await t.cmd("/function #minecraft:no_such_tag");
      t.check("unknown tags are an error", tag.error, tag.keys);
    },
  },

  "cmd-execute": {
    name: "/execute",
    description: "as, at, positioned, rotated, facing, align, anchored, in, summon, on, if/unless (block, entity, score, items, loaded, dimension, biome), store and run.",
    weight: 0.5,
    async run(t) {
      const bot = await t.bot();
      const pass = r => r.has("commands.execute.conditional.pass");
      await t.setblock(t.at(1, 0, 0), "minecraft:gold_block");
      t.check("if block", pass(await t.cmd(`/execute if block ${t.at(1, 0, 0).x} ${t.center.y} ${t.center.z} minecraft:gold_block`)));
      t.check("unless block", !pass(await t.cmd(`/execute unless block ${t.at(1, 0, 0).x} ${t.center.y} ${t.center.z} minecraft:gold_block`)));
      await t.summon("minecraft:cow", t.at(3, 0, 3), "{NoAI:1b,Tags:[\"exe\"]}");
      t.check("if entity", pass(await t.cmd("/execute if entity @e[tag=exe]")));
      await t.cmd("/execute as @e[tag=exe] at @s run setblock ~ ~3 ~ minecraft:diamond_block");
      t.check("as + at + run use the entity's position", await t.waitBlock(t.at(3, 3, 3), "diamond_block", 2000));
      await t.cmd(`/execute positioned ${t.center.x} ${t.center.y} ${t.center.z} run setblock ~-2 ~ ~ minecraft:emerald_block`);
      t.check("positioned", await t.waitBlock(t.at(-2, 0, 0), "emerald_block", 2000));
      await t.run(["/scoreboard objectives add parityexe dummy", "/scoreboard players set #a parityexe 5"]);
      t.check("if score matches", pass(await t.cmd("/execute if score #a parityexe matches 3..7")));
      await t.cmd("/execute store result score #b parityexe run data get entity @e[tag=exe,limit=1] Health");
      t.equal("store result", lastNum((await t.cmd("/scoreboard players get #b parityexe")).text), 10);
      t.check("in a dimension", pass(await t.cmd("/execute in minecraft:the_nether if dimension minecraft:the_nether")));
      t.check("if loaded", pass(await t.cmd(`/execute if loaded ${t.center.x} ${t.center.y} ${t.center.z}`)));
      await t.give(bot, "minecraft:apple", 3);
      t.check("if items", pass(await t.cmd("/execute if items entity @s container.* minecraft:apple")));
      await t.cmd(`/execute summon minecraft:armor_stand run tag @s add summoned_exe`);
      t.check("summon then run as it", pass(await t.cmd("/execute if entity @e[tag=summoned_exe]")));
      await t.cmd(`/execute align xyz positioned ~0.7 ~ ~0.7 run summon minecraft:marker ~ ~ ~ {Tags:["aligned"]}`);
      const marker = await t.cmd("/data get entity @e[tag=aligned,limit=1] Pos[0]");
      t.check("align floors the position", Math.abs((lastNum(marker.text) % 1 + 1) % 1 - 0.7) < 0.01, marker.text);
      await t.cmd("/scoreboard objectives remove parityexe");
    },
  },

  "cmd-return": {
    name: "/return",
    description: "Ends a command chain with a value or failure, which /execute store picks up.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      await t.cmd("/scoreboard objectives add parityret dummy");
      await t.cmd("/execute store result score #r parityret run return 42");
      t.equal("the returned value is stored", lastNum((await t.cmd("/scoreboard players get #r parityret")).text), 42);
      await t.cmd("/execute store success score #s parityret run return fail");
      t.equal("return fail is a failure", lastNum((await t.cmd("/scoreboard players get #s parityret")).text), 0);
      await t.cmd("/execute store result score #q parityret run return run scoreboard players set #x parityret 7");
      t.equal("return run passes the result on", lastNum((await t.cmd("/scoreboard players get #q parityret")).text), 7);
      await t.cmd("/scoreboard objectives remove parityret");
    },
  },

  "cmd-version": {
    name: "/version",
    description: "Reports the server's version id, name, data version and protocol.",
    weight: 0.1,
    since: "1.21.6",
    async run(t) {
      await t.bot();
      const reply = await t.cmd("/version", { quiet: 400 });
      const { minecraftVersion, version, dataVersion } = t.data.version;
      t.check(`names ${minecraftVersion}`, reply.text.includes(minecraftVersion), reply.text);
      t.check(`gives protocol ${version}`, reply.text.includes(String(version)), reply.text);
      t.check(`gives data version ${dataVersion}`, reply.text.includes(String(dataVersion)), reply.text);
    },
  },

  "cmd-transfer": {
    name: "/transfer",
    description: "Sends players a Transfer packet to another host and port.",
    weight: 0.1,
    since: "1.20.5",
    async run(t) {
      const bot = await t.bot("A", { arena: false });
      const seen = t.capture(bot, ["transfer"]);
      const reply = await t.cmd("/transfer example.org 25570 @s");
      t.check("reports", reply.has("commands.transfer.success"), reply.keys);
      const packet = await seen.wait("transfer", null, 2000);
      t.check("the client is told where to go", packet && packet.host === "example.org" && packet.port === 25570, packet);
      seen.stop();
      t.bots.delete("A");
    },
  },

  "cmd-setidletimeout": {
    name: "/setidletimeout",
    description: "Sets the idle kick timeout in minutes (0 turns it off).",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const set = await t.cmd("/setidletimeout 30");
      t.check("set reports", set.has("commands.setidletimeout.success"), set.keys);
      const off = await t.cmd("/setidletimeout 0");
      t.check("0 disables it", off.has("commands.setidletimeout.success.disabled") || off.has("commands.setidletimeout.success"), off.keys);
    },
  },

  "cmd-fetchprofile": {
    name: "/fetchprofile",
    description: "Looks up a player profile (by name, id, or an online player) and shows it as a copyable component.",
    weight: 0.1,
    since: "1.21.9",
    compliance: "optional",
    async run(t) {
      const bot = await t.bot();
      const entity = await t.cmd("/fetchprofile entity @s", { timeout: 5000 });
      t.check("an online player's profile", entity.ok && entity.text.includes(bot.username), entity.text);
      const id = await t.cmd(`/fetchprofile id ${bot.player.uuid}`, { timeout: 8000 });
      t.check("by id answers", id.messages.length > 0, id.keys);
    },
  },

  "cmd-recipe": {
    name: "/recipe",
    description: "Gives and takes recipes (one or all), updating the client's recipe book.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["recipe_book_add", "recipe_book_remove"]);
      await t.cmd("/recipe take @s *");
      const give = await t.cmd("/recipe give @s minecraft:diamond_pickaxe");
      t.check("give reports", give.has("commands.recipe.give.success.single"), give.keys);
      t.check("the recipe book gains it", !!(await seen.wait("recipe_book_add", null, 2000)));
      const take = await t.cmd("/recipe take @s minecraft:diamond_pickaxe");
      t.check("take reports", take.has("commands.recipe.take.success.single"), take.keys);
      t.check("the recipe book loses it", !!(await seen.wait("recipe_book_remove", null, 2000)));
      const again = await t.cmd("/recipe take @s minecraft:diamond_pickaxe");
      t.check("taking what is not known fails", again.has("commands.recipe.take.failed"), again.keys);
      await t.cmd("/recipe give @s *");
      seen.stop();
    },
  },

  "cmd-advancement": {
    name: "/advancement",
    description: "Grants and revokes advancements (only, from, until, through, everything), updating progress and announcing completions.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const watcher = await t.bot("B");
      await t.cmd("/advancement revoke @s everything");
      const seen = t.capture(bot, ["advancements"]);
      const chat = t.capture(watcher, ["system_chat"]);
      const grant = await t.cmd("/advancement grant @s only minecraft:story/mine_stone");
      t.check("grant reports", grant.has("commands.advancement.grant.one.to.one.success"), grant.keys);
      t.check("progress is sent", !!(await seen.wait("advancements", d => JSON.stringify(d).includes("story/mine_stone"), 2000)));
      t.check("the completion is announced", !!(await chat.wait("system_chat", d => JSON.stringify(d.content).includes("chat.type.advancement.task"), 2000)));
      const through = await t.cmd("/advancement grant @s through minecraft:story/smelt_iron");
      t.check("through grants the chain", through.has("commands.advancement.grant.many.to.one.success"), through.keys);
      const revoke = await t.cmd("/advancement revoke @s everything");
      t.check("revoke everything", revoke.has("commands.advancement.revoke.many.to.one.success"), revoke.keys);
      seen.stop();
      chat.stop();
    },
  },
});
