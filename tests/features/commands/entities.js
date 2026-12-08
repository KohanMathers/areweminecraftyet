const { section } = require("../../lib/define");
const { meta, health } = require("../../lib/entity");
const { count, inSlot } = require("../../lib/play");

const lastNum = text => {
  const all = String(text).match(/-?\d+(?:\.\d+)?/g);
  return all ? Number(all[all.length - 1]) : null;
};

module.exports = section("commands", "entities", {
  "cmd-summon": {
    name: "/summon",
    description: "Summons any entity type at a position with NBT (custom names, no AI, passengers), refusing invalid positions.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      const pig = await t.summon("minecraft:pig", t.at(3, 0, 0), '{CustomName:"Porky",NoAI:1b}');
      t.check("the entity appears", !!pig);
      const name = meta(pig, "custom_name");
      t.check("with its NBT applied (name)", JSON.stringify(name || "").includes("Porky"), name);
      const reply = await t.cmd(`/summon minecraft:skeleton ${t.at(-3, 0, 0).x} ${t.center.y} ${t.center.z} {Passengers:[{id:"minecraft:bat"}]}`);
      t.check("reports success", reply.has("commands.summon.success"), reply.keys);
      t.check("passengers come along", await t.until(() => t.entities("bat", { radius: 8 }).length, { timeout: 2000 }));
      const bad = await t.cmd(`/summon minecraft:pig ${t.center.x} 40000000 ${t.center.z}`);
      t.check("invalid positions are refused", bad.error, bad.keys);
    },
  },

  "cmd-kill": {
    name: "/kill",
    description: "Kills the targeted entities (generic_kill damage) and reports how many.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const cows = [];
      for (let i = 0; i < 3; i++) cows.push(await t.summon("minecraft:cow", t.at(2 + i, 0, 2), "{NoAI:1b,Tags:[\"victim\"]}"));
      const reply = await t.cmd("/kill @e[tag=victim]");
      t.check("reports 3 killed", reply.has("commands.kill.success.multiple") && lastNum(reply.text) === 3, reply.text);
      t.check("they die", await t.until(() => cows.every(c => !bot.entities[c.id]), { timeout: 3000 }));
      const none = await t.cmd("/kill @e[tag=nobody]");
      t.check("no targets is an error", none.has("argument.entity.notfound"), none.keys);
    },
  },

  "cmd-teleport": {
    name: "/teleport and /tp",
    description: "Teleports to coordinates (absolute, ~ relative, ^ local), to entities, with rotation and facing, and moves other entities.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      await t.cmd(`/tp @s ${t.center.x + 0.5} ${t.center.y} ${t.center.z + 0.5} 0 0`);
      await t.until(() => bot.entity.position.distanceTo(t.center.offset(0.5, 0, 0.5)) < 0.1);
      const rel = await t.cmd("/tp @s ~3 ~ ~");
      t.check("relative ~ moves", rel.has("commands.teleport.success") && (await t.until(() => Math.abs(bot.entity.position.x - (t.center.x + 3.5)) < 0.1, { timeout: 2000 })), bot.entity.position);
      await t.cmd("/teleport @s ^ ^ ^2");
      t.check("local ^ moves along the facing (south at yaw 0)", await t.until(() => Math.abs(bot.entity.position.z - (t.center.z + 2.5)) < 0.1, { timeout: 2000 }), bot.entity.position);
      await t.cmd(`/tp @s ${t.center.x + 0.5} ${t.center.y} ${t.center.z + 0.5} 90 30`);
      await t.sleep(300);
      t.check("sets rotation", Math.abs(bot.entity.pitch + (30 * Math.PI) / 180) < 0.05 || Math.abs(bot.entity.pitch - (30 * Math.PI) / 180) < 0.05, bot.entity.pitch);
      const cow = await t.summon("minecraft:cow", t.at(4, 0, 4), "{NoAI:1b}");
      await t.cmd(`/tp @e[type=minecraft:cow,limit=1,sort=nearest] ${t.center.x + 0.5} ${t.center.y} ${t.center.z - 3.5}`);
      t.check("moves other entities", await t.until(() => cow.position.distanceTo(t.center.offset(0.5, 0, -3.5)) < 0.2, { timeout: 2000 }), cow.position);
      await t.cmd("/tp @s @e[type=minecraft:cow,limit=1,sort=nearest]");
      t.check("to an entity", await t.until(() => bot.entity.position.distanceTo(cow.position) < 0.2, { timeout: 2000 }), bot.entity.position);
    },
  },

  "cmd-rotate": {
    name: "/rotate",
    description: "Turns an entity to a rotation or to face a position or entity.",
    weight: 0.1,
    since: "1.21.2",
    async run(t) {
      await t.bot();
      const cow = await t.summon("minecraft:cow", t.at(3, 0, 0), "{NoAI:1b,Rotation:[0f,0f]}");
      const reply = await t.cmd("/rotate @e[type=minecraft:cow,limit=1,sort=nearest] 90 0");
      t.check("reports success", reply.has("commands.rotate.success"), reply.keys);
      const turned = target => [cow.yaw, cow.headYaw].some(y => y !== undefined && Math.abs(Math.atan2(Math.sin(y - target), Math.cos(y - target))) < 0.15);
      t.check("the entity turns (west)", await t.until(() => turned(Math.PI / 2), { timeout: 2000 }), { yaw: cow.yaw, head: cow.headYaw });
      await t.cmd(`/rotate @e[type=minecraft:cow,limit=1,sort=nearest] facing ${t.center.x + 3.5} ${t.center.y} ${t.center.z - 10}`);
      t.check("facing a position (north)", await t.until(() => turned(0), { timeout: 2000 }), { yaw: cow.yaw, head: cow.headYaw });
    },
  },

  "cmd-ride": {
    name: "/ride",
    description: "Mounts an entity on another and dismounts it, refusing cycles and players as vehicles.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const horse = await t.summon("minecraft:horse", t.at(2, 0, 0), "{NoAI:1b,Tame:1b}");
      const passengers = t.capture(bot, ["set_passengers"]);
      const mount = await t.cmd("/ride @s mount @e[type=minecraft:horse,limit=1,sort=nearest]");
      t.check("mount reports", mount.has("commands.ride.mount.success"), mount.keys);
      t.check("the player rides it", await t.until(() => bot.vehicle?.id === horse.id, { timeout: 2000 }));
      const dismount = await t.cmd("/ride @s dismount");
      t.check("dismount reports", dismount.has("commands.ride.dismount.success"), dismount.keys);
      t.check("the player gets off", !!(await passengers.wait("set_passengers", d => d.entityId === horse.id && !d.passengers.includes(bot.entity.id), 2000)));
      passengers.stop();
      const onPlayer = await t.cmd("/ride @e[type=minecraft:horse,limit=1,sort=nearest] mount @s");
      t.check("players cannot be ridden", onPlayer.has("commands.ride.mount.failure.cant_ride_players"), onPlayer.keys);
    },
  },

  "cmd-damage": {
    name: "/damage",
    description: "Deals an amount of damage of a damage type, optionally from an entity or position, applying armor and immunities.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const cow = await t.summon("minecraft:cow", t.at(3, 0, 0), "{NoAI:1b}");
      const reply = await t.cmd("/damage @e[type=minecraft:cow,limit=1,sort=nearest] 3 minecraft:generic");
      t.check("reports success", reply.has("commands.damage.success"), reply.keys);
      t.check("the entity loses 3 health", await t.until(() => health(cow) === 7, { timeout: 2000 }), health(cow));
      const blaze = await t.summon("minecraft:blaze", t.at(-3, 0, 0), "{NoAI:1b}");
      const fire = await t.cmd("/damage @e[type=minecraft:blaze,limit=1,sort=nearest] 5 minecraft:in_fire");
      await t.sleep(400);
      t.check("immune targets take nothing (blaze in fire)", fire.has("commands.damage.invulnerable") || health(blaze) === 20, { keys: fire.keys, health: health(blaze) });
      const by = await t.cmd("/damage @e[type=minecraft:cow,limit=1,sort=nearest] 1 minecraft:player_attack by @s");
      t.check("attributed damage works", by.has("commands.damage.success"), by.keys);
    },
  },

  "cmd-effect": {
    name: "/effect",
    description: "Gives (with duration, amplifier, hidden particles, infinite) and clears status effects.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["entity_effect", "remove_entity_effect"]);
      const give = await t.cmd("/effect give @s minecraft:night_vision infinite 0 true");
      t.check("give reports", give.has("commands.effect.give.success.single"), give.keys);
      const effect = await seen.wait("entity_effect", null, 2000);
      t.equal("infinite duration is -1", effect?.duration, -1);
      t.check("hide particles flag", effect && (effect.flags & 0x04) === 0, effect?.flags);
      await t.cmd("/effect give @s minecraft:strength 100 2");
      const weaker = await t.cmd("/effect give @s minecraft:strength 50 0");
      t.check("a weaker effect does not replace a stronger one", weaker.has("commands.effect.give.failed"), weaker.keys);
      const longer = await t.cmd("/effect give @s minecraft:strength 200 2");
      t.check("a longer one of the same level does", longer.has("commands.effect.give.success.single"), longer.keys);
      await t.cmd("/effect clear @s minecraft:strength");
      const clear = await t.cmd("/effect clear @s minecraft:night_vision");
      t.check("clear reports", clear.has("commands.effect.clear.specific.success.single"), clear.keys);
      t.check("and removes it", !!(await seen.wait("remove_entity_effect", null, 2000)));
      const none = await t.cmd("/effect clear @s");
      t.check("clearing nothing fails", none.has("commands.effect.clear.everything.failed"), none.keys);
      seen.stop();
    },
  },

  "cmd-enchant": {
    name: "/enchant",
    description: "Enchants the held item, refusing incompatible enchantments, unsupported items and levels above the maximum.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      await t.hold(bot, "minecraft:diamond_sword");
      const ok = await t.cmd("/enchant @s minecraft:sharpness 3");
      t.check("enchants", ok.has("commands.enchant.success.single"), ok.keys);
      t.check("the item has it", await inSlot(t, bot, "weapon.mainhand", "minecraft:diamond_sword[minecraft:enchantments~[{enchantments:\"minecraft:sharpness\",levels:{min:3}}]]") ||
        (await t.cmd("/execute if items entity @s weapon.mainhand *[minecraft:enchantments]")).has("commands.execute.conditional.pass"));
      const clash = await t.cmd("/enchant @s minecraft:smite 1");
      t.check("incompatible enchantments refused", clash.has("commands.enchant.failed.incompatible"), clash.keys);
      const tooHigh = await t.cmd("/enchant @s minecraft:knockback 9");
      t.check("too high levels refused", tooHigh.has("commands.enchant.failed.level"), tooHigh.keys);
      await t.hold(bot, "minecraft:stick");
      const wrongItem = await t.cmd("/enchant @s minecraft:sharpness 1");
      t.check("unsupported items refused", wrongItem.has("commands.enchant.failed.itemless") || wrongItem.has("commands.enchant.failed"), wrongItem.keys);
    },
  },

  "cmd-attribute": {
    name: "/attribute",
    description: "Gets attribute values and bases, sets and resets bases, and adds, lists and removes modifiers.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const get = await t.cmd("/attribute @s minecraft:movement_speed get");
      t.check("get reports 0.1", get.has("commands.attribute.value.get.success") && Math.abs(lastNum(get.text) - 0.1) < 1e-6, get.text);
      const base = await t.cmd("/attribute @s minecraft:max_health base get");
      t.check("base get reports 20", base.has("commands.attribute.base_value.get.success") && lastNum(base.text) === 20, base.text);
      // Modifiers were keyed by UUID (with a name, and the operation called "add") until 1.21 gave them ids.
      const modifier = t.atLeast("1.21") ? "parity:bonus" : "5b0c3f4e-1d2a-4c6b-9e8f-7a6b5c4d3e2f";
      const add = t.atLeast("1.21") ? `${modifier} 10 add_value` : `${modifier} parity_bonus 10 add`;
      await t.cmd(`/attribute @s minecraft:max_health modifier add ${add}`);
      const total = await t.cmd("/attribute @s minecraft:max_health get");
      t.check("modifiers apply (30)", lastNum(total.text) === 30, total.text);
      const listed = await t.cmd(`/attribute @s minecraft:max_health modifier value get ${modifier}`);
      t.check("modifier value reads back", lastNum(listed.text) === 10, listed.text);
      const remove = await t.cmd(`/attribute @s minecraft:max_health modifier remove ${modifier}`);
      t.check("modifier removes", remove.has("commands.attribute.modifier.remove.success"), remove.keys);
      if (t.atLeast("1.21.2")) {
        const reset = await t.cmd("/attribute @s minecraft:max_health base reset");
        t.check("base reset", reset.ok, reset.keys);
      }
    },
  },

  "cmd-give": {
    name: "/give",
    description: "Gives items with components and counts, splitting stacks and dropping what does not fit.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const reply = await t.cmd("/give @s minecraft:diamond 70");
      t.check("reports", reply.has("commands.give.success.single"), reply.keys);
      t.equal("all 70 arrive", await count(t, bot, "minecraft:diamond"), 70);
      t.check("split into stacks of 64", await t.until(() => bot.inventory.items().filter(i => i.name === "diamond").map(i => i.count).sort((a, b) => b - a).join() === "64,6", { timeout: 2000 }));
      await t.cmd('/give @s minecraft:iron_sword[minecraft:custom_name="Excalibur",minecraft:damage=10]');
      t.check("components are kept", await inSlot(t, bot, "container.*", 'minecraft:iron_sword[minecraft:damage=10]'));
      const tooMany = await t.cmd("/give @s minecraft:stone 100000");
      t.check("absurd counts are refused", tooMany.error, tooMany.keys);
    },
  },

  "cmd-clear": {
    name: "/clear",
    description: "Removes matching items (all, by item or predicate, up to a count) and counts them with max count 0.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      await t.give(bot, "minecraft:dirt", 20);
      await t.give(bot, "minecraft:stone", 5);
      const test = await t.cmd("/clear @s minecraft:dirt 0");
      t.check("count without removing", test.has("commands.clear.test.single") && lastNum(test.text) === 20, test.text);
      const some = await t.cmd("/clear @s minecraft:dirt 15");
      t.check("removes up to a count", some.has("commands.clear.success.single") && (await count(t, bot, "minecraft:dirt")) === 5, some.text);
      const all = await t.cmd("/clear @s");
      t.check("clears everything", all.has("commands.clear.success.single") && (await count(t, bot, "minecraft:stone")) === 0, all.keys);
      const none = await t.cmd("/clear @s");
      t.check("clearing nothing fails", none.has("clear.failed"), none.keys);
    },
  },

  "cmd-item": {
    name: "/item",
    description: "Replaces, modifies (inline 26.x item modifiers, keyed by type) and copies items in entity and block slots.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const replace = await t.cmd("/item replace entity @s hotbar.4 with minecraft:emerald 7");
      t.check("replace into an entity slot", replace.has("commands.item.entity.replace.success.single") && (await inSlot(t, bot, "hotbar.4", "minecraft:emerald")), replace.keys);
      const chest = t.at(2, 0, 0);
      await t.setblock(chest, "minecraft:chest");
      const intoBlock = await t.cmd(`/item replace block ${chest.x} ${chest.y} ${chest.z} container.0 from entity @s hotbar.4`);
      t.check("copy into a block slot", intoBlock.has("commands.item.block.replace.success") && (await t.isBlock(chest, 'minecraft:chest{Items:[{Slot:0b,id:"minecraft:emerald",count:7}]}')), intoBlock.keys);
      const modify = await t.cmd('/item modify entity @s hotbar.4 {type:"minecraft:set_count",count:2}');
      t.check("modify applies an item modifier", modify.ok && (await count(t, bot, "minecraft:emerald")) === 2, modify.keys);
      const badSlot = await t.cmd("/item replace entity @s nowhere.9 with minecraft:dirt");
      t.check("unknown slots are an error", badSlot.error, badSlot.keys);
    },
  },

  "cmd-loot": {
    name: "/loot",
    description: "Generates loot from tables, mob kills, block mining and fishing into players, containers or the world.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const give = await t.cmd("/loot give @s loot minecraft:blocks/diamond_ore");
      t.check("loot give from a table", give.has("commands.drop.success") && (await count(t, bot, "minecraft:diamond")) >= 1, give.text);
      const spawn = await t.cmd(`/loot spawn ${t.at(3, 1, 0).x} ${t.center.y + 1} ${t.center.z} loot minecraft:blocks/oak_log`);
      t.check("loot spawn drops items", spawn.ok && (await t.until(() => t.entities("item", { near: t.at(3, 0, 0), radius: 3 }).length, { timeout: 2000 })), spawn.keys);
      await t.setblock(t.at(-3, 0, 0), "minecraft:gravel");
      const mine = await t.cmd(`/loot give @s mine ${t.at(-3, 0, 0).x} ${t.center.y} ${t.center.z} minecraft:diamond_pickaxe`);
      t.check("mine simulates breaking", mine.has("commands.drop.success"), mine.keys);
      const kill = await t.cmd("/loot give @s kill @s");
      t.check("kill uses an entity's table", kill.ok, kill.keys);
    },
  },

  "cmd-data": {
    name: "/data",
    description: "Gets, merges, modifies and removes NBT on entities, blocks and command storage, with paths and scales.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      await t.summon("minecraft:cow", t.at(3, 0, 0), "{NoAI:1b,Tags:[\"datacow\"]}");
      const get = await t.cmd("/data get entity @e[tag=datacow,limit=1] Health");
      t.check("get an entity value", get.has("commands.data.entity.query") && lastNum(get.text) === 10, get.text);
      const scaled = await t.cmd("/data get entity @e[tag=datacow,limit=1] Health 10");
      t.check("get with a scale", scaled.has("commands.data.entity.get") && lastNum(scaled.text) === 100, scaled.text);
      const merge = await t.cmd("/data merge entity @e[tag=datacow,limit=1] {Health:4f}");
      t.check("merge changes it", merge.has("commands.data.entity.modified") && lastNum((await t.cmd("/data get entity @e[tag=datacow,limit=1] Health")).text) === 4, merge.keys);
      const player = await t.cmd("/data merge entity @s {Health:5f}");
      t.check("players cannot be modified", player.has("commands.data.merge.failed") || player.has("commands.data.entity.invalid"), player.keys);
      await t.cmd("/data modify storage parity:test list set value [1,2,3]");
      await t.cmd("/data modify storage parity:test list append value 4");
      const storage = await t.cmd("/data get storage parity:test list[3]");
      t.check("storage modify and paths", lastNum(storage.text) === 4, storage.text);
      const removed = await t.cmd("/data remove storage parity:test list");
      t.check("remove", removed.ok, removed.keys);
    },
  },

  "cmd-tag": {
    name: "/tag",
    description: "Adds, lists and removes scoreboard tags, which selectors then match.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      await t.summon("minecraft:cow", t.at(3, 0, 0), "{NoAI:1b}");
      const add = await t.cmd("/tag @e[type=minecraft:cow,limit=1,sort=nearest] add marked");
      t.check("add reports", add.has("commands.tag.add.success.single"), add.keys);
      const select = await t.cmd("/execute if entity @e[tag=marked]");
      t.check("selectors match the tag", select.has("commands.execute.conditional.pass"), select.keys);
      const list = await t.cmd("/tag @e[tag=marked,limit=1] list");
      t.check("list shows it", list.text.includes("marked"), list.text);
      const dup = await t.cmd("/tag @e[tag=marked,limit=1] add marked");
      t.check("adding twice fails", dup.has("commands.tag.add.failed"), dup.keys);
      const remove = await t.cmd("/tag @e[tag=marked] remove marked");
      t.check("remove reports", remove.has("commands.tag.remove.success.single"), remove.keys);
    },
  },

  "cmd-spreadplayers": {
    name: "/spreadplayers",
    description: "Spreads targets over a square around a centre on safe ground, at least a distance apart.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      for (let i = 0; i < 4; i++) await t.summon("minecraft:armor_stand", t.at(0, 0, i), "{Tags:[\"spread\"]}");
      const reply = await t.cmd(`/spreadplayers ${t.center.x} ${t.center.z} 3 8 false @e[tag=spread]`, { timeout: 8000 });
      t.check("reports success", reply.has("commands.spreadplayers.success.entities"), reply.keys);
      const stands = t.entities("armor_stand", { radius: 20 });
      const apart = stands.every((a, i) => stands.every((b, j) => i === j || a.position.distanceTo(b.position) >= 2.9));
      t.check("targets end up apart", stands.length === 4 && apart, stands.map(s => s.position));
      t.check("within the range", stands.every(s => Math.abs(s.position.x - t.center.x) <= 9 && Math.abs(s.position.z - t.center.z) <= 9));
    },
  },

  "cmd-spectate": {
    name: "/spectate",
    description: "Makes a spectator view through another entity (Set Camera), refusing non-spectators.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      await t.summon("minecraft:cow", t.at(3, 0, 0), "{NoAI:1b,Tags:[\"cam\"]}");
      const refused = await t.cmd("/spectate @e[tag=cam,limit=1]");
      t.check("refused outside spectator mode", refused.has("commands.spectate.not_spectator"), refused.keys);
      await t.cmd("/gamemode spectator @s");
      const seen = t.capture(bot, ["camera"]);
      const ok = await t.cmd("/spectate @e[tag=cam,limit=1]");
      t.check("spectates", ok.has("commands.spectate.success.started"), ok.keys);
      t.check("the client's camera moves to it", !!(await seen.wait("camera", null, 2000)));
      const stop = await t.cmd("/spectate");
      t.check("stops", stop.has("commands.spectate.success.stopped"), stop.keys);
      seen.stop();
    },
  },

  "cmd-experience": {
    name: "/experience and /xp",
    description: "Adds, sets and queries experience points and levels (and the /xp alias).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const add = await t.cmd("/experience add @s 5 levels");
      t.check("add levels", add.has("commands.experience.add.levels.success.single") && (await t.until(() => bot.experience.level === 5, { timeout: 2000 })));
      const set = await t.cmd("/xp set @s 3 points");
      t.check("/xp alias sets points", set.has("commands.experience.set.points.success.single"), set.keys);
      const query = await t.cmd("/experience query @s levels");
      t.check("query levels", query.has("commands.experience.query.levels") && lastNum(query.text) === 5, query.text);
      const tooMany = await t.cmd("/experience set @s 9999 points");
      t.check("setting points above the level refuses", tooMany.has("commands.experience.set.points.invalid"), tooMany.keys);
    },
  },

  "cmd-gamemode": {
    name: "/gamemode",
    description: "Changes a player's game mode, telling them and broadcasting to operators.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const other = await t.bot("B");
      const announcements = t.capture(other, ["system_chat"]);
      const self = await t.cmd("/gamemode spectator");
      t.check("changes your own", self.has("commands.gamemode.success.self") && (await t.until(() => bot.game.gameMode === "spectator", { timeout: 2000 })));
      t.check("operators are told", !!(await announcements.wait("system_chat", d => JSON.stringify(d.content).includes("commands.gamemode.success.self"), 2000)));
      const target = await t.cmd(`/gamemode adventure ${other.username}`);
      t.check("changes another player's", target.has("commands.gamemode.success.other") && (await t.until(() => other.game.gameMode === "adventure", { timeout: 2000 })));
      announcements.stop();
      await t.cmd("/gamemode creative @a");
    },
  },

  "cmd-swing": {
    name: "/swing",
    description: "The 26.x /swing command makes entities swing a hand, which watchers see.",
    weight: 0.1,
    since: "26.3",
    async run(t) {
      await t.bot("A");
      const watcher = await t.bot("B");
      const seen = t.capture(watcher, ["animation", "swing_animation"]);
      const reply = await t.cmd("/swing @s offhand");
      t.check("reports success", reply.ok && reply.messages.length > 0, reply.keys);
      t.check("watchers see the swing", !!(await t.until(() => seen.events.length, { timeout: 2000 })));
      seen.stop();
    },
  },
});
