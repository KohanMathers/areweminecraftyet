const { section } = require("../../lib/define");
const { SEED, probe } = require("../../lib/worldgen");
const fixtures = require("../../lib/fixtures");

// The reference recording decides which structures have a feature; each run compares against its own version's.
const fixture = fixtures.reference("worldgen") || { features: {} };

// Structures newer than the oldest tested version (from each version's worldgen/structure registry).
const STRUCTURE_SINCE = { "structure-trial-chambers": "1.21" };
const ABANDONED_CAMPS = "26.3";

const DESCRIPTIONS = {
  "terrain-height": ["Terrain height", "The surface and ocean floor heightmaps match vanilla's noise router at points across the world.", 0.6],
  "biome-placement": ["Biome placement", "Biomes (surface and cave) match vanilla's multi-noise placement, and /locate biome finds the same ones.", 0.6],
  "surface-rules": ["Surface rules", "The top block of each column (grass, sand, snow, terracotta...) matches vanilla's surface rules.", 0.4],
  "bedrock-layer": ["Bedrock layers", "The bedrock floor (and nether roof) has vanilla's exact random gradient.", 0.2],
  "caves-carvers": ["Caves and carvers", "Noise caves and carvers hollow out exactly the same space as vanilla.", 0.5],
  "aquifers": ["Aquifers", "Underground water and lava aquifers fill the same space as vanilla.", 0.3],
  "ore-distribution": ["Ore distribution", "Every ore (stone and deepslate variants) is placed as vanilla places it: the same count in each chunk, give or take the 5% vanilla itself varies by.", 0.4],
  "trees-vegetation": ["Trees and vegetation", "Trees, leaves and grass are placed exactly as vanilla places them in forests, taigas and jungles.", 0.4],
  "nether-terrain": ["Nether terrain", "Nether terrain, lava seas and biomes match vanilla.", 0.4],
  "end-terrain": ["End terrain", "The main End island and the outer islands match vanilla.", 0.3],
  "end-spikes": ["End spikes", "The ten obsidian spikes around the main island have vanilla's seeded heights.", 0.2],
};

function describe(id) {
  if (DESCRIPTIONS[id]) return DESCRIPTIONS[id];
  const name = id.replace(/^structure-/, "").replace(/-/g, " ");
  const title = name.replace(/\b\w/g, c => c.toUpperCase());
  return [`Structure: ${title}`, `/locate finds the ${name} where vanilla generates it for the seed, and its pieces are there.`, name.includes(" ") ? 0.1 : 0.2];
}

const IDS = [...Object.keys(DESCRIPTIONS), ...Object.keys(fixture.features).filter(id => id.startsWith("structure-"))];

const features = {};
for (const id of IDS) {
  const [name, description, weight] = describe(id);
  const since = STRUCTURE_SINCE[id] || (id.startsWith("structure-abandoned-camp") ? ABANDONED_CAMPS : undefined);
  features[id.startsWith("structure-") ? id : `worldgen-${id}`] = {
    name,
    description,
    weight,
    timeout: 300000,
    ...(since ? { since } : {}),
    async run(t) {
      const recording = fixtures.load("worldgen", t.version);
      const probes = recording?.features[id];
      if (!probes || !probes.length) t.untestable(`no vanilla ${t.version} reference recorded (run tools/capture-worldgen.js against vanilla ${t.version})`);
      await t.bot("A", { arena: false });
      const seed = await t.cmd("/seed");
      if (!seed.text.includes(SEED)) t.untestable(`the world's seed must be ${SEED} (got ${seed.text})`);
      const run = cmd => t.cmd(`/${cmd}`, { timeout: 30000 }).then(r => r.text);
      if (t.atLeast("1.20.3")) {
        await t.cmd("/tick freeze");
        t.onCleanup(() => t.cmd("/tick unfreeze"));
      }
      for (const { label, spec, expected } of probes) {
        let actual;
        try {
          actual = await probe(run, spec);
        } catch (e) {
          actual = `error: ${e.message}`;
        }
        if (id === "ore-distribution" && typeof expected === "number" && typeof actual === "number") t.near(label, actual, expected, Math.max(1, Math.round(expected * 0.05)));
        else t.equal(label, actual, expected);
      }
    },
  };
}

module.exports = section("world", "generation", features);
