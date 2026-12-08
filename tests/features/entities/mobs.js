const fs = require("fs");
const path = require("path");
const { section } = require("../../lib/define");
const { lastNumber } = require("../../lib/combat");
const { VERSION } = require("../../lib/harness");
const data = require("minecraft-data")(VERSION);

const FIXTURE = path.join(__dirname, "..", "..", "fixtures", "mobs.json");
const recorded = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, "utf8")).mobs : {};

const KINDS = new Set(["mob", "animal", "hostile", "ambient", "water_creature", "passive"]);
const MOBS = data.entitiesArray.filter(e => KINDS.has(e.type)).sort((a, b) => a.name.localeCompare(b.name));
const PIN = { slime: "Size:0", magma_cube: "Size:0", sulfur_cube: "Size:0" };

const BOSSES = new Set(["ender_dragon", "wither", "warden", "elder_guardian"]);

function matches(expected, actual) {
  if (actual === null || Number.isNaN(actual)) return false;
  if (typeof expected === "number") return Math.abs(actual - expected) <= Math.max(1e-4, Math.abs(expected) * 1e-5);
  const margin = (expected.max - expected.min) * 0.25;
  return actual >= expected.min - margin && actual <= expected.max + margin;
}

const features = {};
for (const mob of MOBS) {
  const id = mob.name.replace(/_/g, "-");
  features[`mob-${id}`] = {
    name: `Mob: ${mob.displayName}`,
    description: `A ${mob.displayName.toLowerCase()} can be summoned, reaches clients as minecraft:${mob.name}, and starts with vanilla's health and base attributes.`,
    weight: BOSSES.has(mob.name) ? 0.3 : 0.1,
    async run(t) {
      const expected = recorded[mob.name];
      if (!expected) throw new Error(`no vanilla record for ${mob.name}: run tools/capture-mobs.js`);
      await t.bot("A");
      const tag = `mob_${mob.name}`;
      t.onCleanup(() => t.cmd(`/kill @e[tag=${tag}]`));
      const nbt = ["NoAI:1b", "Silent:1b", "PersistenceRequired:1b", "Invulnerable:1b", `Tags:["${tag}"]`, "IsBaby:0b", "Age:0"];
      if (PIN[mob.name]) nbt.push(PIN[mob.name]);
      const seen = await t.summon(`minecraft:${mob.name}`, t.at(0, 0, 4), `{${nbt.join(",")}}`, { timeout: 4000 });
      t.check(`clients see a ${mob.name}`, !!seen);
      const sel = `@e[tag=${tag},limit=1]`;
      const health = lastNumber((await t.cmd(`/data get entity ${sel} Health`)).text);
      t.check(`health ${JSON.stringify(expected.health)}`, matches(expected.health, health), health);
      const wrong = {};
      for (const [attribute, value] of Object.entries(expected.attributes)) {
        const r = await t.cmd(`/attribute ${sel} minecraft:${attribute} base get`);
        const actual = r.has("commands.attribute.base_value.get.success") ? lastNumber(r.text) : null;
        if (!matches(value, actual)) wrong[attribute] = { expected: value, actual };
      }
      t.check(`its ${Object.keys(expected.attributes).length} base attributes match vanilla`, Object.keys(wrong).length === 0, wrong);
    },
  };
}

module.exports = section("entities", "mobs", features);
