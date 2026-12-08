#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { Rcon } = require("../lib/rcon");
const { SEED, probe, load, unload, passed } = require("../lib/worldgen");
const { protocolClient } = require("../lib/raw");
const versions = require("../lib/version");
const fixtures = require("../lib/fixtures");
const gamerules = require("../lib/gamerules");

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));

const POINTS = [[-1200, -700], [-640, 1500], [300, -1800], [900, 400], [1700, -300], [-2300, 200],
  [450, -480], [-50, -900], [2600, 1900], [-1800, -2100], [3300, -1200], [-3100, 2700]];

const SURFACE = ["minecraft:grass_block", "minecraft:sand", "minecraft:red_sand", "minecraft:water", "minecraft:snow",
  "minecraft:snow_block", "minecraft:powder_snow", "minecraft:stone", "minecraft:gravel", "minecraft:podzol", "minecraft:mycelium",
  "minecraft:ice", "minecraft:packed_ice", "minecraft:mud", "minecraft:dirt", "minecraft:coarse_dirt", "minecraft:moss_block",
  "minecraft:terracotta", "minecraft:orange_terracotta", "minecraft:white_terracotta", "minecraft:yellow_terracotta",
  "minecraft:red_terracotta", "minecraft:brown_terracotta", "minecraft:light_gray_terracotta", "minecraft:calcite",
  "minecraft:sandstone", "minecraft:clay", "minecraft:pale_moss_block", "minecraft:rooted_dirt", "minecraft:deepslate",
  "minecraft:tuff", "minecraft:andesite", "minecraft:granite", "minecraft:diorite", "minecraft:blue_ice", "minecraft:dirt_path",
  "#minecraft:leaves", "#minecraft:logs", "#minecraft:flowers", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern",
  "minecraft:large_fern", "minecraft:seagrass", "minecraft:tall_seagrass", "minecraft:kelp", "minecraft:kelp_plant",
  "minecraft:sugar_cane", "minecraft:dead_bush", "minecraft:cactus", "minecraft:bamboo", "minecraft:sweet_berry_bush",
  "minecraft:pumpkin", "minecraft:melon", "minecraft:lily_pad", "minecraft:short_dry_grass", "minecraft:tall_dry_grass",
  "minecraft:bush", "minecraft:firefly_bush", "minecraft:leaf_litter", "minecraft:wildflowers", "minecraft:pink_petals",
  "#minecraft:air"];

const chunkBox = (cx, cz, y1, y2) => ({ from: [cx * 16, y1, cz * 16], to: [cx * 16 + 15, y2, cz * 16 + 15] });

const STRUCTURES = [
  ["village", "minecraft:village_plains"], ["village-desert", "minecraft:village_desert"], ["village-savanna", "minecraft:village_savanna"],
  ["village-snowy", "minecraft:village_snowy"], ["village-taiga", "minecraft:village_taiga"],
  ["pillager-outpost", "minecraft:pillager_outpost"], ["mineshaft", "minecraft:mineshaft"], ["stronghold", "minecraft:stronghold"], ["monument", "minecraft:monument"], ["mansion", "minecraft:mansion"],
  ["desert-pyramid", "minecraft:desert_pyramid"], ["jungle-pyramid", "minecraft:jungle_pyramid"], ["igloo", "minecraft:igloo", "overworld", null, null, "minecraft:furnace"],
  ["swamp-hut", "minecraft:swamp_hut"], ["shipwreck", "minecraft:shipwreck"], ["shipwreck-beached", "minecraft:shipwreck_beached"],
  ["ocean-ruin-cold", "minecraft:ocean_ruin_cold"], ["ocean-ruin-warm", "minecraft:ocean_ruin_warm"],
  ["ruined-portal", "minecraft:ruined_portal"], ["ruined-portal-desert", "minecraft:ruined_portal_desert"],
  ["ruined-portal-jungle", "minecraft:ruined_portal_jungle"], ["ruined-portal-mountain", "minecraft:ruined_portal_mountain"],
  ["ruined-portal-ocean", "minecraft:ruined_portal_ocean"], ["ruined-portal-swamp", "minecraft:ruined_portal_swamp"],
  ["buried-treasure", "minecraft:buried_treasure"], ["trail-ruins", "minecraft:trail_ruins"], ["ancient-city", "minecraft:ancient_city"],
  ["trial-chambers", "minecraft:trial_chambers"], ["abandoned-camp", "minecraft:abandoned_camp_forest"],
  ["abandoned-camp-taiga", "minecraft:abandoned_camp_taiga"], ["abandoned-camp-savanna", "minecraft:abandoned_camp_savanna"],
  ["fortress", "minecraft:fortress", "the_nether"], ["bastion", "minecraft:bastion_remnant", "the_nether"],
  ["nether-fossil", "minecraft:nether_fossil", "the_nether"], ["ruined-portal-nether", "minecraft:ruined_portal_nether", "the_nether"],
  ["end-city", "minecraft:end_city", "the_end", [1500, 0]],
];

