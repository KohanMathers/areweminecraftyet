// The Minecraft version the suite is talking to. It starts as the reference version (26.3) and is set
// from the server's status ping when a run starts, so one process tests one version.

const REFERENCE = "26.3";

// Versions the suite is checked against with vanilla.js: the reference plus every version a listed
// server runs. Tests may branch on any version, not only these.
const TARGETS = ["1.20.1", "1.21.8", "1.21.11", "26.1", "26.2", "26.3"];

let current = REFERENCE;
let cachedData = null;

function parts(version) {
  return String(version).split(".").map(n => (n === "x" ? Infinity : Number(n)));
}

function compare(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

const isVersion = value => /^\d+(\.\d+){1,2}$/.test(String(value));

// "1.21.x" and "26.x" (as servers.json writes them) mean the newest target in that line.
function resolve(label) {
  const text = String(label).trim();
  if (!text.endsWith(".x")) return text;
  const line = text.slice(0, -2);
  const matches = TARGETS.filter(v => v === line || v.startsWith(`${line}.`));
  return matches.length ? matches[matches.length - 1] : text;
}

function version() {
  return current;
}

function setVersion(v) {
  if (!isVersion(v)) throw new Error(`not a Minecraft version: ${v}`);
  current = v;
  cachedData = null;
}

function atLeast(min, v = current) {
  return compare(v, min) >= 0;
}

function before(max, v = current) {
  return compare(v, max) < 0;
}

// Feature available on version v (default: the one under test)?
function available(feature, v = current) {
  return !feature.since || atLeast(feature.since, v);
}

function mcData(v = current) {
  if (v !== current) return require("minecraft-data")(v);
  cachedData ??= require("minecraft-data")(current);
  return cachedData;
}

// The release a protocol number belongs to, preferring a target version when several share it.
function fromProtocol(protocol) {
  const candidates = (require("minecraft-data").postNettyVersionsByProtocolVersion.pc[protocol] || [])
    .filter(v => v.releaseType === "release")
    .map(v => v.minecraftVersion);
  return candidates.find(v => TARGETS.includes(v)) || candidates.sort(compare).pop() || null;
}

module.exports = { REFERENCE, TARGETS, compare, isVersion, resolve, version, setVersion, atLeast, before, available, mcData, fromProtocol };
