// Answers recorded from vanilla, one folder per version: fixtures/<version>/<name>.json.
// The reference version's recordings also decide which generated features exist (mobs, structures).

const fs = require("fs");
const path = require("path");
const { REFERENCE } = require("./version");

const DIR = path.join(__dirname, "..", "fixtures");
const cache = new Map();

function file(name, version) {
  return path.join(DIR, version, `${name}.json`);
}

// The parsed recording, or null when none was made for that version.
function load(name, version) {
  const key = `${version}/${name}`;
  if (!cache.has(key)) {
    const f = file(name, version);
    cache.set(key, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
  }
  return cache.get(key);
}

function reference(name) {
  return load(name, REFERENCE);
}

function introduced() {
  return JSON.parse(fs.readFileSync(path.join(DIR, "introduced.json"), "utf8"));
}

module.exports = { DIR, file, load, reference, introduced };
