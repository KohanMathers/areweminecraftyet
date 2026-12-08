const { section } = require("../../lib/define");
const packets = require("../../lib/packets");
const { health } = require("../../lib/entity");
const { translateKeys, normalize } = require("../../lib/chat");
const gamerules = require("../../lib/gamerules");

const DEFAULTS = {
  advance_time: "true", advance_weather: "true", allow_entering_nether_using_portals: "true", block_drops: "true",
  block_explosion_drop_decay: "true", command_block_output: "true", command_blocks_work: "true", drowning_damage: "true",
  elytra_movement_check: "true", ender_pearls_vanish_on_death: "true", entity_drops: "true", fall_damage: "true",
  fire_damage: "true", fire_spread_radius_around_player: "128", forgive_dead_players: "true", freeze_damage: "true",
  global_sound_events: "true", immediate_respawn: "false", keep_inventory: "false", lava_source_conversion: "false",
  limited_crafting: "false", locator_bar: "true", log_admin_commands: "true", max_block_modifications: "32768",
  max_command_forks: "65536", max_command_sequence_length: "65536", max_entity_cramming: "24",
  max_snow_accumulation_height: "1", mob_drops: "true", mob_explosion_drop_decay: "true", mob_griefing: "true",
  natural_health_regeneration: "true", player_movement_check: "true", players_nether_portal_creative_delay: "0",
  players_nether_portal_default_delay: "80", players_sleeping_percentage: "100", projectiles_can_break_blocks: "true",
  pvp: "true", raids: "true", random_tick_speed: "3", reduced_debug_info: "false", respawn_radius: "10",
  send_command_feedback: "true", show_advancement_messages: "true", show_death_messages: "true", spawn_mobs: "true",
  spawn_monsters: "true", spawn_patrols: "true", spawn_phantoms: "true", spawn_wandering_traders: "true",
  spawn_wardens: "true", spawner_blocks_work: "true", spectators_generate_chunks: "true", spread_vines: "true",
  tnt_explodes: "true", tnt_explosion_drop_decay: "false", universal_anger: "false", water_source_conversion: "true",
};
const PREFLIGHT_CHANGED = new Set(["advance_time", "advance_weather", "spawn_mobs", "spawn_monsters", "spawn_patrols", "spawn_phantoms", "spawn_wandering_traders"]);

async function read(t, name) {
  const reply = await t.cmd(`/gamerule ${name}`);
  const match = /(-?\d+|true|false)\)?\s*$/.exec(reply.text.trim());
  if (!match) return null;
  // Before 1.21.11 some rules were their opposite (raids was disableRaids); read them back as the new rule.
  if (gamerules.inverted(name, t.version) && /^(true|false)$/.test(match[1])) return match[1] === "true" ? "false" : "true";
  return match[1];
}

async function rule(t, name, value) {
  const before = await read(t, name);
  if (before !== null) t.onCleanup(() => t.cmd(`/gamerule ${name} ${before}`));
  const reply = await t.cmd(`/gamerule ${name} ${value}`);
  return reply.has("commands.gamerule.set");
}

async function basics(t, name) {
  await t.bot();
  const value = await read(t, name);
  if (PREFLIGHT_CHANGED.has(name)) t.check(`${name} exists`, value !== null, value);
  else t.equal(`${name} defaults to ${DEFAULTS[name]}`, value, DEFAULTS[name]);
  const numeric = /^\d+$/.test(DEFAULTS[name]);
  const wrong = await t.cmd(`/gamerule ${name} ${numeric ? "yes" : "7"}`);
  t.check("rejects a value of the wrong type", wrong.error, wrong.keys);
}

async function survivor(t, suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  await t.until(() => bot.game.gameMode === "survival" && bot.health === 20, { timeout: 3000 });
  return bot;
}

async function both(t, name, values, observe) {
  const results = [];
  for (const value of values) {
    await rule(t, name, value);
    results.push(await observe(value));
  }
  return results;
}

async function portal(t) {
  await t.fill(t.at(3, -1, -1), t.at(3, 3, 2), "minecraft:obsidian");
  await t.fill(t.at(3, 0, 0), t.at(3, 2, 1), "minecraft:air");
  await t.fill(t.at(3, 0, 0), t.at(3, 2, 1), "minecraft:nether_portal[axis=z]");
}

async function home(t, bot) {
  await t.cmd(`/execute in minecraft:overworld run tp @s ${t.center.x} ${t.center.y} ${t.center.z}`, { bot });
  await t.until(() => bot.game.dimension === "overworld", { timeout: 5000 });
}

function nearbyItems(t, pos, radius = 4) {
  return t.entities("item", { near: pos, radius });
}

function feature(name, title, description, weight, test) {
  return {
    [`gamerule-${name.replace(/_/g, "-")}`]: {
      name: `Game Rule: ${name}`,
      description: `${title}. ${description}`,
      weight,
      ...(gamerules.since(name) ? { since: gamerules.since(name) } : {}),
      async run(t) {
        await basics(t, name);
        if (test) await test(t);
      },
    },
  };
}

