#!/usr/bin/env node
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const { runSuite, catalogue, parseYaml, toYaml, mergeResults, ROOT } = require("./lib/runner");
const { SetupError } = require("./lib/harness");
const { resolve: resolveVersion } = require("./lib/version");
const { parseArgs, suiteOptions, reporter, summarise, saveResults } = require("./lib/cli");

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || !flags.port) {
  console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 10).map(l => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(flags.help ? 0 : 1);
}

const options = {
  ...suiteOptions(flags),
  host: flags.host || "localhost",
  port: Number(flags.port),
  prefix: flags.prefix || "Parity",
  version: flags.version ? String(flags.version) : null,
  rcon: flags["rcon-port"] ? { port: Number(flags["rcon-port"]), password: String(flags["rcon-password"] || "") } : null,
  queryPort: flags["query-port"] ? Number(flags["query-port"]) : null,
  onlinePort: flags["online-port"] ? Number(flags["online-port"]) : null,
  restart: flags["restart-cmd"] ? async () => execSync(String(flags["restart-cmd"]), { stdio: "inherit" }) : null,
};

(async () => {
  const server = flags.server ? String(flags.server) : null;
  const shard = options.shard ? `shard ${options.shard.index} of ${options.shard.count}` : "";
  console.log(`Testing ${options.host}:${options.port}${server ? ` as "${server}"` : ""}${shard ? `, ${shard}` : ""}\n`);
  const onStart = ({ version, unavailable }) => {
    console.log(`The server runs Minecraft ${version}` + (unavailable ? `; skipping ${unavailable} feature(s) added after it\n` : "\n"));
    const listed = server && require(path.join(ROOT, "servers.json")).servers.find(s => s.id === server);
    if (listed && resolveVersion(listed.mcVersion) !== version) {
      console.log(`Note: servers.json lists ${server} as MC ${listed.mcVersion}; the site scores it against that version.\n`);
    }
  };
  const { features, results } = await runSuite({ ...options, onStart }, { onResult: reporter() });
  summarise(results);
  const name = (server || "last") + (options.shard ? `.shard-${options.shard.index}-of-${options.shard.count}` : "");
  console.log(`Details: ${path.relative(process.cwd(), saveResults(name, results))}`);

  if (flags.write) {
    if (!server || server === "template") throw new SetupError("--write needs --server=<id> naming a servers/<id>.yaml");
    const file = path.join(ROOT, "servers", `${server}.yaml`);
    const previous = fs.existsSync(file) ? parseYaml(fs.readFileSync(file, "utf8")) : null;
    fs.writeFileSync(file, toYaml(mergeResults(catalogue(), previous, results)));
    console.log(`Updated ${path.relative(process.cwd(), file)}`);
  }
  process.exit(0);
})().catch(e => {
  console.error(e instanceof SetupError ? `\nSetup problem: ${e.message}` : e.stack);
  process.exit(2);
});
