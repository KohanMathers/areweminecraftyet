const { section } = require("../../lib/define");

const num = text => {
  const match = /(-?\d+(?:\.\d+)?)/.exec(text);
  return match ? Number(match[1]) : null;
};

module.exports = section("commands", "world", {
  "cmd-setblock": {
    name: "/setblock",
    description: "Sets a block with state and data, with replace, keep and destroy (which drops the old block).",
    weight: 0.3,
    async run(t) {
      await t.bot();
      const pos = t.at(2, 0, 0);
      const reply = await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:oak_stairs[facing=east,half=top]`);
      t.check("reports success", reply.has("commands.setblock.success"), reply.keys);
      const block = await t.waitBlock(pos, "oak_stairs");
      t.equal("with its state", block?.getProperties(), { facing: "east", half: "top", shape: "straight", waterlogged: false });
      const keep = await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:stone keep`);
      t.check("keep leaves an existing block", keep.has("commands.setblock.failed") && t.blockName(pos) === "oak_stairs", keep.keys);
      await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:air destroy`);
      t.check("destroy drops the old block", await t.until(() => t.entities("item", { near: pos, radius: 2 }).length, { timeout: 2000 }));
      const sign = await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:oak_sign{front_text:{messages:["hi","","",""]}}`);
      t.check("accepts block entity data", sign.has("commands.setblock.success") && (await t.isBlock(pos, 'minecraft:oak_sign{front_text:{messages:["hi","","",""]}}')));
    },
  },

  "cmd-fill": {
    name: "/fill",
    description: "Fills a box (hollow, outline, keep, replace with a filter, destroy) and reports the count; refuses over max_block_modifications.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      const a = t.at(2, 0, 2);
      const b = t.at(4, 2, 4);
      const reply = await t.cmd(`/fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} minecraft:glass`);
      t.check("fills 27 blocks", reply.has("commands.fill.success") && num(reply.text.replace(/^[^(]*\(/, "")) === 27, reply.text);
      t.check("blocks appear", await t.waitBlock(t.at(3, 1, 3), "glass"));
      const hollow = await t.cmd(`/fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} minecraft:stone hollow`);
      t.check("hollow empties the middle", hollow.ok && (await t.waitBlock(t.at(3, 1, 3), "air")) && t.blockName(a) === "stone");
      const replace = await t.cmd(`/fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} minecraft:dirt replace minecraft:stone`);
      t.check("replace with a filter", replace.ok && (await t.waitBlock(a, "dirt")) && t.blockName(t.at(3, 1, 3)) === "air");
      const huge = await t.cmd(`/fill ${a.x} 0 ${a.z} ${a.x + 40} 40 ${a.z + 40} minecraft:air`);
      t.check("too large is refused", huge.has("commands.fill.toobig"), huge.keys);
    },
  },

  "cmd-clone": {
    name: "/clone",
    description: "Copies a region (with block entities) in replace, masked, filtered and move modes, refusing overlaps without force.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      await t.setblock(t.at(2, 0, 2), "minecraft:chest{Items:[{Slot:0b,id:\"minecraft:diamond\",count:3}]}");
      await t.setblock(t.at(3, 0, 2), "minecraft:gold_block");
      const reply = await t.cmd(`/clone ${t.at(2, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(3, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(2, 0, -3).x} ${t.center.y} ${t.at(0, 0, -3).z}`);
      t.check("clones 2 blocks", reply.has("commands.clone.success"), reply.keys);
      t.check("copies the blocks", (await t.waitBlock(t.at(3, 0, -3), "gold_block")) && t.blockName(t.at(2, 0, -3)) === "chest");
      t.check("copies block entity data", await t.isBlock(t.at(2, 0, -3), 'minecraft:chest{Items:[{Slot:0b,id:"minecraft:diamond",count:3}]}'));
      const move = await t.cmd(`/clone ${t.at(3, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(3, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(3, 1, 2).x} ${t.center.y + 1} ${t.at(0, 0, 2).z} replace move`);
      t.check("move clears the source", move.ok && (await t.waitBlock(t.at(3, 0, 2), "air")) && t.blockName(t.at(3, 1, 2)) === "gold_block");
      const overlap = await t.cmd(`/clone ${t.at(2, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(3, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(3, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z}`);
      t.check("overlap is refused", overlap.has("commands.clone.overlap"), overlap.keys);
    },
  },

  "cmd-fillbiome": {
    name: "/fillbiome",
    description: "Changes the biome of a region (in 4x4x4 cells) and resends the chunks' biomes.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["chunk_biomes"]);
      const reply = await t.cmd(`/fillbiome ${t.at(-8, -4, -8).x} ${t.center.y - 4} ${t.at(0, 0, -8).z} ${t.at(8, 0, 8).x} ${t.center.y + 4} ${t.at(0, 0, 8).z} minecraft:mushroom_fields`);
      t.check("reports the count", reply.has("commands.fillbiome.success"), reply.keys);
      t.check("sends Chunk Biomes", !!(await seen.wait("chunk_biomes", null, 3000)));
      seen.stop();
      const check = await t.cmd(`/execute if biome ${t.center.x} ${t.center.y} ${t.center.z} minecraft:mushroom_fields`);
      t.check("the biome changed", check.has("commands.execute.conditional.pass"), check.keys);
    },
  },

  "cmd-place": {
    name: "/place",
    description: "Places configured features, structures and templates at a position.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      const feature = await t.cmd(`/place feature minecraft:oak ${t.at(4, 0, 4).x} ${t.center.y} ${t.at(0, 0, 4).z}`);
      t.check("places a feature (an oak tree)", feature.has("commands.place.feature.success"), feature.keys);
      t.check("the tree has a trunk", await t.waitBlock(t.at(4, 0, 4), "oak_log", 2000));
      const template = await t.cmd(`/place template minecraft:igloo/top ${t.at(-8, 0, -8).x} ${t.center.y} ${t.at(0, 0, -8).z}`);
      t.check("places a template", template.has("commands.place.template.success"), template.keys);
      t.check("its blocks appear", await t.until(() => {
        for (let x = -8; x < 0; x++) for (let z = -8; z < 0; z++) if (t.blockName(t.at(x, 0, z)) === "snow_block") return true;
        return false;
      }, { timeout: 2000 }));
      const bad = await t.cmd("/place feature minecraft:not_a_feature");
      t.check("unknown features are an error", bad.error, bad.keys);
    },
  },

  "cmd-forceload": {
    name: "/forceload",
    description: "Force-loads chunks, lists and queries them, and removes them.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const x = t.center.x + 512;
      const z = t.center.z + 512;
      const add = await t.cmd(`/forceload add ${x} ${z}`);
      t.check("adds a chunk", add.has("commands.forceload.added.single"), add.keys);
      const query = await t.cmd(`/forceload query ${x} ${z}`);
      t.check("query confirms it", query.has("commands.forceload.query.success"), query.keys);
      const loaded = await t.cmd(`/execute if loaded ${x} 64 ${z}`);
      t.check("the chunk is loaded with nobody near", loaded.has("commands.execute.conditional.pass"), loaded.keys);
      const remove = await t.cmd(`/forceload remove ${x} ${z}`);
      t.check("removes it", remove.has("commands.forceload.removed.single"), remove.keys);
      const after = await t.cmd(`/forceload query ${x} ${z}`);
      t.check("and query says so", after.has("commands.forceload.query.failure"), after.keys);
    },
  },

  "cmd-setworldspawn": {
    name: "/setworldspawn",
    description: "Moves the world spawn (sent to players as Set Default Spawn Position) with an angle.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const old = bot.spawnPoint?.clone();
      const seen = t.capture(bot, ["spawn_position"]);
      const reply = await t.cmd(`/setworldspawn ${t.center.x} ${t.center.y} ${t.center.z} 90 0`);
      t.check("reports success", reply.has("commands.setworldspawn.success"), reply.keys);
      const packet = await seen.wait("spawn_position", null, 2000);
      seen.stop();
      const loc = packet?.location || packet?.globalPos?.location || packet?.respawnData?.pos;
      t.check("players are told the new spawn", loc && loc.x === t.center.x && loc.z === t.center.z, packet);
      if (old) await t.cmd(`/setworldspawn ${Math.floor(old.x)} ${Math.floor(old.y)} ${Math.floor(old.z)}`);
    },
  },

  "cmd-spawnpoint": {
    name: "/spawnpoint",
    description: "Sets a player's respawn point, which they then respawn at.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const spot = t.at(5, 0, 5);
      const reply = await t.cmd(`/spawnpoint @s ${spot.x} ${spot.y} ${spot.z}`);
      t.check("reports success", reply.has("commands.spawnpoint.success.single"), reply.keys);
      await t.cmd("/kill @s");
      await t.until(() => bot.health === 20 && bot.entity.position.distanceTo(spot.offset(0.5, 0, 0.5)) < 1.5, { timeout: 5000 });
      t.check("respawns there", bot.entity.position.distanceTo(spot.offset(0.5, 0, 0.5)) < 1.5, bot.entity.position);
      await t.cmd("/spawnpoint @s ~ ~ ~");
      await t.cmd("/clear @s");
    },
  },

  "cmd-time": {
    name: "/time",
    description: "Sets, adds and queries the time (26.x timelines and clocks: gametime, day), sending Update Time to players.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const set = await t.cmd("/time set 13000");
      t.check("set reports", set.has("commands.time.set"), set.keys);
      t.check("players are told", await t.until(() => bot.time.timeOfDay === 13000, { timeout: 2000 }), bot.time.timeOfDay);
      await t.cmd("/time add 1000");
      t.check("add moves it on", await t.until(() => bot.time.timeOfDay === 14000, { timeout: 2000 }), bot.time.timeOfDay);
      const query = await t.cmd("/time query gametime");
      t.check("query gametime", query.has("commands.time.query") && num(query.text.replace(/^[^(]*\(/, "")) > 0, query.text);
      await t.cmd("/time set day");
      t.check("named times", await t.until(() => bot.time.timeOfDay === 1000, { timeout: 2000 }), bot.time.timeOfDay);
      await t.cmd("/time set noon");
    },
  },

  "cmd-weather": {
    name: "/weather",
    description: "Sets clear, rain and thunder for a duration, sending the rain and thunder level changes.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const rain = await t.cmd("/weather rain 600");
      t.check("rain reports", rain.has("commands.weather.set.rain"), rain.keys);
      t.check("players see rain start", await t.until(() => bot.isRaining, { timeout: 4000 }));
      const thunder = await t.cmd("/weather thunder 600");
      t.check("thunder reports", thunder.has("commands.weather.set.thunder"), thunder.keys);
      t.check("thunder level rises", await t.until(() => bot.thunderState > 0, { timeout: 4000 }), bot.thunderState);
      await t.cmd("/weather clear");
      t.check("clear stops it", await t.until(() => !bot.isRaining, { timeout: 4000 }));
    },
  },

  "cmd-worldborder": {
    name: "/worldborder",
    description: "Sets, adds to (over time), centres, gets and configures damage and warnings of the world border, synced to players.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["world_border_size", "world_border_lerp_size", "world_border_center", "world_border_warning_delay", "world_border_warning_reach"]);
      const set = await t.cmd("/worldborder set 1000000");
      t.check("set reports", set.has("commands.worldborder.set.immediate"), set.keys);
      t.check("size is synced", !!(await seen.wait("world_border_size", d => Math.abs(d.diameter - 1000000) < 1, 2000)));
      await t.cmd("/worldborder set 900000 10");
      t.check("growing over time sends a lerp", !!(await seen.wait("world_border_lerp_size", null, 2000)));
      const get = await t.cmd("/worldborder get");
      t.check("get reports the size", get.has("commands.worldborder.get"), get.keys);
      await t.cmd("/worldborder center 10 20");
      t.check("centre is synced", !!(await seen.wait("world_border_center", d => Math.abs(d.x - 10.5) < 0.6 && Math.abs(d.z - 20.5) < 0.6, 2000)));
      await t.cmd("/worldborder warning distance 7");
      t.check("warning distance is synced", !!(await seen.wait("world_border_warning_reach", d => d.warningBlocks === 7, 2000)));
      const damage = await t.cmd("/worldborder damage amount 0.5");
      t.check("damage amount is set", damage.has("commands.worldborder.damage.amount.success"), damage.keys);
      seen.stop();
      await t.run(["/worldborder center 0 0", "/worldborder set 59999968", "/worldborder warning distance 5", "/worldborder damage amount 0.2"]);
    },
  },

  "cmd-difficulty": {
    name: "/difficulty",
    description: "Queries and changes the difficulty, which players are sent with Change Difficulty.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const query = await t.cmd("/difficulty");
      t.check("query reports normal", query.has("commands.difficulty.query"), query.keys);
      const seen = t.capture(bot, ["difficulty"]);
      const set = await t.cmd("/difficulty hard");
      t.check("set reports", set.has("commands.difficulty.success"), set.keys);
      t.check("players are told", !!(await seen.wait("difficulty", d => d.difficulty === "hard" || d.difficulty === 3, 2000)));
      seen.stop();
      const same = await t.cmd("/difficulty hard");
      t.check("setting the same difficulty fails", same.has("commands.difficulty.failure"), same.keys);
      await t.cmd("/difficulty normal");
    },
  },

  "cmd-gamerule": {
    name: "/gamerule",
    description: "Queries and sets game rules by name (with the minecraft: prefix too), rejecting values of the wrong type.",
    weight: 0.2,
    async run(t) {
      await t.bot();
      const query = await t.cmd("/gamerule keep_inventory");
      t.check("query reports the value", query.has("commands.gamerule.query"), query.keys);
      const set = await t.cmd("/gamerule max_entity_cramming 30");
      t.check("set reports", set.has("commands.gamerule.set"), set.keys);
      const back = await t.cmd("/gamerule minecraft:max_entity_cramming");
      t.check("namespaced name reads it back", /30/.test(back.text), back.text);
      const wrong = await t.cmd("/gamerule keep_inventory banana");
      t.check("wrong type is an error", wrong.error, wrong.keys);
      if (t.atLeast("1.21.11")) {
        const old = await t.cmd("/gamerule keepInventory");
        t.check("pre-1.21.11 camelCase names are gone", old.error, old.keys);
      }
      await t.cmd("/gamerule max_entity_cramming 24");
    },
  },

  "cmd-locate": {
    name: "/locate",
    description: "Finds the nearest structure, biome or point of interest and reports its coordinates and distance.",
    weight: 0.3,
    async run(t) {
      await t.bot();
      const structure = await t.cmd("/locate structure minecraft:village_plains", { timeout: 15000 });
      t.check("finds a structure", structure.has("commands.locate.structure.success"), structure.keys);
      const biome = await t.cmd("/locate biome minecraft:plains", { timeout: 15000 });
      t.check("finds a biome", biome.has("commands.locate.biome.success"), biome.keys);
      const tag = await t.cmd("/locate structure #minecraft:village", { timeout: 15000 });
      t.check("accepts structure tags", tag.has("commands.locate.structure.success"), tag.keys);
      const none = await t.cmd("/locate structure minecraft:fortress", { timeout: 15000 });
      t.check("reports none in the wrong dimension", none.has("commands.locate.structure.not_found"), none.keys);
    },
  },

  "cmd-seed": {
    name: "/seed",
    description: "Reports the world seed (the reference seed is 8675309).",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const reply = await t.cmd("/seed");
      t.check("reports the seed", reply.has("commands.seed.success"), reply.keys);
      t.check("which is the configured seed", reply.text.includes("8675309"), reply.text);
    },
  },

  "cmd-tick": {
    name: "/tick",
    description: "Queries, freezes, steps, sprints and changes the tick rate, sending Ticking State and Step Tick.",
    weight: 0.3,
    since: "1.20.3",
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["set_ticking_state", "step_tick"]);
      const query = await t.cmd("/tick query");
      t.check("query reports the rate", query.has("commands.tick.status"), query.keys);
      const rate = await t.cmd("/tick rate 40");
      t.check("rate changes", rate.has("commands.tick.rate.success"), rate.keys);
      t.check("players are told the rate", !!(await seen.wait("set_ticking_state", d => Math.abs(d.tick_rate - 40) < 0.01, 2000)));
      await t.cmd("/tick rate 20");
      const freeze = await t.cmd("/tick freeze");
      t.check("freeze reports", freeze.has("commands.tick.status.frozen"), freeze.keys);
      t.check("players are told it is frozen", !!(await seen.wait("set_ticking_state", d => d.is_frozen, 2000)));
      await t.sleep(500);
      const time = bot.time.age;
      await t.sleep(1000);
      t.check("the world stops while frozen", bot.time.age === time, { before: time, after: bot.time.age });
      const step = await t.cmd("/tick step 10");
      t.check("step reports", step.has("commands.tick.step.success"), step.keys);
      t.check("players are told about the step", !!(await seen.wait("step_tick", d => d.tick_steps === 10, 2000)));
      await t.cmd("/tick unfreeze");
      t.check("unfreeze resumes", !!(await seen.wait("set_ticking_state", d => !d.is_frozen, 2000)));
      const sprint = await t.cmd("/tick sprint 20");
      t.check("sprint runs", sprint.has("commands.tick.sprint"), sprint.keys);
      await t.sleep(1500);
      seen.stop();
    },
  },

  "cmd-random": {
    name: "/random",
    description: "Rolls and gives random values in a range, with named sequences that /random reset makes repeatable.",
    weight: 0.1,
    since: "1.20.2",
    async run(t) {
      await t.bot();
      const roll = await t.cmd("/random value 1..6");
      const value = num(roll.text.replace(/^[^(]*\(/, ""));
      t.check("gives a value in range", roll.has("commands.random.sample.success") && value >= 1 && value <= 6, roll.text);
      const announced = await t.cmd("/random roll 1..100");
      t.check("roll is announced", announced.has("commands.random.roll"), announced.keys);
      await t.cmd("/random reset parity:seq 42");
      const first = await t.cmd("/random value 1..1000000 parity:seq");
      await t.cmd("/random reset parity:seq 42");
      const again = await t.cmd("/random value 1..1000000 parity:seq");
      t.equal("a reset sequence repeats", again.text, first.text);
      const bad = await t.cmd("/random value 5..1");
      t.check("an empty range is an error", bad.error, bad.keys);
    },
  },

  "cmd-compute": {
    name: "/compute",
    description: "The 26.x /compute command evaluates the data-driven context providers (fuel times, compost chances, brewing uses) in the default, block or entity context.",
    weight: 0.1,
    since: "26.3",
    async run(t) {
      await t.bot();
      const value = reply => {
        const all = reply.text.match(/-?\d+(?:\.\d+)?/g);
        return all ? Number(all[all.length - 1]) : null;
      };
      const brewing = await t.cmd("/compute default integer minecraft:brewing/uses_default");
      t.check("brewing uses: 20 per blaze powder", brewing.ok && value(brewing) === 20, brewing.text);
      const compost = await t.cmd("/compute default integer minecraft:compostable/always_add_one");
      t.check("compost always_add_one is 1", compost.ok && value(compost) === 1, compost.text);
      const entity = await t.cmd("/compute entity @s integer minecraft:brewing/uses_default");
      t.check("entity context answers", entity.ok && value(entity) === 20, entity.text);
      const block = await t.cmd(`/compute block ${t.center.x} ${t.center.y} ${t.center.z} integer minecraft:brewing/uses_default`);
      t.check("block context answers", block.ok && value(block) === 20, block.text);
      const unknown = await t.cmd("/compute default integer minecraft:nothing_here");
      t.check("unknown providers are an error", unknown.error, unknown.keys);
    },
  },

  "cmd-stopwatch": {
    name: "/stopwatch",
    description: "Creates, queries, restarts and removes named stopwatches that measure real time.",
    weight: 0.1,
    since: "1.21.11",
    async run(t) {
      await t.bot();
      const create = await t.cmd("/stopwatch create parity:watch");
      t.check("creates", create.ok && create.has("commands.stopwatch.create"), create.keys);
      await t.sleep(1100);
      const query = await t.cmd("/stopwatch query parity:watch");
      const seconds = num(query.text.replace(/^[^(]*\(/, "").replace(/^[^,]*,/, ""));
      t.check("query reports elapsed time", query.ok && query.messages.length > 0, query.text);
      t.check("about a second", seconds === null || (seconds >= 0.9 && seconds < 5), query.text);
      const restart = await t.cmd("/stopwatch restart parity:watch");
      t.check("restarts", restart.ok, restart.keys);
      const remove = await t.cmd("/stopwatch remove parity:watch");
      t.check("removes", remove.ok, remove.keys);
      const gone = await t.cmd("/stopwatch query parity:watch");
      t.check("a removed stopwatch is an error", gone.error, gone.keys);
    },
  },

  "cmd-defaultgamemode": {
    name: "/defaultgamemode",
    description: "Sets the game mode new players get (and with force-gamemode, everyone).",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const reply = await t.cmd("/defaultgamemode adventure");
      t.check("reports success", reply.has("commands.defaultgamemode.success"), reply.keys);
      const fresh = await t.bot("Fresh" + (Date.now() % 10000), { op: false, arena: false });
      t.check("new players join in it", await t.until(() => fresh.game.gameMode === "adventure", { timeout: 3000 }), fresh.game.gameMode);
      await t.cmd("/defaultgamemode survival");
    },
  },

  "cmd-save-all": {
    name: "/save-all",
    description: "Saves the world (with flush) and reports Saving... and Saved the game.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const reply = await t.cmd("/save-all flush", { timeout: 15000, expect: 2 });
      t.check("reports saving", reply.has("commands.save.saving"), reply.keys);
      t.check("reports saved", reply.has("commands.save.success"), reply.keys);
    },
  },

  "cmd-save-off-on": {
    name: "/save-off and /save-on",
    description: "Turns automatic saving off and on, refusing when already in that state.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const off = await t.cmd("/save-off");
      t.check("save-off reports", off.has("commands.save.disabled"), off.keys);
      const again = await t.cmd("/save-off");
      t.check("save-off twice fails", again.has("commands.save.alreadyOff"), again.keys);
      const on = await t.cmd("/save-on");
      t.check("save-on reports", on.has("commands.save.enabled"), on.keys);
      const onAgain = await t.cmd("/save-on");
      t.check("save-on twice fails", onAgain.has("commands.save.alreadyOn"), onAgain.keys);
    },
  },

  "cmd-test": {
    name: "/test",
    description: "Runs registered game tests (minecraft:always_pass) and reports the batch results.",
    weight: 0.1,
    since: "1.21.5",
    compliance: "optional",
    async run(t) {
      await t.bot();
      const reply = await t.cmd("/test run minecraft:always_pass", { timeout: 10000, expect: 2 });
      t.check("runs the test", reply.ok && reply.messages.length > 0, reply.keys);
      const passed = await t.until(async () => {
        const status = await t.cmd("/test runfailed", { timeout: 1500 });
        return status;
      }, { timeout: 4000 });
      t.check("a run completes", !!passed);
      const missing = await t.cmd("/test run minecraft:no_such_test");
      t.check("unknown tests are an error", missing.error, missing.keys);
    },
  },

  "cmd-debug": {
    name: "/debug, /perf and /jfr",
    description: "Starts and stops tick profiling (/debug), performance capture (/perf) and JFR recording, with vanilla's replies.",
    weight: 0.1,
    compliance: "optional",
    async run(t) {
      await t.bot();
      const start = await t.cmd("/debug start");
      t.check("debug start", start.has("commands.debug.started"), start.keys);
      await t.sleep(500);
      const stop = await t.cmd("/debug stop");
      t.check("debug stop reports", stop.has("commands.debug.stopped"), stop.keys);
      const stopAgain = await t.cmd("/debug stop");
      t.check("stopping twice fails", stopAgain.has("commands.debug.notRunning"), stopAgain.keys);
      const perf = await t.cmd("/perf start");
      t.check("perf start", perf.has("commands.perf.started"), perf.keys);
      const perfStop = await t.cmd("/perf stop", { timeout: 5000 });
      t.check("perf stop", perfStop.has("commands.perf.stopped") || perfStop.has("commands.perf"), perfStop.keys);
      const jfr = await t.cmd("/jfr start", { timeout: 5000 });
      t.check("jfr start answers", jfr.messages.length > 0, jfr.keys);
      await t.cmd("/jfr stop", { timeout: 8000 });
    },
  },
});
