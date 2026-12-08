const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (const arg of argv) {
    const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (match) flags[match[1]] = match[2] === undefined ? true : match[2];
    else positional.push(arg);
  }
  return { flags, positional };
}

function list(value) {
  if (!value || value === true) return null;
  return String(value).split(",").map(s => s.trim()).filter(Boolean);
}

function suiteOptions(flags) {
  return {
    only: list(flags.only),
    skip: list(flags.skip),
    category: list(flags.category),
    timeout: flags.timeout ? Number(flags.timeout) * 1000 : undefined,
    verbose: !!flags.verbose,
    shard: require("./runner").parseShard(flags.shard),
    retries: flags.retries === undefined ? undefined : Number(flags.retries),
  };
}

const COLOURS = { complete: 32, inDev: 33, incomplete: 31, untested: 90 };

function paint(status, text) {
  if (!process.stdout.isTTY) return text;
  return `\x1b[${COLOURS[status] || 0}m${text}\x1b[0m`;
}

function reporter() {
  return (result, feature) => {
    const passed = result.checks.filter(c => c.pass).length;
    const label = `${result.status}`.padEnd(10);
    const tally = result.status === "untested" ? result.error : `${passed}/${result.checks.length} checks`;
    const retried = result.retried ? "  (on retry)" : "";
    console.log(`${paint(result.status, label)} ${feature.id.padEnd(40)} ${tally}  [${result.seconds}s]${retried}`);
    for (const check of result.checks.filter(c => !c.pass)) {
      const detail = check.detail === undefined ? "" : `: ${typeof check.detail === "string" ? check.detail : JSON.stringify(check.detail)}`;
      console.log(`           - ${check.name}${detail}`.slice(0, 400));
    }
  };
}

function summarise(results) {
  const tally = { complete: 0, inDev: 0, incomplete: 0, untested: 0 };
  for (const r of results) tally[r.status] = (tally[r.status] || 0) + 1;
  console.log(`\n${results.length} features: ` + Object.entries(tally).map(([k, v]) => paint(k, `${v} ${k}`)).join(", "));
  return tally;
}

function saveResults(name, results) {
  const dir = path.join(__dirname, "..", "results");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
  return file;
}

module.exports = { parseArgs, list, suiteOptions, reporter, summarise, saveResults };
