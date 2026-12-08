#!/usr/bin/env node
// Writes fixtures/introduced.json: the first release each registry entry (entity, item, block,
// effect, enchantment, biome) appears in, for everything newer than the oldest tested version.
// Only versions with their own minecraft-data files are trusted for a kind of data.
//
//   node tools/introduced.js            (needs npm run setup)

const fs = require("fs");
const path = require("path");
const mcData = require("minecraft-data");
const { TARGETS, compare } = require("../lib/version");

const OUT = path.join(__dirname, "..", "fixtures", "introduced.json");
const OLDEST = TARGETS[0];
const KINDS = { entities: "entitiesArray", items: "itemsArray", blocks: "blocksArray", effects: "effectsArray", enchantments: "enchantmentsArray", biomes: "biomesArray" };
const PATH_KEY = { entities: "entities", items: "items", blocks: "blocks", effects: "effects", enchantments: "enchantments", biomes: "biomes" };

const paths = require(path.join(path.dirname(require.resolve("minecraft-data")), "minecraft-data", "data", "dataPaths.json")).pc;
const releases = [...new Set(mcData.versions.pc.filter(v => v.releaseType === "release").map(v => v.minecraftVersion))]
  .filter(v => compare(v, OLDEST) >= 0 && compare(v, TARGETS[TARGETS.length - 1]) <= 0 && paths[v])
  .sort(compare);

// minecraft-data names effects in CamelCase (and renamed BadLuck to Unluck); the game uses snake_case ids.
const EFFECT_IDS = { badluck: "unluck" };
const snake = name => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const names = (list, kind) => new Set((list || []).map(e => {
  const id = kind === "effects" ? snake(e.name || "") : (e.name || "");
  return EFFECT_IDS[id.replace(/_/g, "")] || id;
}));

// Entries that minecraft-data lists before the release that made them part of vanilla (they were behind
// an experimental data pack), and renames that would otherwise look like new entries.
const RELEASED = {
  entities: { breeze: "1.21", wind_charge: "1.21", breeze_wind_charge: "1.21", bogged: "1.21", ominous_item_spawner: "1.21" },
  items: { bundle: "1.21.2", mace: "1.21", wind_charge: "1.21", breeze_rod: "1.21", trial_key: "1.21", ominous_trial_key: "1.21", trial_spawner: "1.21", vault: "1.21", heavy_core: "1.21", ominous_bottle: "1.21", crafter: "1.21" },
  blocks: { trial_spawner: "1.21", vault: "1.21", heavy_core: "1.21", crafter: "1.21" },
  effects: { infested: "1.21", oozing: "1.21", weaving: "1.21", wind_charged: "1.21", raid_omen: "1.21", trial_omen: "1.21" },
  enchantments: { breach: "1.21", density: "1.21", wind_burst: "1.21" },
};
const WINTER_DROP = /pale_|creaking|eyeblossom|resin/;
const ARMORED_PAWS = /armadillo|wolf_armor/;
const RENAMED = {
  entities: { oak_boat: ["boat", "1.21.2"], oak_chest_boat: ["chest_boat", "1.21.2"], splash_potion: ["potion", "1.21.5"], lingering_potion: ["potion", "1.21.5"] },
  items: { short_grass: ["grass", "1.20.3"], turtle_scute: ["scute", "1.20.5"], iron_chain: ["chain", "1.21.9"] },
  blocks: { short_grass: ["grass", "1.20.3"], iron_chain: ["chain", "1.21.9"] },
  effects: {},
  enchantments: { sweeping_edge: ["sweeping", "1.20.5"] },
  biomes: {},
};

const out = { note: `First release each entry exists in, from minecraft-data; anything in ${OLDEST} is left out. Regenerate with tools/introduced.js.` };
for (const [kind, field] of Object.entries(KINDS)) {
  const first = {};
  const known = names(mcData(OLDEST)[field], kind);
  for (const v of releases) {
    if (v !== OLDEST && paths[v][PATH_KEY[kind]] !== `pc/${v}`) continue;
    for (const name of names(mcData(v)[field], kind)) {
      if (!known.has(name)) {
        known.add(name);
        first[name] = v;
      }
    }
  }
  for (const name of Object.keys(RENAMED[kind] || {})) delete first[name];
  for (const [name, version] of Object.entries(first)) {
    // 1.21.2 has no data files of its own (1.21.3, its hotfix, does). The Winter Drop content in them
    // was behind an experiment until 1.21.4.
    if (version === "1.21.3") first[name] = WINTER_DROP.test(name) ? "1.21.4" : "1.21.2";
    // What 1.20.3 and 1.20.5 added was the Tricky Trials experiment (released in 1.21), apart from
    // Armored Paws (armadillos and wolf armour), which 1.20.5 released.
    if (version === "1.20.3" || (version === "1.20.5" && !ARMORED_PAWS.test(name))) first[name] = "1.21";
  }
  if (kind === "entities") delete first.creaking_transient;
  for (const [name, version] of Object.entries(RELEASED[kind] || {})) {
    if (first[name] || known.has(name)) first[name] = version;
  }
  out[kind] = Object.fromEntries(Object.keys(first).sort().map(k => [k, first[k]]));
}
out.renamed = RENAMED;

fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
console.log(`wrote ${path.relative(process.cwd(), OUT)}: ${Object.keys(KINDS).map(k => `${Object.keys(out[k]).length} ${k}`).join(", ")}`);
