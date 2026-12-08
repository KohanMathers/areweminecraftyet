#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { ROOT, parseYaml, toYaml } = require("../lib/runner");

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));
const FROM = args.from || "bddaf04";

const MAP = {
  "configuration": ["server/configuration"],
  "protocol-handshake": ["status-ping", "legacy-ping", "version-mismatch", "configuration-phase", "transfer-intent", "duplicate-login"],
  "protocol-encryption": ["encryption", "login-offline"],
  "protocol-compression": ["compression"],
  "protocol-timeout": ["keep-alive", "timeout", "ping-request"],
  "admin-remote": ["networking/admin"],
  "world-persistence": ["world/storage"],
  "chunk-io": ["chunk-batching", "bundles", "light-in-chunks", "chunk-unload-reload"],
  "worldgen": ["world/generation"],
  "world-physics": ["world/fluids", "world/block-updates"],
  "redstone": ["redstone/components"],
  "world-state": ["world/environment", "world/random-ticks", "world/lighting", "world/explosions"],
  "entity-spawning": ["natural-spawning", "light-level-rules", "despawning", "spawn-eggs", "spawner", "trial-spawner"],
  "player-movement": ["player/movement"],
  "player-state": ["player/state"],
  "player-inventory": ["player/inventory"],
  "player-progression": ["player/progression"],
  "player-other": ["player/visibility", "player/interaction"],
  "combat-core": ["combat/melee", "combat/damage"],
  "combat-equipment": ["combat/enchantments"],
  "combat-mechanics": ["combat/effects", "combat/ranged"],
  "entity-types": ["entities/mobs", "entities/items", "entities/vehicles"],
  "ai-look-control": ["look-at-player"],
  "ai-navigation": ["pathfinding-walls", "pathfinding-doors", "hazard-avoidance"],
  "ai-jump-control": ["jumping"],
  "ai-move-control": ["movement-sync", "swimming-movement", "flying-movement"],
  "goal-move-to-block": ["cat-sit-on-block"],
  "goal-random-stroll": ["random-stroll"],
  "goal-follow-parent": ["follow-parent"],
  "goal-melee-attack": ["melee-attack"],
  "goal-panic": ["panic"],
  "goal-avoid-entity": ["avoid-entity"],
  "goal-follow-owner": ["follow-owner"],
  "goal-look-at-entity": ["look-at-player"],
  "goal-eat-block": ["eat-block"],
  "goal-tempt": ["tempt"],
  "goal-breed": ["entities/husbandry"],
  "goal-beg": ["beg"],
  "goal-nearest-attackable-target": ["target-other-mobs"],
  "goal-hurt-by-target": ["hurt-by-target"],
  "goal-owner-hurt-target": ["owner-hurt-target"],
  "server-inventories": ["blocks/containers", "blocks/workstations"],
  "server-chat": ["player/chat"],
  "command-senders": ["command-blocks"],
  "server-permissions": ["permission-levels", "spawn-protection", "whitelist"],
  "cmd-save-off": ["cmd-save-off-on"], "cmd-save-on": ["cmd-save-off-on"],
  "cmd-tell": ["cmd-msg"], "cmd-w": ["cmd-msg"], "cmd-tm": ["cmd-teammsg"], "cmd-xp": ["cmd-experience"],
};

const RANK = { complete: 2, inDev: 1, incomplete: 0 };
const features = JSON.parse(fs.readFileSync(path.join(ROOT, "features.json"), "utf8"));
const ids = new Set(features.map(f => f.id));

function targets(old) {
  const list = MAP[old] || (ids.has(old) ? [old] : []);
  return list.flatMap(x => x.includes("/") ? features.filter(f => `${f.category}/${f.subCategory}` === x).map(f => f.id) : [x]);
}

function oldStatuses(file) {
  const text = execFileSync("git", ["show", `${FROM}:servers/${file}`], { cwd: ROOT, encoding: "utf8" });
  const parsed = parseYaml(text);
  const out = {};
  for (const status of ["complete", "inDev", "incomplete"]) for (const id of parsed[status] || []) out[id] = status;
  return out;
}

const score = y => {
  const total = y.complete.length + y.inDev.length + y.incomplete.length;
  return total ? (100 * (y.complete.length + y.inDev.length * 0.5) / total).toFixed(1) : "0";
};

for (const name of fs.readdirSync(path.join(ROOT, "servers")).sort()) {
  if (!name.endsWith(".yaml") || name === "template.yaml") continue;
  let old;
  try { old = oldStatuses(name); } catch { console.log(`${name}: not in ${FROM}, left alone`); continue; }
  const status = Object.fromEntries(features.map(f => [f.id, null]));
  for (const [oldId, s] of Object.entries(old)) {
    const carried = "downgrade" in args && s === "complete" ? "inDev" : s;
    for (const id of targets(oldId)) {
      if (!(id in status)) continue;
      if (status[id] === null || RANK[carried] < RANK[status[id]]) status[id] = carried;
    }
  }
  const yaml = { complete: [], inDev: [], incomplete: [] };
  for (const f of features) yaml[status[f.id] || "incomplete"].push(f.id);
  console.log(`${name}: ${yaml.complete.length} complete, ${yaml.inDev.length} inDev, ${yaml.incomplete.length} incomplete (${score(yaml)}%)`);
  if ("write" in args) fs.writeFileSync(path.join(ROOT, "servers", name), toYaml(yaml));
}
