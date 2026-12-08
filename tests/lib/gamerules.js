// Game rules became registry entries with snake_case ids in 1.21.11. Tests always use the new ids;
// before 1.21.11 the harness rewrites them to the camelCase rule they replaced (taken from 26.3's
// GameRuleRegistryFix). An "inverted" rule's boolean means the opposite (raids = !disableRaids).

const { atLeast, compare } = require("./version");

const RENAMED_IN = "1.21.11";

// new id: [old name, version the old rule first appears among the targets, inverted]
const OLD = {
  advance_time: ["doDaylightCycle"],
  advance_weather: ["doWeatherCycle"],
  block_drops: ["doTileDrops"],
  block_explosion_drop_decay: ["blockExplosionDropDecay"],
  command_block_output: ["commandBlockOutput"],
  drowning_damage: ["drowningDamage"],
  elytra_movement_check: ["disableElytraMovementCheck", null, true],
  ender_pearls_vanish_on_death: ["enderPearlsVanishOnDeath", "1.21.2"],
  entity_drops: ["doEntityDrops"],
  fall_damage: ["fallDamage"],
  fire_damage: ["fireDamage"],
  forgive_dead_players: ["forgiveDeadPlayers"],
  freeze_damage: ["freezeDamage"],
  global_sound_events: ["globalSoundEvents"],
  immediate_respawn: ["doImmediateRespawn"],
  keep_inventory: ["keepInventory"],
  lava_source_conversion: ["lavaSourceConversion"],
  limited_crafting: ["doLimitedCrafting"],
  locator_bar: ["locatorBar", "1.21.6"],
  log_admin_commands: ["logAdminCommands"],
  max_block_modifications: ["commandModificationBlockLimit"],
  max_command_forks: ["maxCommandForkCount", "1.20.3"],
  max_command_sequence_length: ["maxCommandChainLength"],
  max_entity_cramming: ["maxEntityCramming"],
  max_snow_accumulation_height: ["snowAccumulationHeight"],
  mob_drops: ["doMobLoot"],
  mob_explosion_drop_decay: ["mobExplosionDropDecay"],
  mob_griefing: ["mobGriefing"],
  natural_health_regeneration: ["naturalRegeneration"],
  player_movement_check: ["disablePlayerMovementCheck", "1.21.2", true],
  players_nether_portal_creative_delay: ["playersNetherPortalCreativeDelay", "1.21.2"],
  players_nether_portal_default_delay: ["playersNetherPortalDefaultDelay", "1.21.2"],
  players_sleeping_percentage: ["playersSleepingPercentage"],
  projectiles_can_break_blocks: ["projectilesCanBreakBlocks", "1.21.2"],
  raids: ["disableRaids", null, true],
  random_tick_speed: ["randomTickSpeed"],
  reduced_debug_info: ["reducedDebugInfo"],
  respawn_radius: ["spawnRadius"],
  send_command_feedback: ["sendCommandFeedback"],
  show_advancement_messages: ["announceAdvancements"],
  show_death_messages: ["showDeathMessages"],
  spawn_mobs: ["doMobSpawning"],
  spawn_patrols: ["doPatrolSpawning"],
  spawn_phantoms: ["doInsomnia"],
  spawn_wandering_traders: ["doTraderSpawning"],
  spawn_wardens: ["doWardenSpawning"],
  spectators_generate_chunks: ["spectatorsGenerateChunks"],
  spread_vines: ["doVinesSpread"],
  tnt_explodes: ["tntExplodes", "1.21.5"],
  tnt_explosion_drop_decay: ["tntExplosionDropDecay"],
  universal_anger: ["universalAnger"],
  water_source_conversion: ["waterSourceConversion"],
};

// Rules with no camelCase forerunner among the tested versions (or, for fire_spread_radius_around_player,
// one that worked differently: doFireTick plus allowFireTicksAwayFromPlayer).
const NEW_IN = {
  allow_entering_nether_using_portals: RENAMED_IN,
  command_blocks_work: RENAMED_IN,
  fire_spread_radius_around_player: RENAMED_IN,
  pvp: RENAMED_IN,
  spawn_monsters: RENAMED_IN,
  spawner_blocks_work: RENAMED_IN,
};

const strip = id => String(id).replace(/^minecraft:/, "");

// The version a rule (by its new id) first exists in, or undefined if it predates every target.
function since(id) {
  const name = strip(id);
  return NEW_IN[name] || OLD[name]?.[1] || undefined;
}

function exists(id, version) {
  const first = since(id);
  return !first || compare(version, first) >= 0;
}

function inverted(id, version) {
  return compare(version, RENAMED_IN) < 0 && !!OLD[strip(id)]?.[2];
}

// "/gamerule spawn_mobs false" -> "/gamerule doMobSpawning false" on old versions. Returns the line
// unchanged when nothing applies, and null when the rule does not exist on that version.
function translate(line, version) {
  const match = /^(\/?gamerule\s+)(minecraft:)?([a-z0-9_]+)(?:(\s+)(\S+))?\s*$/.exec(line);
  if (!match || atLeast(RENAMED_IN, version)) return line;
  const [, head, , name, gap, value] = match;
  if (!exists(name, version)) return null;
  const old = OLD[name];
  if (!old) return line;
  let v = value;
  if (old[2] && (v === "true" || v === "false")) v = v === "true" ? "false" : "true";
  return `${head}${old[0]}${v === undefined ? "" : gap + v}`;
}

module.exports = { RENAMED_IN, OLD, NEW_IN, since, exists, inverted, translate };