async function insideStructure(run, dim, structure, x, z) {
  const predicate = `{type:"minecraft:location_check",predicate:{structures:"${structure}"}}`;
  await load(run, dim, x - 32, z - 32, x + 32, z + 32);
  try {
    const offsets = [0, 8, -8, 16, -16, 24, -24, 32];
    const top = dim === "the_nether" ? 125 : dim === "the_end" ? 160 : 200;
    const inside = async pos => passed(await run(`execute in minecraft:${dim} positioned ${pos.join(" ")} if predicate ${predicate}`));
    for (const dx of offsets) for (const dz of offsets) {
      for (let y = top; y >= -60; y -= 3) if (await inside([x + dx, y, z + dz])) return [x + dx, y, z + dz];
    }
    for (let dx = -2; dx <= 17; dx++) for (let dz = -2; dz <= 17; dz++) {
      for (let y = top; y >= -60; y--) if (await inside([x + dx, y, z + dz])) return [x + dx, y, z + dz];
    }
    return null;
  } finally {
    await unload(run, dim, x - 32, z - 32, x + 32, z + 32);
  }
}

const FEATURES = {
  "terrain-height": async () => [
    ...POINTS.map(([x, z]) => ({ label: `surface at ${x},${z}`, spec: { kind: "height", dim: "overworld", x, z, heightmap: "world_surface" } })),
    ...POINTS.slice(0, 6).map(([x, z]) => ({ label: `ocean floor at ${x},${z}`, spec: { kind: "height", dim: "overworld", x, z, heightmap: "ocean_floor" } })),
  ],

  "biome-placement": async (run, biomes) => [
    ...POINTS.map(([x, z]) => ({ label: `biome at ${x},${z}`, spec: { kind: "biome", dim: "overworld", pos: [x, 64, z], candidates: biomes.overworld } })),
    ...POINTS.slice(0, 3).map(([x, z]) => ({ label: `cave biome at ${x},-20,${z}`, spec: { kind: "biome", dim: "overworld", pos: [x, -20, z], candidates: biomes.overworld } })),
    ...["desert", "jungle", "badlands", "mushroom_fields", "cherry_grove", "ice_spikes", "mangrove_swamp", "pale_garden", "deep_dark", "dripstone_caves", "lush_caves"]
      .map(b => ({ label: `nearest ${b}`, spec: { kind: "locate", dim: "overworld", what: "biome", id: `minecraft:${b}` } })),
  ],

  "surface-rules": async run => {
    const out = [];
    for (const [x, z] of POINTS) {
      const h = await probe(run, { kind: "height", dim: "overworld", x, z, heightmap: "world_surface" });
      out.push({ label: `top block at ${x},${z}`, spec: { kind: "blockAt", dim: "overworld", pos: [x, h - 1, z], candidates: SURFACE } });
    }
    return out;
  },

  "bedrock-layer": async () => [[0, 0], [-40, 25], [60, -90]].map(([cx, cz]) => ({
    label: `bedrock in chunk ${cx},${cz} (y -64..-60)`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -64, -60), block: "minecraft:bedrock" },
  })).concat([[3, 3]].map(([cx, cz]) => ({
    label: `nether roof bedrock in chunk ${cx},${cz}`, spec: { kind: "count", dim: "the_nether", ...chunkBox(cx, cz, 123, 127), block: "minecraft:bedrock" },
  }))),

  "caves-carvers": async () => [[-75, 31], [44, -12], [10, 90]].flatMap(([cx, cz]) => [
    { label: `air underground in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -58, 30), block: "minecraft:air" } },
    { label: `cave air in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -58, 30), block: "minecraft:cave_air" } },
  ]),

  "aquifers": async () => [[-75, 31], [44, -12], [10, 90], [-20, -60]].flatMap(([cx, cz]) => [
    { label: `water underground in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -50, 40), block: "minecraft:water" } },
    { label: `lava deep in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -64, -40), block: "minecraft:lava" } },
  ]),

  "ore-distribution": async () => {
    const ores = ["coal", "iron", "copper", "gold", "redstone", "lapis", "diamond", "emerald"];
    const out = [];
    for (const [cx, cz] of [[25, -33], [-61, 7]]) {
      for (const ore of ores) {
        out.push({ label: `${ore} ore (stone) in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, 0, 127), block: `minecraft:${ore}_ore` } });
        out.push({ label: `${ore} ore (deepslate) in chunk ${cx},${cz}`, spec: { kind: "count", dim: "overworld", ...chunkBox(cx, cz, -64, 15), block: `minecraft:deepslate_${ore}_ore` } });
      }
    }
    return out;
  },

  "trees-vegetation": async run => {
    const out = [];
    for (const biome of ["forest", "taiga", "birch_forest", "jungle"]) {
      const at = await probe(run, { kind: "locate", dim: "overworld", what: "biome", id: `minecraft:${biome}`, from: [500, 500] });
      if (!at) continue;
      const [x, , z] = at.length === 3 ? at : [at[0], 0, at[1]];
      const box = { from: [x - 16, 50, z - 16], to: [x + 15, 81, z + 15] };
      const wood = { forest: "oak", taiga: "spruce", birch_forest: "birch", jungle: "jungle" }[biome];
      out.push({ label: `${wood} logs in the ${biome} at ${x},${z}`, spec: { kind: "count", dim: "overworld", ...box, block: `minecraft:${wood}_log[axis=y]` } });
      out.push({ label: `${wood} leaves in the ${biome} at ${x},${z}`, spec: { kind: "count", dim: "overworld", from: [x - 16, 60, z - 16], to: [x + 15, 91, z + 15], block: `minecraft:${wood}_leaves[distance=1,persistent=false,waterlogged=false]` } });
      out.push({ label: `short grass in the ${biome} at ${x},${z}`, spec: { kind: "count", dim: "overworld", ...box, block: "minecraft:short_grass" } });
    }
    return out;
  },

  "nether-terrain": async (run, biomes) => [[45, -20], [-30, 12], [18, -44]].flatMap(([cx, cz]) => [
    { label: `netherrack in chunk ${cx},${cz}`, spec: { kind: "count", dim: "the_nether", ...chunkBox(cx, cz, 0, 127), block: "minecraft:netherrack" } },
    { label: `lava in chunk ${cx},${cz}`, spec: { kind: "count", dim: "the_nether", ...chunkBox(cx, cz, 0, 127), block: "minecraft:lava" } },
    { label: `biome at chunk ${cx},${cz}`, spec: { kind: "biome", dim: "the_nether", pos: [cx * 16 + 8, 64, cz * 16 + 8], candidates: biomes.the_nether } },
  ]).concat(["soul_sand_valley", "basalt_deltas", "warped_forest", "crimson_forest"].map(b => ({
    label: `nearest ${b}`, spec: { kind: "locate", dim: "the_nether", what: "biome", id: `minecraft:${b}` },
  }))),

  "end-terrain": async () => [[0, 0], [3, -2], [70, 0], [0, -80]].map(([cx, cz]) => ({
    label: `end stone in chunk ${cx},${cz}`, spec: { kind: "count", dim: "the_end", ...chunkBox(cx, cz, 0, 127), block: "minecraft:end_stone" },
  })).concat([[1100, 0], [0, 1300], [-1500, -200]].map(([x, z]) => ({
    label: `outer island height at ${x},${z}`, spec: { kind: "height", dim: "the_end", x, z, heightmap: "world_surface" },
  }))),

  "end-spikes": async () => Array.from({ length: 10 }, (_, i) => {
    const x = Math.floor(42 * Math.cos(2 * (-Math.PI + (Math.PI / 10) * i)));
    const z = Math.floor(42 * Math.sin(2 * (-Math.PI + (Math.PI / 10) * i)));
    return { label: `spike ${i} height at ${x},${z}`, spec: { kind: "height", dim: "the_end", x, z, heightmap: "motion_blocking" } };
  }),
};

async function findBlock(run, dim, block, x, z) {
  await load(run, dim, x - 16, z - 16, x + 16, z + 16);
  try {
    for (let y = 120; y >= 40; y--) for (let dx = -16; dx <= 16; dx++) for (let dz = -16; dz <= 16; dz++) {
      const pos = [x + dx, y, z + dz];
      if (passed(await run(`execute in minecraft:${dim} if block ${pos.join(" ")} ${block}`))) return pos;
    }
    return null;
  } finally {
    await unload(run, dim, x - 16, z - 16, x + 16, z + 16);
  }
}

for (const [id, structure, dim = "overworld", origin = [0, 0], fromBiome, marker] of STRUCTURES) {
  FEATURES[`structure-${id}`] = async run => {
    let from = origin || [0, 0];
    if (fromBiome) {
      const b = await probe(run, { kind: "locate", dim, what: "biome", id: fromBiome });
      if (b) from = [b[0], b[b.length - 1]];
    }
    const at = await probe(run, { kind: "locate", dim, what: "structure", id: structure, from });
    const out = [{ label: `nearest ${structure} from ${from.join(",")}`, spec: { kind: "locate", dim, what: "structure", id: structure, from } }];
    if (at && marker) {
      const pos = await findBlock(run, dim, marker, at[0], at[1]);
      if (pos) out.push({ label: `${marker} of the ${structure} at ${pos.join(",")}`, spec: { kind: "blockAt", dim, pos, candidates: [marker] } });
    } else if (at) {
      const pos = await insideStructure(run, dim, structure, at[0], at[1]);
      if (pos) out.push({ label: `inside ${structure} at ${pos.join(",")}`, spec: { kind: "inStructure", dim, structure, pos } });
    }
    return out;
  };
}

async function biomeLists(run, version) {
  const data = versions.mcData(version);
  const all = data.biomesArray.map(b => `minecraft:${b.name}`);
  const nether = ["nether_wastes", "soul_sand_valley", "crimson_forest", "warped_forest", "basalt_deltas"].map(b => `minecraft:${b}`);
  const end = ["the_end", "end_highlands", "end_midlands", "small_end_islands", "end_barrens", "the_void"].map(b => `minecraft:${b}`);
  return { overworld: all.filter(b => !nether.includes(b) && !end.includes(b)), the_nether: nether, the_end: end };
}

// Structures and blocks a version does not have yet are left out of its recording.
function forVersion(version) {
  const blocks = versions.mcData(version).blocksByName;
  const known = id => id.startsWith("#") || !!blocks[id.replace(/^minecraft:/, "")];
  for (let i = SURFACE.length - 1; i >= 0; i--) if (!known(SURFACE[i])) SURFACE.splice(i, 1);
  const since = { "structure-trial-chambers": "1.21" };
  for (const id of Object.keys(FEATURES)) {
    const first = since[id] || (id.startsWith("structure-abandoned-camp") ? "26.3" : null);
    if (first && versions.before(first, version)) delete FEATURES[id];
  }
}

async function serverVersion(host) {
  if (args.version) return args.version;
  const status = await require("minecraft-protocol").ping({ host, port: Number(args.port || 25611), closeTimeout: 8000 });
  const version = versions.fromProtocol(status.version.protocol);
  if (!version) throw new Error(`unknown protocol ${status.version.protocol} (${status.version.name}); pass --version`);
  return version;
}

(async () => {
  const host = args.host || "localhost";
  const version = await serverVersion(host);
  versions.setVersion(version);
  forVersion(version);
  const FIXTURE = fixtures.file("worldgen", version);
  console.log(`Recording world generation from vanilla ${version} into ${path.relative(process.cwd(), FIXTURE)}`);
  const rcon = await Rcon.connect(host, Number(args["rcon-port"] || 25612), args["rcon-password"] || "parity");
  const run = cmd => {
    const line = gamerules.translate(cmd, version);
    return line === null ? Promise.resolve("") : rcon.command(line);
  };
  const ticking = versions.atLeast("1.20.3", version);
  const keeper = protocolClient({ host, port: Number(args.port || 25611), username: () => "ParityCapture" }, { username: "ParityCapture" });
  await keeper.wait("login", { state: "play", timeout: 20000 });
  for (const dim of ["overworld", "the_nether", "the_end"]) await run(`execute in minecraft:${dim} run forceload remove all`);
  if (ticking) await run("tick freeze");
  const seed = await run("seed");
  if (!seed.includes(SEED)) throw new Error(`the server's seed is not ${SEED}: ${seed}`);
  await run("gamerule max_block_modifications 32768");
  const biomes = await biomeLists(run, version);

  const fixture = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, "utf8")) : { seed: SEED, version, features: {} };
  const only = args.only ? args.only.split(",") : Object.keys(FEATURES);
  for (const id of only) {
    const started = Date.now();
    const probes = await FEATURES[id](run, biomes);
    const entries = [];
    for (const { label, spec } of probes) {
      const expected = await probe(run, spec);
      if (spec.candidates) spec.candidates = expected ? [expected] : [];
      entries.push({ label, spec, expected });
    }
    fixture.features[id] = entries;
    console.log(`${id}: ${entries.length} probes [${((Date.now() - started) / 1000).toFixed(1)}s]`);
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(fixture, null, 1) + "\n");
  }
  if (ticking) await run("tick unfreeze");
  rcon.close();
  keeper.close();
  process.exit(0);
})().catch(e => {
  console.error(e.stack || e.message);
  process.exit(1);
});
