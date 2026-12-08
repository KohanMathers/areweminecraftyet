const { section } = require("../../lib/define");
const { waitState, rule, countEntities } = require("../../lib/world");
const { lastNumber } = require("../../lib/combat");

module.exports = section("world", "environment", {
  "day-night-cycle": {
    name: "Day and night cycle",
    description: "Time of day advances 20 ticks a second while advance_time is on; clients get Update Time every second, and a world clock update (rate 1) when the clock starts.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const times = t.capture(bot, ["update_time"]);
      const daytime = async () => lastNumber((await t.cmd("/time query day")).text);
      const before = await daytime();
      await rule(t, "advance_time", "true", "false");
      const start = Date.now();
      await t.sleep(3500);
      const advanced = await daytime() - before;
      const expected = ((Date.now() - start) / 1000) * 20;
      const got = times.of("update_time");
      t.check("Update Time packets arrive (at least every second)", got.length >= 3, got.length);
      t.check("the time of day advances about 20 a second", Math.abs(advanced - expected) < 25, { advanced, expected });
      t.check("starting the clock sends a clock update ticking at rate 1", got.some(d => d.clockUpdates?.some(c => c.rate === 1)), got.map(d => d.clockUpdates));
      times.stop();
    },
  },

  "moon-phase": {
    name: "Moon phases",
    description: "The moon (the minecraft:moon timeline, eight phases over 192000 ticks) moves on a phase a day: a day later (/time add 24000) it is 24000 ticks on, and clients get the clock's new total.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      const times = t.capture(bot, ["update_time"]);
      const moon = async () => lastNumber((await t.cmd("/time query moon")).text);
      const before = await moon();
      await t.cmd("/time add 24000");
      t.onCleanup(() => t.cmd("/time add 168000"));
      const after = await moon();
      t.equal("the moon is a phase (24000 ticks) on", after, (before + 24000) % 192000);
      const totals = () => times.of("update_time").flatMap(d => d.clockUpdates || []).map(c => Number(c.totalTicks));
      t.check("clients get the clock's new total", await t.until(() => totals().length > 0, { timeout: 2000 }), totals());
      times.stop();
    },
  },

  "weather-cycle": {
    name: "Weather",
    description: "Rain starting and stopping reaches clients as Game Events (begin and end raining) with rain and thunder levels.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const events = t.capture(bot, ["game_state_change"]);
      await t.cmd("/weather rain");
      t.onCleanup(() => t.cmd("/weather clear"));
      const kinds = () => [...new Set(events.of("game_state_change").map(d => d.reason))];
      t.check("rain begins (event 1) and its level rises (event 7)", await t.until(() => kinds().includes("start_raining") && kinds().includes("rain_level_change"), { timeout: 4000 }), kinds());
      await t.cmd("/weather thunder");
      t.check("thunder level rises (event 8)", await t.until(() => kinds().includes("thunder_level_change"), { timeout: 4000 }), kinds());
      await t.cmd("/weather clear");
      t.check("rain ends (event 2)", await t.until(() => kinds().includes("stop_raining"), { timeout: 4000 }), kinds());
      events.stop();
    },
  },

  "lightning": {
    name: "Lightning",
    description: "A lightning bolt sets fire where it strikes (on Normal and harder) and turns creepers charged.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.summon("minecraft:creeper", t.at(3, 0, 0), '{NoAI:1b,Tags:["lt1"],PersistenceRequired:1b,active_effects:[{id:"minecraft:fire_resistance",duration:2000}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=lt1]"));
      await t.cmd(`/summon minecraft:lightning_bolt ${t.at(3, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5}`);
      t.check("fire appears where it struck", await waitState(t, t.at(3, 0, 0), "minecraft:fire", 2000));
      t.check("and the creeper becomes charged", await t.until(async () => (await t.cmd("/execute if entity @e[tag=lt1,nbt={powered:1b}]")).has("commands.execute.conditional.pass"), { timeout: 2000 }));
      await t.setblock(t.at(3, 0, 0), "minecraft:air");
    },
  },

  "world-border": {
    name: "World border",
    description: "Border changes reach clients (size, centre, lerping, warnings), and players outside it are hurt.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const border = t.capture(bot, ["world_border_size", "world_border_center", "world_border_lerp_size", "world_border_warning_delay", "world_border_warning_reach"]);
      t.onCleanup(async () => {
        await t.cmd("/worldborder center 0 0");
        await t.cmd("/worldborder set 59999968");
        await t.cmd("/worldborder warning distance 5");
      });
      await t.cmd("/worldborder set 1000");
      t.check("a new size is sent", await t.until(() => border.first("world_border_size") || border.first("world_border_lerp_size"), { timeout: 2000 }));
      await t.cmd(`/worldborder center ${t.center.x} ${t.center.z}`);
      t.check("a new centre is sent", await t.until(() => border.first("world_border_center"), { timeout: 2000 }));
      await t.cmd("/worldborder set 900 5");
      t.check("a moving border is sent as a lerp", await t.until(() => border.first("world_border_lerp_size"), { timeout: 2000 }));
      await t.cmd("/worldborder warning distance 20");
      t.check("warnings are sent", await t.until(() => border.first("world_border_warning_reach"), { timeout: 2000 }));
      await t.cmd(`/worldborder set 2`);
      await t.cmd(`/worldborder center ${t.center.x + 20} ${t.center.z}`);
      await t.cmd("/worldborder damage buffer 0");
      t.onCleanup(() => t.cmd("/worldborder damage buffer 5"));
      t.check("a player outside it is hurt", await t.until(() => bot.health < 20, { timeout: 5000 }), bot.health);
      border.stop();
    },
  },

  "difficulty": {
    name: "Difficulty",
    description: "Difficulty changes reach clients (Change Difficulty), and Peaceful removes hostile mobs.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const diff = t.capture(bot, ["difficulty"]);
      t.onCleanup(() => t.cmd("/difficulty normal"));
      await t.summon("minecraft:husk", t.at(3, 0, 0), '{NoAI:1b,Tags:["df1"],PersistenceRequired:1b}');
      await t.cmd("/difficulty hard");
      t.check("clients are told (Change Difficulty: hard)", await t.until(() => diff.first("difficulty", d => d.difficulty === 3 || d.difficulty === "hard"), { timeout: 2000 }), diff.of("difficulty"));
      await t.cmd("/difficulty peaceful");
      t.check("Peaceful removes hostile mobs", await t.until(async () => !(await t.cmd("/execute if entity @e[tag=df1]")).has("commands.execute.conditional.pass"), { timeout: 3000 }));
      diff.stop();
    },
  },

  "sleeping": {
    name: "Sleeping",
    description: "At night a player can sleep in a bed (sleeping pose, spawn point set); by day they are told they can only sleep at night.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const watcher = await t.bot("B");
      await t.tp(watcher, t.at(-3, 0, 3));
      await t.setblock(t.at(2, 0, 0), "minecraft:red_bed[facing=east,part=foot]");
      await t.setblock(t.at(3, 0, 0), "minecraft:red_bed[facing=east,part=head]");
      await t.cmd("/time set noon");
      const chat = t.capture(bot, ["system_chat"]);
      await bot.activateBlock(bot.blockAt(t.at(2, 0, 0))).catch(() => {});
      t.check("by day: only at night (block.minecraft.bed.no_sleep)", await t.until(() => chat.of("system_chat").some(d => JSON.stringify(d).includes("block.minecraft.bed.no_sleep")), { timeout: 2000 }));
      await t.cmd("/time set midnight");
      t.onCleanup(() => t.cmd("/time set noon"));
      await bot.activateBlock(bot.blockAt(t.at(2, 0, 0))).catch(() => {});
      const seen = () => watcher.players[bot.username]?.entity;
      t.check("at night: others see them sleeping", await t.until(() => seen()?.metadata?.[6] === 2, { timeout: 6000 }), seen()?.metadata?.[6]);
      t.check("and their spawn point is set", await t.until(async () => /SpawnX|respawn/.test((await t.cmd("/data get entity @s respawn", { bot: watcher, })).text) || (await t.cmd(`/data get entity ${bot.username} respawn`)).text.includes("pos"), { timeout: 2000 }));
      chat.stop();
    },
  },

  "nether-portals": {
    name: "Nether portals",
    description: "Lighting an obsidian frame fills it with portal blocks; a survival player standing in it for 4 seconds goes to the Nether.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(3, -1, -1), t.at(3, 3, 2), "minecraft:obsidian");
      await t.fill(t.at(3, 0, 0), t.at(3, 2, 1), "minecraft:air");
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:flint_and_steel", { bot });
      await t.sleep(300);
      await bot.lookAt(t.at(3, -1, 0).offset(0.5, 1, 0.5), true);
      require("../../lib/play").placeRaw(bot, t.at(3, -1, 0), 1);
      t.check("the frame fills with portal blocks", await waitState(t, t.at(3, 2, 1), "minecraft:nether_portal[axis=z]", 3000));
      await t.tp(bot, t.at(3, 0, 0).offset(0.5, 0, 0.5));
      t.check("standing in it takes them to the Nether", await t.until(() => bot.game.dimension === "the_nether", { timeout: 12000 }), bot.game.dimension);
      await t.cmd("/execute in minecraft:overworld run tp @s ~ 200 ~", { bot });
    },
  },

  "end-portals": {
    name: "End portals",
    description: "Placing the last Eye of Ender in a ring of 12 end portal frames opens the portal; entering it goes to the End, onto the obsidian platform.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const frames = [];
      for (const dz of [-1, 0, 1]) frames.push([t.at(-2, -1, dz), "east"], [t.at(2, -1, dz), "west"]);
      for (const dx of [-1, 0, 1]) frames.push([t.at(dx, -1, -2), "south"], [t.at(dx, -1, 2), "north"]);
      await t.fill(t.at(-2, -2, -2), t.at(2, -2, 2), "minecraft:stone");
      await t.fill(t.at(-1, -1, -1), t.at(1, -1, 1), "minecraft:air");
      for (const [i, [p, facing]] of frames.entries()) await t.cmd(`/setblock ${p.x} ${p.y} ${p.z} minecraft:end_portal_frame[facing=${facing},eye=${i !== 0}]`);
      await t.tp(bot, t.at(-4, 0, -1));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:ender_eye", { bot });
      await t.sleep(300);
      const last = frames[0][0];
      await bot.lookAt(last.offset(0.5, 0.9, 0.5), true);
      require("../../lib/play").placeRaw(bot, last, 1);
      t.check("the last eye goes in", await waitState(t, last, "minecraft:end_portal_frame[eye=true]", 2000));
      t.check("and the portal opens", await waitState(t, t.at(0, -1, 0), "minecraft:end_portal", 2000));
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, -0.5, 0.5));
      t.check("entering it goes to the End", await t.until(() => bot.game.dimension === "the_end", { timeout: 8000 }), bot.game.dimension);
      t.check("onto an obsidian platform at 100, 48, 0", await t.until(async () => (await t.cmd("/execute in minecraft:the_end if block 100 48 0 minecraft:obsidian")).has("commands.execute.conditional.pass"), { timeout: 3000 }));
      await t.cmd("/execute in minecraft:overworld run tp @s ~ 200 ~", { bot });
    },
  },

  "end-gateways": {
    name: "End gateways",
    description: "Entering an end gateway teleports the entity to its exit portal.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const exit = t.at(0, 0, 8);
      await t.cmd(`/setblock ${t.at(3, 0, 0).x} ${t.center.y} ${t.center.z} minecraft:end_gateway{exit_portal:[I;${exit.x},${exit.y},${exit.z}],ExactTeleport:1b}`);
      await t.tp(bot, t.at(3, 0, 0).offset(0.5, 0, 0.5));
      t.check("the player arrives at the exit", await t.until(() => bot.entity.position.distanceTo(exit.offset(0.5, 0, 0.5)) < 3, { timeout: 5000 }), bot.entity.position);
    },
  },
});
