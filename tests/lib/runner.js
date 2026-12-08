const fs = require("fs");
const path = require("path");

const { Environment, Test, SetupError, UnreachableError, UntestableError, classify } = require("./harness");
const versions = require("./version");

const ROOT = path.join(__dirname, "..", "..");
const FEATURES_DIR = path.join(__dirname, "..", "features");
const BUCKETS = ["complete", "inDev", "incomplete"];

function catalogue() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "features.json"), "utf8"));
}

function listModules(dir = FEATURES_DIR) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listModules(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out.sort();
}

function loadTests() {
  const tests = new Map();
  const problems = [];
  for (const file of listModules()) {
    const exported = require(file);
    for (const [id, spec] of Object.entries(exported)) {
      if (tests.has(id)) problems.push(`"${id}" is defined twice (${path.relative(ROOT, tests.get(id).file)} and ${path.relative(ROOT, file)})`);
      tests.set(id, { ...spec, id, file });
    }
  }
  return { tests, problems };
}

function buildCatalogue(tests) {
  return [...tests.values()].map(t => ({
    id: t.id,
    name: t.name,
    description: t.description,
    category: t.category,
    subCategory: t.subCategory,
    compliance: t.compliance,
    weight: t.weight,
    ...(t.since ? { since: t.since } : {}),
  }));
}