module.exports = section("server", "gamerules", {
  ...feature("advance_time", "Daylight cycle", "When false the time of day stops (and clients are told it is not advancing).", 0.2, async t => {
    const bot = t.bots.get("A");
    await rule(t, "advance_time", "true");
    const start = bot.time.timeOfDay;
    await t.sleep(1500);
    t.check("true: time moves", bot.time.timeOfDay > start, { start, now: bot.time.timeOfDay });
    await rule(t, "advance_time", "false");
    await t.sleep(300);
    const frozen = bot.time.timeOfDay;
    await t.sleep(1500);
    t.check("false: time stands still", bot.time.timeOfDay === frozen, { frozen, now: bot.time.timeOfDay });
  }),

  ...feature("advance_weather", "Weather cycle", "When false the weather never changes on its own, even when its duration runs out.", 0.2, async t => {
    const bot = t.bots.get("A");
    await rule(t, "advance_weather", "false");
    await t.cmd("/weather rain 1");
    await t.until(() => bot.isRaining, { timeout: 3000 });
    await t.sleep(2500);
    t.check("false: rain outlasts its duration", bot.isRaining);
    await rule(t, "advance_weather", "true");
    t.check("true: the weather moves on", await t.until(() => !bot.isRaining, { timeout: 6000 }));
    await t.cmd("/weather clear");
  }),

  ...feature("allow_entering_nether_using_portals", "Nether portals", "When false players standing in a nether portal are not taken to the Nether.", 0.2, async t => {
    const bot = t.bots.get("A");
    await portal(t);
    t.check("the portal stands", await t.isBlock(t.at(3, 1, 0), "minecraft:nether_portal"));
    await rule(t, "allow_entering_nether_using_portals", "false");
    await t.tp(bot, t.at(3, 0, 0));
    await t.sleep(2000);
    t.equal("false: stays in the overworld", bot.game.dimension, "overworld");
    await t.tp(bot, t.at(0, 0, 0));
    await rule(t, "allow_entering_nether_using_portals", "true");
    await t.sleep(1000);
    await t.tp(bot, t.at(3, 0, 0));
    t.check("true: a creative player goes straight through", await t.until(() => bot.game.dimension === "the_nether", { timeout: 6000 }), bot.game.dimension);
    await home(t, bot);
  }),

  ...feature("block_drops", "Block drops", "When false broken blocks drop nothing.", 0.2, async t => {
    const [on, off] = await both(t, "block_drops", ["true", "false"], async value => {
      const pos = t.at(value === "true" ? 3 : -3, 0, 0);
      await t.setblock(pos, "minecraft:oak_planks");
      await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:air destroy`);
      await t.sleep(700);
      return nearbyItems(t, pos, 1.5).length;
    });
    t.check("true: drops the block", on > 0, on);
    t.equal("false: drops nothing", off, 0);
  }),

  ...feature("block_explosion_drop_decay", "Explosion drop decay (blocks)", "When false every block destroyed by a block explosion (a bed in the Nether, respawn anchors) drops.", 0.1, null),

  ...feature("command_block_output", "Command block output", "When true command blocks' broadcast feedback (such as /weather) reaches operators; when false it does not.", 0.2, async t => {
    const watcher = await t.bot("B");
    const run = async value => {
      await rule(t, "command_block_output", value);
      const chat = t.capture(watcher, ["system_chat"]);
      const pos = t.at(4, 0, value === "true" ? 4 : -4);
      await t.setblock(pos, 'minecraft:command_block{Command:"weather clear",auto:1b}');
      await t.sleep(1200);
      chat.stop();
      return chat.of("system_chat").some(d => JSON.stringify(d.content).includes("commands.weather.set.clear"));
    };
    t.check("true: operators see the feedback", await run("true"));
    t.check("false: they do not", !(await run("false")));
  }),

  ...feature("command_blocks_work", "Command blocks enabled", "When false command blocks run nothing.", 0.2, async t => {
    const run = async (value, x) => {
      await rule(t, "command_blocks_work", value);
      const pos = t.at(x, 0, 4);
      await t.setblock(pos, `minecraft:command_block{Command:"setblock ~ ~1 ~ minecraft:gold_block",auto:1b}`);
      return t.waitBlock(pos.offset(0, 1, 0), "gold_block", 1500);
    };
    t.check("true: they run", await run("true", 3));
    t.check("false: they do not", !(await run("false", -3)));
  }),

  ...feature("drowning_damage", "Drowning damage", "When false players out of air take no drowning damage (mobs still drown).", 0.2, async t => {
    const bot = await survivor(t, "D");
    await t.fill(t.at(2, -3, 2), t.at(2, -1, 2), "minecraft:water");
    await t.setblock(t.at(2, 0, 2), "minecraft:glass");
    await rule(t, "drowning_damage", "false");
    await t.tp(bot, t.at(2, -3, 2));
    await t.until(() => bot.oxygenLevel === 0, { timeout: 20000 });
    await t.sleep(2000);
    t.equal("false: a player out of air is not hurt", bot.health, 20);
    await rule(t, "drowning_damage", "true");
    t.check("true: they drown", await t.until(() => bot.health < 20, { timeout: 3000 }), bot.health);
    await t.tp(bot, t.center);
    await t.fill(t.at(2, -3, 2), t.at(2, 0, 2), "minecraft:stone");
  }),

  ...feature("elytra_movement_check", "Elytra movement check", "When false the server skips its moved-too-quickly check for gliding players.", 0.1, null),

  ...feature("ender_pearls_vanish_on_death", "Ender pearls vanish on death", "When true a player's thrown ender pearls disappear when they die.", 0.1, async t => {
    await rule(t, "ender_pearls_vanish_on_death", "true");
    const bot = await survivor(t, "P");
    await t.hold(bot, "minecraft:ender_pearl", 1);
    await bot.look(0, Math.PI / 2.2, true);
    bot.activateItem();
    const pearl = await t.until(() => t.entities("ender_pearl", { bot: t.bots.get("A"), radius: 40 })[0], { timeout: 2000 });
    await t.cmd("/kill @s", { bot });
    t.check("the pearl is removed when its owner dies", pearl && (await t.until(() => !t.bots.get("A").entities[pearl.id], { timeout: 3000 })));
  }),

  ...feature("entity_drops", "Entity drops", "When false non-mob entities (minecarts, armor stands, frames) drop nothing when broken.", 0.2, async t => {
    const run = async (value, x) => {
      await rule(t, "entity_drops", value);
      await t.summon("minecraft:minecart", t.at(x, 0, 0));
      await t.cmd(`/damage @e[type=minecraft:minecart,limit=1,sort=nearest,x=${t.at(x, 0, 0).x},y=${t.center.y},z=${t.center.z},distance=..2] 100 minecraft:generic`);
      await t.sleep(800);
      return nearbyItems(t, t.at(x, 0, 0), 2).length;
    };
    t.check("true: a broken minecart drops", (await run("true", 4)) > 0);
    t.equal("false: it does not", await run("false", -4), 0);
  }),

  ...feature("fall_damage", "Fall damage", "When false falling hurts nobody.", 0.2, async t => {
    const bot = await survivor(t, "F");
    await rule(t, "fall_damage", "false");
    await t.cmd(`/tp @s ${t.center.x + 0.5} ${t.center.y + 12} ${t.center.z + 0.5}`, { bot });
    await t.until(() => bot.entity.onGround && bot.entity.position.y < t.center.y + 1, { timeout: 5000 });
    await t.sleep(500);
    t.equal("false: a 12 block fall does nothing", bot.health, 20);
    await rule(t, "fall_damage", "true");
    await t.cmd(`/tp @s ${t.center.x + 0.5} ${t.center.y + 12} ${t.center.z + 0.5}`, { bot });
    t.check("true: it hurts", await t.until(() => bot.health < 20, { timeout: 5000 }), bot.health);
  }),

  ...feature("fire_damage", "Fire damage", "When false fire and lava do not hurt players (mobs still burn).", 0.2, async t => {
    const bot = await survivor(t, "F");
    await t.setblock(t.at(3, 0, 3), "minecraft:fire");
    await rule(t, "fire_damage", "false");
    await t.tp(bot, t.at(3, 0, 3));
    await t.sleep(2000);
    t.equal("false: standing in fire does nothing", bot.health, 20);
    await rule(t, "fire_damage", "true");
    t.check("true: it burns", await t.until(() => bot.health < 20, { timeout: 3000 }), bot.health);
    await t.tp(bot, t.center);
    await t.cmd("/setblock ~ ~ ~ minecraft:air", { bot });
  }),

  ...feature("fire_spread_radius_around_player", "Fire spread radius", "Fire only spreads and burns out within this many blocks of a player (-1 means everywhere).", 0.1, null),

  ...feature("forgive_dead_players", "Forgive dead players", "When true angered neutral mobs stop being angry at a player who dies.", 0.1, async t => {
    const bot = await survivor(t, "V");
    await rule(t, "forgive_dead_players", "true");
    await t.summon("minecraft:zombified_piglin", t.at(4, 0, 0), '{Tags:["fg1"],PersistenceRequired:1b,attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
    t.onCleanup(() => t.cmd("/kill @e[tag=fg1]"));
    await t.cmd(`/damage @e[tag=fg1,limit=1] 1 minecraft:player_attack by ${bot.username}`);
    t.check("the piglin is angry at the player", await t.until(async () => (await t.cmd("/execute if data entity @e[tag=fg1,limit=1] angry_at")).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    await t.cmd(`/kill ${bot.username}`);
    t.check("true: once the player dies it forgives them", await t.until(async () => !(await t.cmd("/execute if data entity @e[tag=fg1,limit=1] angry_at")).has("commands.execute.conditional.pass"), { timeout: 3000 }));
  }),

  ...feature("freeze_damage", "Freeze damage", "When false freezing in powder snow does not hurt players (mobs still freeze).", 0.2, async t => {
    const bot = await survivor(t, "Z");
    await t.fill(t.at(3, 0, 3), t.at(3, 1, 3), "minecraft:powder_snow");
    await rule(t, "freeze_damage", "false");
    await t.tp(bot, t.at(3, 0, 3));
    await t.sleep(9000);
    t.equal("false: fully frozen and not hurt", bot.health, 20);
    await rule(t, "freeze_damage", "true");
    t.check("true: freezing hurts", await t.until(() => bot.health < 20, { timeout: 4000 }), bot.health);
    await t.tp(bot, t.center);
  }),

  ...feature("global_sound_events", "Global sound events", "When true world-wide sounds (wither spawning, end portals opening, the dragon dying) are heard by every player.", 0.1, null),

  ...feature("immediate_respawn", "Immediate respawn", "When true dead players skip the death screen (the client is told with game event 11).", 0.2, async t => {
    const bot = t.bots.get("A");
    const seen = t.capture(bot, ["game_state_change"]);
    await rule(t, "immediate_respawn", "true");
    t.check("clients are told", !!(await seen.wait("game_state_change", d => (d.reason === 11 || d.reason === "immediate_respawn") && d.gameMode === 1, 2000)));
    seen.stop();
  }),

  ...feature("keep_inventory", "Keep inventory", "When true players keep their items and experience when they die.", 0.3, async t => {
    await rule(t, "keep_inventory", "true");
    const bot = await survivor(t, "K");
    await t.give(bot, "minecraft:diamond", 7);
    await t.cmd("/experience add @s 5 levels", { bot });
    await t.cmd("/kill @s", { bot });
    await t.until(() => bot.health === 20, { timeout: 5000 });
    await t.sleep(500);
    const kept = (await t.cmd("/clear @s minecraft:diamond 0", { bot })).text;
    t.check("true: items are kept", /7/.test(kept), kept);
    t.equal("and experience", bot.experience.level, 5);
  }),

  ...feature("lava_source_conversion", "Lava source conversion", "When true lava between two sources becomes a source, as water does.", 0.2, async t => {
    const run = async (value, z) => {
      await rule(t, "lava_source_conversion", value);
      await t.fill(t.at(2, -1, z - 1), t.at(6, -1, z + 1), "minecraft:stone");
      await t.setblock(t.at(3, 0, z), "minecraft:lava");
      await t.setblock(t.at(5, 0, z), "minecraft:lava");
      await t.sleep(3000);
      return t.isBlock(t.at(4, 0, z), "minecraft:lava[level=0]");
    };
    t.check("true: the gap fills with a source", await run("true", 4));
    t.check("false: it stays flowing", !(await run("false", -4)));
    await t.fill(t.at(2, 0, -6), t.at(6, 0, 6), "minecraft:air");
  }),

  ...feature("limited_crafting", "Limited crafting", "When true players can only craft recipes they have unlocked (the client is told with game event 12).", 0.1, async t => {
    const bot = t.bots.get("A");
    const seen = t.capture(bot, ["game_state_change"]);
    await rule(t, "limited_crafting", "true");
    t.check("clients are told", !!(await seen.wait("game_state_change", d => (d.reason === 12 || d.reason === "limited_crafting") && d.gameMode === 1, 2000)));
    seen.stop();
  }),

  ...feature("locator_bar", "Locator bar", "When false players are not sent each other's waypoints for the locator bar.", 0.1, async t => {
    const watcher = await t.bot("B");
    const seen = t.capture(watcher, ["tracked_waypoint"]);
    await rule(t, "locator_bar", "false");
    await t.sleep(500);
    await rule(t, "locator_bar", "true");
    t.check("turning it on sends waypoints", !!(await seen.wait("tracked_waypoint", null, 3000)));
    seen.stop();
  }),

  ...feature("log_admin_commands", "Log admin commands", "When true operators' commands (such as /weather) are written to the server log. It does not change what other operators see: they get the grey italic message either way (send_command_feedback decides that).", 0.1, async t => {
    const watcher = await t.bot("B");
    const run = async value => {
      await rule(t, "log_admin_commands", value);
      const chat = t.capture(watcher, ["system_chat"]);
      await t.cmd("/weather clear");
      await t.sleep(500);
      chat.stop();
      return chat.of("system_chat").some(d => JSON.stringify(d.content).includes("chat.type.admin"));
    };
    t.check("true: other operators see it", await run("true"));
    t.check("false: other operators still see it (the rule only affects the log)", await run("false"));
  }),

  ...feature("max_block_modifications", "Max block modifications", "Caps how many blocks /fill, /clone and /fillbiome may change.", 0.1, async t => {
    await rule(t, "max_block_modifications", "10");
    const reply = await t.cmd(`/fill ${t.at(2, 0, 2).x} ${t.center.y} ${t.at(0, 0, 2).z} ${t.at(4, 2, 4).x} ${t.center.y + 2} ${t.at(0, 0, 4).z} minecraft:glass`);
    t.check("a 27 block fill is too big with a cap of 10", reply.has("commands.fill.toobig"), reply.keys);
  }),

  ...feature("max_command_forks", "Max command forks", "Caps how many contexts a command (execute as/at) may fork into.", 0.1, async t => {
    for (let i = 0; i < 4; i++) await t.summon("minecraft:armor_stand", t.at(3, 0, i - 2), '{Tags:["fork1"]}');
    t.onCleanup(() => t.cmd("/kill @e[tag=fork1]"));
    await rule(t, "max_command_forks", "2");
    await t.cmd("/execute as @e[tag=fork1] run tag @s add forked");
    const r = await t.cmd("/execute if entity @e[tag=forked]");
    const n = r.has("commands.execute.conditional.pass_count") ? Number(r.text.match(/\d+/g)?.pop()) : 0;
    t.check("set to 2: a command forking over 4 entities is cut short", n < 4, n);
  }),

  ...feature("max_command_sequence_length", "Max command sequence length", "Caps how many commands a function may run in one go.", 0.1, null),

  ...feature("max_entity_cramming", "Max entity cramming", "Mobs pushed together beyond this count take cramming damage.", 0.2, async t => {
    await rule(t, "max_entity_cramming", "3");
    await t.fill(t.at(3, -1, 3), t.at(3, -1, 3), "minecraft:stone");
    const pigs = [];
    for (let i = 0; i < 6; i++) pigs.push(await t.summon("minecraft:pig", t.at(3, 0, 3)));
    t.check("crammed pigs are hurt", await t.until(() => pigs.some(p => p && health(p) < 10), { timeout: 4000 }));
  }),

  ...feature("max_snow_accumulation_height", "Max snow accumulation", "How many layers snow may pile up to while it snows.", 0.1, async t => {
    const a = t.at(-6, -2, 2), b = t.at(-3, 30, 5);
    const biome = id => t.cmd(`/fillbiome ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} ${id}`);
    await biome("minecraft:snowy_plains");
    t.onCleanup(() => biome("minecraft:plains"));
    await rule(t, "max_snow_accumulation_height", "3");
    await rule(t, "random_tick_speed", "1000");
    await rule(t, "advance_weather", "false");
    await t.cmd("/weather rain");
    t.onCleanup(() => t.cmd("/weather clear"));
    t.check("set to 3: snow piles up past one layer", await t.until(async () => {
      for (let dx = -6; dx <= -3; dx++) for (let dz = 2; dz <= 5; dz++) if (await t.isBlock(t.at(dx, 0, dz), "minecraft:snow[layers=2]") || await t.isBlock(t.at(dx, 0, dz), "minecraft:snow[layers=3]")) return true;
      return false;
    }, { timeout: 30000, interval: 1000 }));
    await t.fill(t.at(-10, 0, -10), t.at(10, 1, 10), "minecraft:air");
  }),

  ...feature("mob_drops", "Mob drops", "When false killed mobs drop no loot.", 0.2, async t => {
    const run = async (value, x) => {
      await rule(t, "mob_drops", value);
      await t.summon("minecraft:cow", t.at(x, 0, 0), "{NoAI:1b}");
      await t.cmd(`/damage @e[type=minecraft:cow,limit=1,sort=nearest,x=${t.at(x, 0, 0).x},y=${t.center.y},z=${t.center.z},distance=..2] 100 minecraft:player_attack by @s`);
      await t.sleep(800);
      return nearbyItems(t, t.at(x, 0, 0), 2).length;
    };
    t.check("true: a cow drops loot", (await run("true", 4)) > 0);
    t.equal("false: it drops nothing", await run("false", -4), 0);
  }),

  ...feature("mob_explosion_drop_decay", "Explosion drop decay (mobs)", "When false every block a mob explosion destroys drops.", 0.1, async t => {
    await rule(t, "mob_explosion_drop_decay", "false");
    await rule(t, "mob_griefing", "true");
    const woods = ["oak", "birch", "spruce", "jungle"];
    for (const [i, wood] of woods.entries()) await t.setblock(t.at(4 + (i % 2), 0, 4 + Math.floor(i / 2)), `minecraft:${wood}_planks`);
    await t.cmd(`/summon minecraft:creeper ${t.at(4, 1, 4).x + 0.5} ${t.center.y + 1} ${t.center.z + 4.5} {Fuse:0s,ignited:1b}`);
    await t.sleep(1800);
    const names = t.entities("item", { near: t.at(4, 0, 4), radius: 10 }).map(e => e.getDroppedItem?.()?.name).filter(Boolean);
    t.check("false: every plank a creeper blows up drops", woods.every(w => names.includes(`${w}_planks`)), names);
    await t.cmd("/kill @e[type=minecraft:item]");
    await t.fill(t.at(1, -3, 1), t.at(8, -1, 8), "minecraft:stone");
  }),

  ...feature("mob_griefing", "Mob griefing", "When false mobs cannot change blocks: creeper explosions leave the terrain alone, endermen take nothing, sheep do not eat grass.", 0.3, async t => {
    const run = async (value, x) => {
      await rule(t, "mob_griefing", value);
      await t.fill(t.at(x - 1, 0, 3), t.at(x + 1, 0, 5), "minecraft:dirt");
      await t.summon("minecraft:creeper", t.at(x, 1, 4), "{Fuse:0s,ignited:1b}");
      await t.sleep(1500);
      return t.isBlock(t.at(x, 0, 4), "minecraft:dirt");
    };
    t.check("true: a creeper blows the dirt away", !(await run("true", 5)));
    t.check("false: the dirt survives", await run("false", -5));
  }),

  ...feature("natural_health_regeneration", "Natural regeneration", "When false a well-fed player does not heal on their own.", 0.2, async t => {
    const bot = await survivor(t, "R");
    await rule(t, "natural_health_regeneration", "false");
    await t.cmd("/damage @s 6 minecraft:generic", { bot });
    await t.until(() => bot.health === 14, { timeout: 2000 });
    await t.sleep(2500);
    t.equal("false: no healing", bot.health, 14);
    await rule(t, "natural_health_regeneration", "true");
    t.check("true: healing resumes", await t.until(() => bot.health > 14, { timeout: 3000 }), bot.health);
  }),

  ...feature("player_movement_check", "Player movement check", "When false the server accepts movements it would otherwise reject as moving too quickly.", 0.2, async t => {
    const bot = await survivor(t, "M");
    const run = async value => {
      await rule(t, "player_movement_check", value);
      await t.tp(bot, t.at(-8, 0, 0));
      await t.sleep(300);
      const corrections = t.capture(bot, ["position"]);
      bot.physicsEnabled = false;
      packets.position(bot, { x: t.at(6, 0, 0).x + 0.5, y: t.center.y, z: t.center.z + 0.5 });
      await t.sleep(800);
      bot.physicsEnabled = true;
      corrections.stop();
      return corrections.of("position").length;
    };
    t.check("true: a 14 block jump is corrected", (await run("true")) > 0);
    t.equal("false: it is accepted", await run("false"), 0);
  }),

  ...feature("players_nether_portal_creative_delay", "Portal delay (creative)", "Ticks a creative player must stand in a nether portal before travelling (0 by default: at once).", 0.1, async t => {
    const bot = t.bots.get("A");
    await rule(t, "players_nether_portal_creative_delay", "60");
    await portal(t);
    await t.tp(bot, t.at(3, 0, 0));
    await t.sleep(1500);
    t.equal("with 60 ticks: still here after 1.5 s", bot.game.dimension, "overworld");
    t.check("and through after 3 s", await t.until(() => bot.game.dimension === "the_nether", { timeout: 4000 }), bot.game.dimension);
    await home(t, bot);
  }),

  ...feature("players_nether_portal_default_delay", "Portal delay (survival)", "Ticks a non-creative player must stand in a nether portal before travelling (80).", 0.1, async t => {
    const bot = await survivor(t, "N");
    await portal(t);
    await t.tp(bot, t.at(3, 0, 0));
    await t.sleep(2500);
    t.equal("still here after 2.5 s", bot.game.dimension, "overworld");
    t.check("through after about 4 s", await t.until(() => bot.game.dimension === "the_nether", { timeout: 15000 }), bot.game.dimension);
    await home(t, bot);
  }),

  ...feature("players_sleeping_percentage", "Players sleeping percentage", "The share of players who must sleep to skip the night.", 0.2, async t => {
    const sleeper = await survivor(t, "S");
    await t.bot("B");
    await t.cmd("/time set midnight");
    t.onCleanup(() => t.cmd("/time set noon"));
    await t.setblock(t.at(3, 0, 3), "minecraft:red_bed[facing=south,part=foot]");
    await t.setblock(t.at(3, 0, 4), "minecraft:red_bed[facing=south,part=head]");
    await rule(t, "players_sleeping_percentage", "25");
    await rule(t, "advance_time", "true");
    await t.tp(sleeper, t.at(3, 0, 2));
    const slept = await sleeper.sleep(t.block(t.at(3, 0, 3))).then(() => true, e => e.message);
    t.check("a player can sleep", slept === true, slept);
    t.check("with 25%, one of three sleeping skips the night", await t.until(() => sleeper.time.timeOfDay < 1000, { timeout: 8000 }), sleeper.time.timeOfDay);
  }),

  ...feature("projectiles_can_break_blocks", "Projectiles can break blocks", "When false projectiles do not break decorated pots, chorus flowers and the like.", 0.1, async t => {
    const run = async (value, x) => {
      await rule(t, "projectiles_can_break_blocks", value);
      await t.setblock(t.at(x, 0, 6), "minecraft:decorated_pot");
      await t.summon("minecraft:arrow", t.at(x, 0, 3).offset(0.5, 0.5, 0.5), "{Motion:[0.0,0.0,1.5]}");
      await t.sleep(1500);
      return t.isBlock(t.at(x, 0, 6), "minecraft:decorated_pot");
    };
    t.check("true: an arrow breaks a pot", !(await run("true", 4)));
    t.check("false: the pot survives", await run("false", -4));
  }),

  ...feature("pvp", "PvP", "When false players cannot hurt each other.", 0.2, async t => {
    const attacker = await t.bot("B", { gamemode: "survival" });
    const victim = await survivor(t, "V");
    await t.tp(attacker, t.at(1, 0, 0));
    await t.tp(victim, t.at(2, 0, 0));
    const victimEntity = await t.until(() => attacker.players[victim.username]?.entity, { timeout: 3000 });
    await rule(t, "pvp", "false");
    await attacker.lookAt(victimEntity.position.offset(0, 1.5, 0), true);
    attacker.attack(victimEntity);
    await t.sleep(700);
    t.equal("false: the hit does nothing", victim.health, 20);
    await rule(t, "pvp", "true");
    await t.sleep(600);
    attacker.attack(victimEntity);
    t.check("true: it hurts", await t.until(() => victim.health < 20, { timeout: 2000 }), victim.health);
  }),

  ...feature("raids", "Raids", "When false Raid Omen does not start raids.", 0.1, null),

  ...feature("random_tick_speed", "Random tick speed", "Random ticks per chunk section per tick: 0 stops crops growing, high values make them grow at once.", 0.3, async t => {
    await t.fill(t.at(2, -1, 2), t.at(3, -1, 3), "minecraft:farmland[moisture=7]");
    await t.fill(t.at(4, -1, 2), t.at(4, -1, 3), "minecraft:water");
    await t.fill(t.at(2, 0, 2), t.at(3, 0, 3), "minecraft:wheat[age=0]");
    await rule(t, "random_tick_speed", "0");
    await t.sleep(2000);
    t.check("0: wheat stays at age 0", await t.isBlock(t.at(2, 0, 2), "minecraft:wheat[age=0]"));
    await rule(t, "random_tick_speed", "4096");
    t.check("4096: it grows within seconds", await t.until(() => t.isBlock(t.at(2, 0, 2), "minecraft:wheat[age=7]"), { timeout: 10000, interval: 400 }));
    await t.fill(t.at(4, -1, 2), t.at(4, -1, 3), "minecraft:stone");
  }),

  ...feature("reduced_debug_info", "Reduced debug info", "When true clients are told to hide coordinates on the debug screen (entity status 22).", 0.1, async t => {
    const bot = t.bots.get("A");
    const seen = t.capture(bot, ["entity_status"]);
    await rule(t, "reduced_debug_info", "true");
    t.check("clients are told", !!(await seen.wait("entity_status", d => d.entityStatus === 22, 2000)));
    await rule(t, "reduced_debug_info", "false");
    t.check("and told when it is turned off (23)", !!(await seen.wait("entity_status", d => d.entityStatus === 23, 2000)));
    seen.stop();
  }),

  ...feature("respawn_radius", "Respawn radius", "How far from the world spawn players without a bed respawn (0: exactly at spawn).", 0.1, async t => {
    await rule(t, "respawn_radius", "0");
    const bot = await survivor(t, "W");
    await t.cmd("/kill @s", { bot });
    await t.until(() => bot.health === 20, { timeout: 5000 });
    await t.sleep(500);
    const spawn = bot.spawnPoint;
    t.check("0: respawns on the spawn block", spawn && Math.hypot(bot.entity.position.x - (spawn.x + 0.5), bot.entity.position.z - (spawn.z + 0.5)) < 1.2, { at: bot.entity.position, spawn });
  }),

  ...feature("send_command_feedback", "Send command feedback", "When false players get no feedback from their commands.", 0.2, async t => {
    await rule(t, "send_command_feedback", "false");
    const quiet = await t.cmd("/time query gametime", { timeout: 1200 });
    t.equal("false: no reply", quiet.messages.length, 0);
    await rule(t, "send_command_feedback", "true");
    const loud = await t.cmd("/time query gametime");
    t.check("true: replies again", loud.has("commands.time.query"), loud.keys);
  }),

  ...feature("show_advancement_messages", "Show advancement messages", "When false completed advancements are not announced in chat.", 0.1, async t => {
    const watcher = await t.bot("B");
    const run = async value => {
      await rule(t, "show_advancement_messages", value);
      await t.cmd("/advancement revoke @s only minecraft:story/mine_stone");
      const chat = t.capture(watcher, ["system_chat"]);
      await t.cmd("/advancement grant @s only minecraft:story/mine_stone");
      await t.sleep(600);
      chat.stop();
      return chat.of("system_chat").some(d => JSON.stringify(d.content).includes("chat.type.advancement"));
    };
    t.check("true: announced", await run("true"));
    t.check("false: not announced", !(await run("false")));
  }),

  ...feature("show_death_messages", "Show death messages", "When false deaths are not announced in chat.", 0.1, async t => {
    const watcher = await t.bot("B");
    const victim = await survivor(t, "D");
    const run = async value => {
      await rule(t, "show_death_messages", value);
      const chat = t.capture(watcher, ["system_chat"]);
      await t.cmd("/kill @s", { bot: victim });
      await t.sleep(800);
      chat.stop();
      await t.until(() => victim.health === 20, { timeout: 4000 });
      return chat.of("system_chat").some(d => translateKeys(normalize(d.content)).some(k => k.startsWith("death.")));
    };
    t.check("true: announced", await run("true"));
    t.check("false: not announced", !(await run("false")));
  }),

  ...feature("spawn_mobs", "Mob spawning", "When false no mobs spawn naturally.", 0.1, null),
  ...feature("spawn_monsters", "Monster spawning", "When false no monsters spawn naturally (26.x split from spawn_mobs).", 0.1, null),
  ...feature("spawn_patrols", "Patrol spawning", "When false pillager patrols do not spawn.", 0.1, null),
  ...feature("spawn_phantoms", "Phantom spawning", "When false phantoms do not spawn over sleepless players.", 0.1, null),
  ...feature("spawn_wandering_traders", "Wandering trader spawning", "When false wandering traders do not spawn.", 0.1, null),
  ...feature("spawn_wardens", "Warden spawning", "When false sculk shriekers do not summon wardens.", 0.1, null),

  ...feature("spawner_blocks_work", "Spawner blocks", "When false monster spawners spawn nothing.", 0.2, async t => {
    const run = async (value, x) => {
      await rule(t, "spawner_blocks_work", value);
      const pos = t.at(x, 0, 6);
      await t.setblock(pos, 'minecraft:spawner{SpawnData:{entity:{id:"minecraft:pig"},custom_spawn_rules:{block_light_limit:[0,15],sky_light_limit:[0,15]}},Delay:5s,MinSpawnDelay:20s,MaxSpawnDelay:40s,SpawnRange:2s}');
      const spawned = await t.until(() => t.entities("pig", { near: pos, radius: 5 }).length, { timeout: 4000 });
      await t.setblock(pos, "minecraft:air");
      return !!spawned;
    };
    t.check("true: a spawner spawns pigs", await run("true", 5));
    t.check("false: it does not", !(await run("false", -5)));
  }),

  ...feature("spectators_generate_chunks", "Spectators generate chunks", "When false spectators in ungenerated areas are not sent new chunks.", 0.1, async t => {
    const bot = t.bots.get("A");
    await rule(t, "spectators_generate_chunks", "false");
    await t.cmd("/gamemode spectator @s");
    const seen = t.capture(bot, ["map_chunk"]);
    const far = 400000 + Math.floor(Math.random() * 100000) * 16;
    await t.cmd(`/tp @s ${far} 200 ${far}`);
    await t.sleep(3000);
    const fresh = seen.stop().filter(e => Math.abs(e.data.x * 16 - far) < 200).length;
    t.equal("false: no chunks generated for a spectator", fresh, 0);
    await t.cmd("/gamemode creative @s");
    await t.tp(bot, t.center);
  }),

  ...feature("spread_vines", "Vine spreading", "When false vines do not grow.", 0.1, async t => {
    await t.fill(t.at(4, 0, 4), t.at(4, 6, 4), "minecraft:stone");
    await t.setblock(t.at(3, 5, 4), "minecraft:vine[east=true]");
    await rule(t, "spread_vines", "false");
    await rule(t, "random_tick_speed", "4096");
    await t.sleep(2500);
    t.check("false: no growth", await t.isBlock(t.at(3, 4, 4), "minecraft:air"));
    await rule(t, "spread_vines", "true");
    t.check("true: vines grow", await t.until(async () => !(await t.isBlock(t.at(3, 4, 4), "minecraft:air")) || !(await t.isBlock(t.at(3, 6, 4), "minecraft:air")), { timeout: 5000, interval: 500 }));
  }),

  ...feature("tnt_explodes", "TNT explodes", "When false TNT cannot be primed or explode.", 0.2, async t => {
    const run = async (value, x) => {
      await rule(t, "tnt_explodes", value);
      await t.setblock(t.at(x, 0, 5), "minecraft:stone");
      await t.summon("minecraft:tnt", t.at(x, 1, 5), "{fuse:5s}");
      await t.sleep(1500);
      return t.isBlock(t.at(x, 0, 5), "minecraft:stone");
    };
    t.check("true: TNT blows the stone up", !(await run("true", 5)));
    t.check("false: nothing happens", await run("false", -5));
  }),

  ...feature("tnt_explosion_drop_decay", "Explosion drop decay (TNT)", "When false (the default) every block TNT destroys drops; when true only some do.", 0.1, async t => {
    await rule(t, "tnt_explosion_drop_decay", "false");
    await t.fill(t.at(0, -1, 0), t.at(9, -1, 9), "minecraft:obsidian");
    const woods = ["oak", "birch", "spruce", "jungle"];
    for (const [i, wood] of woods.entries()) await t.setblock(t.at(4 + (i % 2), 0, 4 + Math.floor(i / 2)), `minecraft:${wood}_planks`);
    await t.summon("minecraft:tnt", t.at(4, 1, 4), "{fuse:5s}");
    await t.sleep(1800);
    const names = t.entities("item", { near: t.at(4, 0, 4), radius: 10 }).map(e => e.getDroppedItem?.()?.name).filter(Boolean);
    t.check("false: every plank drops", woods.every(w => names.includes(`${w}_planks`)), names);
  }),

  ...feature("universal_anger", "Universal anger", "When true angered neutral mobs attack any nearby player, not only the one who angered them.", 0.1, null),

  ...feature("water_source_conversion", "Water source conversion", "When false water between two sources does not become a source.", 0.2, async t => {
    const run = async (value, z) => {
      await rule(t, "water_source_conversion", value);
      await t.setblock(t.at(3, 0, z), "minecraft:water");
      await t.setblock(t.at(5, 0, z), "minecraft:water");
      await t.sleep(1500);
      return t.isBlock(t.at(4, 0, z), "minecraft:water[level=0]");
    };
    t.check("true: the gap becomes a source", await run("true", 4));
    t.check("false: it stays flowing", !(await run("false", -4)));
    await t.fill(t.at(2, 0, -6), t.at(6, 0, 6), "minecraft:air");
  }),
});
