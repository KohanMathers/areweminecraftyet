#!/usr/bin/env node
// Suggests each feature's `since` from what its test touches: registry ids (fixtures/introduced.json)
// and commands (COMMANDS below). It reads only each test's own run() source, so ids that a test takes
// from module-level helpers are missed: treat the output as a starting point, then confirm with
// `node vanilla.js --version=<v>`.
//
//   node tools/since.js                 features whose suggestion is newer than their since
//   node tools/since.js --all           every feature that touches anything newer than the oldest target
//   node tools/since.js --renames       also list tests using ids that were renamed (they need a branch, not a since)

const { loadTests } = require("../lib/runner");
const { compare } = require("../lib/version");
const { introduced } = require("../lib/fixtures");

// Root commands newer than 1.20.1 (from each version's lang file and changelogs).
const COMMANDS = {
  random: "1.20.2", tick: "1.20.3", transfer: "1.20.5", rotate: "1.21.2", test: "1.21.5",
  dialog: "1.21.6", version: "1.21.6", waypoint: "1.21.6", fetchprofile: "1.21.9", stopwatch: "1.21.11",
  unpublish: "26.2", swing: "26.3", posteffect: "26.3", compute: "26.3",
};

const args = new Set(process.argv.slice(2));
const intro = introduced();
const KINDS = ["entities", "items", "blocks", "effects", "enchantments", "biomes"];

function scan(source) {
  const reasons = [];
  const renames = [];
  const ids = new Set();
  for (const m of source.matchAll(/minecraft:([a-z0-9_]+)/g)) ids.add(m[1]);
  for (const m of source.matchAll(/\b(?:summon|give|hold|setblock|fill|isBlock|waitBlock|entities|sees|mob)\([^"`'\n]*["'`](?:minecraft:)?([a-z0-9_]+)/g)) ids.add(m[1]);
  for (const id of ids) {
    for (const kind of KINDS) {
      if (intro[kind]?.[id]) reasons.push([intro[kind][id], `${kind.slice(0, -1)} ${id}`]);
      if (intro.renamed[kind]?.[id]) renames.push(`${id} (was ${intro.renamed[kind][id][0]} before ${intro.renamed[kind][id][1]})`);
    }
  }
  for (const m of source.matchAll(/["'`]\/([a-z]+)\b/g)) {
    if (COMMANDS[m[1]]) reasons.push([COMMANDS[m[1]], `/${m[1]}`]);
  }
  const unique = [...new Map(reasons.map(r => [r[1], r])).values()].sort((a, b) => compare(b[0], a[0]));
  return { suggested: unique[0]?.[0] || null, reasons: unique, renames: [...new Set(renames)] };
}

const { tests } = loadTests();
let shown = 0;
for (const spec of tests.values()) {
  const { suggested, reasons, renames } = scan(spec.run.toString());
  const behind = suggested && (!spec.since || compare(suggested, spec.since) > 0);
  if (!(args.has("--all") ? suggested : behind) && !(args.has("--renames") && renames.length)) continue;
  shown++;
  const mark = behind ? "!" : " ";
  console.log(`${mark} ${spec.id.padEnd(42)} since ${String(spec.since || "-").padEnd(8)} suggests ${String(suggested || "-").padEnd(8)} ${reasons.map(r => `${r[1]}@${r[0]}`).join(", ")}`);
  if (args.has("--renames") && renames.length) console.log(`    renamed: ${renames.join(", ")}`);
}
console.log(`\n${shown} feature(s) listed`);