function coverage() {
  const { tests, problems } = loadTests();
  const features = buildCatalogue(tests);
  let written = [];
  try {
    written = catalogue();
  } catch {
    problems.push("features.json is missing or unreadable");
  }
  if (JSON.stringify(written) !== JSON.stringify(features)) {
    problems.push("features.json is out of date with tests/features; run: node tests/catalogue.js --write");
  }
  return { features, tests, problems };
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function runOne(env, spec, slot, { timeout = 120000 } = {}) {
  if (!versions.available(spec)) {
    return { id: spec.id, status: "unavailable", checks: [], error: `added in ${spec.since}, after ${versions.version()}`, seconds: 0 };
  }
  const started = Date.now();
  const test = new Test(env, spec, slot);
  const result = { id: spec.id, status: null, checks: test.checks, error: null };
  try {
    for (const need of spec.requires || []) {
      if (need === "restart" && !env.restartHook) throw new UntestableError("needs --restart-cmd");
      if (need === "online" && !env.onlinePort) throw new UntestableError("needs --online-port (an online-mode instance)");
      if (need === "rcon" && !env.rconConfig) throw new UntestableError("needs --rcon-port and --rcon-password");
      if (need === "query" && !env.queryPort) throw new UntestableError("needs --query-port");
    }
    await withTimeout(spec.run(test), spec.timeout || timeout, spec.id);
    result.status = classify(test.checks);
  } catch (e) {
    if (e instanceof SetupError) throw e;
    if (e instanceof UntestableError) {
      result.status = "untested";
      result.error = e.message;
    } else {
      result.error = e instanceof UnreachableError ? `unreachable: ${e.message}` : e.message;
      if (!(e instanceof UnreachableError) && env.verbose) console.error(e.stack);
      test.checks.push({ name: "test ran to completion", pass: false, detail: result.error });
      result.status = classify(test.checks);
    }
  } finally {
    await withTimeout(test.finish(), 20000, `${spec.id} cleanup`).catch(() => {});
  }
  result.seconds = Number(((Date.now() - started) / 1000).toFixed(1));
  return result;
}

function selectFeatures(features, { only, category, skip, version }) {
  return features.filter(f =>
    (!version || versions.available(f, version)) &&
    (!only || only.some(pattern => matches(f.id, pattern))) &&
    (!category || category.includes(f.category) || category.includes(`${f.category}/${f.subCategory}`)) &&
    (!skip || !skip.some(pattern => matches(f.id, pattern))));
}

const DURATIONS = path.join(__dirname, "..", "fixtures", "durations.json");
const DEFAULT_SECONDS = 15;

function loadDurations() {
  try {
    return JSON.parse(fs.readFileSync(DURATIONS, "utf8")).seconds || {};
  } catch {
    return {};
  }
}

function saveDurations(results) {
  const seconds = loadDurations();
  for (const r of results) if (r.status === "complete" && typeof r.seconds === "number") seconds[r.id] = Math.round(r.seconds * 10) / 10;
  const sorted = Object.fromEntries(Object.keys(seconds).sort().map(id => [id, seconds[id]]));
  fs.writeFileSync(DURATIONS, JSON.stringify({ note: "Seconds each test took on vanilla; used to balance --shard runs.", seconds: sorted }, null, 2) + "\n");
}

function parseShard(value) {
  if (!value || value === true) return null;
  const m = /^(\d+)\/(\d+)$/.exec(String(value));
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new SetupError(`--shard must look like 2/4 (got ${value})`);
  return { index: +m[1], count: +m[2] };
}

function shardFeatures(features, { index, count }, durations = loadDurations()) {
  const estimate = id => durations[id] ?? DEFAULT_SECONDS;
  const loads = new Array(count).fill(0);
  const owner = new Map();
  for (const f of [...features].sort((a, b) => estimate(b.id) - estimate(a.id) || a.id.localeCompare(b.id))) {
    const k = loads.indexOf(Math.min(...loads));
    loads[k] += estimate(f.id);
    owner.set(f.id, k + 1);
  }
  return features.filter(f => owner.get(f.id) === index);
}

function shardEstimate(features, count, durations = loadDurations()) {
  return Array.from({ length: count }, (_, i) =>
    shardFeatures(features, { index: i + 1, count }, durations).reduce((sum, f) => sum + (durations[f.id] ?? DEFAULT_SECONDS), 0));
}

function matches(id, pattern) {
  if (!pattern.includes("*")) return id === pattern;
  return new RegExp(`^${pattern.split("*").map(s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(id);
}

const PREFLIGHT = [
  "/gamerule advance_time false",
  "/time set noon",
  "/gamerule advance_weather false",
  "/weather clear",
  "/gamerule spawn_mobs false",
  "/gamerule spawn_monsters false",
  "/gamerule spawn_patrols false",
  "/gamerule spawn_phantoms false",
  "/gamerule spawn_wandering_traders false",
  "/difficulty normal",
];

async function preflight(env) {
  const test = new Test(env, { id: "preflight" }, 0);
  try {
    const bot = await test.bot("A", { arena: false, reset: false });
    for (const line of PREFLIGHT) await test.cmd(line, { bot, timeout: 1500 });
  } finally {
    await test.finish();
  }
}

async function runSuite(options, { onResult } = {}) {
  const { features, tests, problems } = coverage();
  if (problems.length) throw new SetupError(`the test suite does not match features.json:\n  ${problems.join("\n  ")}`);

  const env = new Environment(options);
  await env.init();
  await preflight(env);
  const wanted = selectFeatures(features, options);
  let selected = wanted.filter(f => versions.available(f));
  const unavailable = wanted.length - selected.length;
  if (options.onStart) options.onStart({ version: env.version, unavailable });
  if (options.shard) selected = shardFeatures(selected, options.shard);
  const fresh = f => f.category === "world" && f.subCategory === "generation";
  selected = [...selected.filter(fresh), ...selected.filter(f => !fresh(f))];
  const slots = new Map(features.map((f, i) => [f.id, i]));
  const results = [];
  try {
    const pending = [];
    for (const feature of selected) {
      const result = await runOne(env, tests.get(feature.id), slots.get(feature.id), options);
      results.push(result);
      if (BUCKETS.includes(result.status) && result.status !== "complete") pending.push([feature, results.length - 1]);
      else if (onResult) onResult(result, feature);
    }
    const retries = options.retries ?? 1;
    for (const [feature, index] of pending) {
      let best = results[index];
      for (let i = 0; i < retries && best.status !== "complete"; i++) {
        const again = await runOne(env, tests.get(feature.id), slots.get(feature.id), options);
        if (score(again) > score(best)) best = { ...again, retried: i + 1 };
      }
      results[index] = best;
      if (onResult) onResult(best, feature);
    }
  } finally {
    env.close();
  }
  return { features, results, version: env.version, unavailable };
}

function score(result) {
  return result.checks.filter(c => c.pass).length / Math.max(1, result.checks.length);
}

function parseYaml(text) {
  const out = { complete: [], inDev: [], incomplete: [] };
  let key = null;
  for (const line of text.split("\n")) {
    const header = line.match(/^- (\w+):\s*$/);
    if (header) {
      key = header[1];
      continue;
    }
    const item = line.match(/^\s+- (\S+)\s*$/);
    if (item && key && out[key]) out[key].push(item[1]);
  }
  return out;
}

function toYaml(buckets) {
  const lines = [];
  for (const bucket of BUCKETS) {
    lines.push(`- ${bucket}:`);
    for (const id of buckets[bucket]) lines.push(`    - ${id}`);
    lines.push("");
  }
  return lines.join("\n");
}

function mergeResults(features, previous, results) {
  const status = new Map();
  for (const bucket of BUCKETS) for (const id of previous?.[bucket] || []) status.set(id, bucket);
  for (const r of results) if (BUCKETS.includes(r.status)) status.set(r.id, r.status);
  const out = { complete: [], inDev: [], incomplete: [] };
  for (const f of features) out[status.get(f.id) || "incomplete"].push(f.id);
  return out;
}

module.exports = { DEFAULT_SECONDS, loadDurations, saveDurations, parseShard, shardFeatures, shardEstimate, PREFLIGHT, preflight, ROOT, BUCKETS, catalogue, buildCatalogue, loadTests, coverage, runOne, runSuite, selectFeatures, parseYaml, toYaml, mergeResults };
