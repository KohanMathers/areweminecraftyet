#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const Module = require("module");

const CLIENT_PACKAGES = new Set(["mineflayer", "minecraft-protocol", "minecraft-data", "vec3", "prismarine-item"]);
const inert = () => new Proxy(function () { }, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : inert()),
  apply: () => inert(),
  construct: () => inert(),
});
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  try {
    return resolve.call(this, request, ...rest);
  } catch (e) {
    if (!CLIENT_PACKAGES.has(request)) throw e;
    const id = `stub:${request}`;
    require.cache[id] ??= Object.assign(new Module(id), { loaded: true, exports: inert() });
    return id;
  }
};

const { ROOT, loadTests, buildCatalogue, parseYaml, toYaml, mergeResults } = require("./lib/runner");

const write = process.argv.includes("--write");
const { tests, problems } = loadTests();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const features = buildCatalogue(tests);
const featuresJson = JSON.stringify(features, null, 2) + "\n";
const template = toYaml({ complete: [], inDev: [], incomplete: features.map(f => f.id) });

const targets = [
  [path.join(ROOT, "features.json"), featuresJson],
  [path.join(ROOT, "servers", "template.yaml"), template],
];

let stale = 0;
for (const [file, content] of targets) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (current === content) continue;
  stale++;
  if (write) fs.writeFileSync(file, content);
  console.log(`${write ? "wrote" : "out of date:"} ${path.relative(ROOT, file)}`);
}

if (write) {
  for (const name of fs.readdirSync(path.join(ROOT, "servers"))) {
    if (!name.endsWith(".yaml") || name === "template.yaml") continue;
    const file = path.join(ROOT, "servers", name);
    const merged = toYaml(mergeResults(features, parseYaml(fs.readFileSync(file, "utf8")), []));
    if (merged !== fs.readFileSync(file, "utf8")) {
      fs.writeFileSync(file, merged);
      console.log(`updated servers/${name}`);
    }
  }
}

const byCategory = {};
for (const f of features) byCategory[f.category] = (byCategory[f.category] || 0) + 1;
console.log(`${features.length} features: ${Object.entries(byCategory).map(([c, n]) => `${c} ${n}`).join(", ")}`);
process.exit(!write && stale ? 1 : 0);
