#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { Rcon } = require("../lib/rcon");
const versions = require("../lib/version");
const fixtures = require("../lib/fixtures");
const compat = require("../lib/compat");

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));
const SAMPLES = Number(args.samples || 6);

const ATTRIBUTES = ["armor", "armor_toughness", "attack_damage", "attack_knockback", "attack_speed", "block_break_speed",
  "block_interaction_range", "bounciness", "burning_time", "camera_distance", "explosion_knockback_resistance",
  "entity_interaction_range", "fall_damage_multiplier", "flying_speed", "follow_range", "friction_modifier", "gravity",
  "jump_strength", "knockback_resistance", "luck", "max_absorption", "max_health", "mining_efficiency",
  "movement_efficiency", "movement_speed", "name_tag_distance", "below_name_distance", "oxygen_bonus", "safe_fall_distance",
  "scale", "sneaking_speed", "spawn_reinforcements", "step_height", "submerged_mining_speed", "sweeping_damage_ratio",
  "tempt_range", "water_movement_efficiency", "waypoint_transmit_range", "waypoint_receive_range", "air_drag_modifier"];

const KINDS = new Set(["mob", "animal", "hostile", "ambient", "water_creature", "passive"]);

const PIN = { slime: "Size:0", magma_cube: "Size:0", sulfur_cube: "Size:0" };

const number = text => {
  const n = String(text).match(/-?\d+(?:\.\d+)?(?:E-?\d+)?/gi);
  return n ? Number(n[n.length - 1]) : null;
};

// --version wins; otherwise ask the server (its protocol number names the release).
async function serverVersion(host) {
  if (args.version) return args.version;
  const status = await require("minecraft-protocol").ping({ host, port: Number(args.port || 25611), closeTimeout: 8000 });
  const version = versions.fromProtocol(status.version.protocol);
  if (!version) throw new Error(`unknown protocol ${status.version.protocol} (${status.version.name}); pass --version`);
  return version;
}

let recording = versions.REFERENCE;

async function sample(rcon, type, at) {
  const nbt = ["NoAI:1b", "Silent:1b", "PersistenceRequired:1b", "Invulnerable:1b", 'Tags:["parity_cap"]', "IsBaby:0b", "Age:0"];
  if (PIN[type]) nbt.push(PIN[type]);
  const summoned = await rcon.command(`summon minecraft:${type} ${at} {${nbt.join(",")}}`);
  if (!/Summoned/i.test(summoned)) throw new Error(`summon ${type}: ${summoned}`);
  const sel = "@e[tag=parity_cap,limit=1]";
  const attributes = {};
  for (const a of ATTRIBUTES) {
    // Recorded under 26.3's ids; older servers get their own spelling, and lack some attributes.
    const line = compat.translate(`attribute ${sel} minecraft:${a} base get`, recording);
    if (line === null) continue;
    const r = await rcon.command(line);
    if (/Base value/i.test(r)) attributes[a] = number(r);
  }
  const health = number(await rcon.command(`data get entity ${sel} Health`));
  await rcon.command("kill @e[tag=parity_cap]");
  return { attributes, health };
}

(async () => {
  const host = args.host || "127.0.0.1";
  const version = await serverVersion(host);
  recording = version;
  const data = versions.mcData(version);
  const MOBS = data.entitiesArray.filter(e => KINDS.has(e.type)).map(e => e.name).sort();
  const FIXTURE = fixtures.file("mobs", version);
  console.log(`Recording mobs from vanilla ${version} into ${path.relative(process.cwd(), FIXTURE)}`);
  const rcon = await Rcon.connect(host, Number(args["rcon-port"] || 25612), args["rcon-password"] || "parity");
  const only = args.only ? new Set(args.only.split(",")) : null;
  const out = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, "utf8")) : { version, mobs: {} };
  const [x, y, z] = [-6000, 150, -6000];
  await rcon.command(`forceload add ${x} ${z}`);
  await rcon.command(`fill ${x - 6} ${y - 1} ${z - 6} ${x + 6} ${y + 12} ${z + 6} minecraft:barrier hollow`);
  await rcon.command("kill @e[tag=parity_cap]");
  await new Promise(r => setTimeout(r, 3000));
  for (const type of MOBS) {
    if (only && !only.has(type)) continue;
    const samples = [];
    try {
      for (let i = 0; i < SAMPLES; i++) samples.push(await sample(rcon, type, `${x} ${y} ${z}`));
    } catch (e) {
      console.log(`skip ${type}: ${e.message}`);
      continue;
    }
    const attributes = {};
    const names = new Set(samples.flatMap(s => Object.keys(s.attributes)));
    if (samples.some(s => Object.keys(s.attributes).length !== names.size)) {
      console.log(`skip ${type}: samples disagree on which attributes it has`);
      continue;
    }
    for (const a of names) {
      const values = samples.map(s => s.attributes[a]);
      const lo = Math.min(...values), hi = Math.max(...values);
      attributes[a] = lo === hi ? lo : { random: true, min: lo, max: hi };
    }
    const hs = samples.map(s => s.health);
    const health = Math.min(...hs) === Math.max(...hs) ? hs[0] : { random: true, min: Math.min(...hs), max: Math.max(...hs) };
    out.mobs[type] = { displayName: data.entitiesByName[type].displayName, health, attributes };
    console.log(type, JSON.stringify(out.mobs[type]).slice(0, 160));
  }
  await rcon.command(`fill ${x - 6} ${y - 1} ${z - 6} ${x + 6} ${y + 12} ${z + 6} minecraft:air`);
  await rcon.command(`forceload remove ${x} ${z}`);
  out.version = version;
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, JSON.stringify(out, null, 1) + "\n");
  rcon.close();
  console.log(`wrote ${Object.keys(out.mobs).length} mobs to ${FIXTURE}`);
})().catch(e => { console.error(e); process.exit(1); });
