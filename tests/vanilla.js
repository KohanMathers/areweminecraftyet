#!/usr/bin/env node
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");

const { runSuite, coverage, selectFeatures, shardFeatures, shardEstimate, saveDurations } = require("./lib/runner");
const { SetupError } = require("./lib/harness");
const versions = require("./lib/version");
const { parseArgs, suiteOptions, reporter, summarise, saveResults } = require("./lib/cli");

const CACHE = path.join(__dirname, ".cache");
const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

const REFERENCE = {
  seed: "8675309",
  port: 25611,
  rconPort: 25612,
  rconPassword: "parity",
  queryPort: 25613,
  onlinePort: 25614,
};

function properties(extra = {}) {
  const props = {
    "online-mode": "false",
    "white-list": "false",
    "level-seed": REFERENCE.seed,
    "server-port": REFERENCE.port,
    "enable-rcon": "true",
    "rcon.port": REFERENCE.rconPort,
    "rcon.password": REFERENCE.rconPassword,
    "enable-query": "true",
    "query.port": REFERENCE.queryPort,
    "spawn-protection": "0",
    "difficulty": "normal",
    "gamemode": "survival",
    "view-distance": "8",
    "simulation-distance": "8",
    "max-players": "20",
    "motd": "Parity reference server",
    "sync-chunk-writes": "false",
    ...extra,
  };
  return Object.entries(props).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function serverJar(flags, version) {
  if (flags.jar) return path.resolve(String(flags.jar));
  const file = path.join(CACHE, version, "server.jar");
  if (fs.existsSync(file)) return file;
  console.log(`Downloading the vanilla ${version} server`);
  const manifest = await fetchJson(MANIFEST);
  const entry = manifest.versions.find(v => v.id === version);
  if (!entry) throw new SetupError(`Mojang's manifest has no version ${version}`);
  const download = (await fetchJson(entry.url)).downloads.server;
  const bytes = Buffer.from(await (await fetch(download.url)).arrayBuffer());
  const sha1 = crypto.createHash("sha1").update(bytes).digest("hex");
  if (sha1 !== download.sha1) throw new SetupError(`server.jar checksum mismatch (${sha1} != ${download.sha1})`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return file;
}

function portFree(port) {
  return new Promise(resolve => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(true));
  });
}

class VanillaServer {
  constructor(name, jar, props, { fresh = true, memory = "3G", java = "java" } = {}) {
    this.dir = path.join(CACHE, name);
    this.memory = memory;
    this.java = java;
    this.jar = jar;
    this.props = props;
    this.fresh = fresh;
    this.process = null;
    this.log = "";
  }

  prepare() {
    if (this.fresh) fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, "eula.txt"), "eula=true\n");
    fs.writeFileSync(path.join(this.dir, "server.properties"), this.props);
  }

  start() {
    return new Promise((resolve, reject) => {
      this.log = "";
      const proc = spawn(this.java, [`-Xmx${this.memory}`, "-jar", this.jar, "nogui"], { cwd: this.dir, stdio: ["pipe", "pipe", "pipe"] });
      this.process = proc;
      const onData = chunk => {
        this.log += chunk;
        if (/Done \([\d.]+s\)!/.test(this.log)) resolve();
      };
      proc.stdout.on("data", onData);
      proc.stderr.on("data", onData);
      proc.once("exit", code => {
        this.process = null;
        reject(new SetupError(`vanilla server exited with code ${code} while starting:\n${this.log.slice(-2000)}`));
      });
      proc.once("error", e => reject(new SetupError(`could not start java: ${e.message}`)));
    });
  }

  stop() {
    if (!this.process) return Promise.resolve();
    const proc = this.process;
    return new Promise(resolve => {
      const timer = setTimeout(() => proc.kill("SIGKILL"), 60000);
      proc.removeAllListeners("exit");
      proc.once("exit", () => {
        clearTimeout(timer);
        this.process = null;
        resolve();
      });
      proc.stdin.write("stop\n");
    });
  }

  async restart() {
    await this.stop();
    await this.start();
  }
}

async function runShards(flags, count, version) {
  const { features } = coverage();
  const selected = selectFeatures(features, { ...suiteOptions({ ...flags, shard: undefined }), version });
  const estimate = shardEstimate(selected, count).map(s => `${Math.round(s / 60)}m`);
  await serverJar(flags, version);
  console.log(`Splitting ${selected.length} tests over ${count} vanilla ${version} servers (estimated ${estimate.join(", ")})\n`);
  const passOn = process.argv.slice(2).filter(a => !/^--(shards|shard)=/.test(a));
  const children = Array.from({ length: count }, (_, i) => new Promise(resolve => {
    const child = spawn(process.execPath, [__filename, ...passOn, `--shard=${i + 1}/${count}`, "--child"], { stdio: ["ignore", "pipe", "pipe"] });
    let buffer = "";
    const out = chunk => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) if (line.trim()) console.log(`[${i + 1}] ${line}`);
    };
    child.stdout.on("data", out);
    child.stderr.on("data", out);
    child.on("exit", code => resolve(code));
  }));
  const codes = await Promise.all(children);
  const results = [];
  for (let i = 1; i <= count; i++) {
    const file = path.join(__dirname, "results", `${resultName(version)}.shard-${i}-of-${count}.json`);
    if (fs.existsSync(file)) results.push(...JSON.parse(fs.readFileSync(file, "utf8")).results);
  }
  return finish(results, codes.some(c => c === 2) ? "a shard failed to run (see its output above)" : null, version);
}

function resultName(version) {
  return version === versions.REFERENCE ? "vanilla" : `vanilla-${version}`;
}

function finish(results, problem, version) {
  const tally = summarise(results);
  console.log(`Details: ${path.relative(process.cwd(), saveResults(resultName(version), results))}`);
  if (version === versions.REFERENCE) saveDurations(results);
  const broken = results.filter(r => r.status !== "complete" && r.status !== "untested");
  if (problem) {
    console.log(`\n${problem}`);
    return 2;
  }
  if (broken.length) {
    console.log(`\n${broken.length} test(s) fail on vanilla and need fixing: ${broken.map(r => r.id).join(", ")}`);
    return 1;
  }
  if (tally.untested) return 1;
  const flaky = results.filter(r => r.retried);
  if (flaky.length) console.log(`\nPassed only on a retry (worth making sturdier): ${flaky.map(r => r.id).join(", ")}`);
  console.log(`\nEvery test passes on vanilla ${version}.`);
  return 0;
}

(async () => {
  const { flags } = parseArgs(process.argv.slice(2));
  const version = flags.version ? String(flags.version) : versions.REFERENCE;
  if (!versions.isVersion(version)) throw new SetupError(`--version must be a release such as 1.21.8 (got ${version})`);
  if (flags.download) {
    console.log(await serverJar(flags, version));
    process.exit(0);
  }
  const shards = flags.shards ? Number(flags.shards) : 1;
  if (shards > 1) process.exit(await runShards(flags, shards, version));

  const options = { ...suiteOptions(flags), version };
  const { features, tests, problems } = coverage();
  if (problems.length) throw new SetupError(`the test suite does not match features.json:\n  ${problems.join("\n  ")}`);
  let selected = selectFeatures(features, options);
  if (options.shard) selected = shardFeatures(selected, options.shard);
  const needsOnline = selected.some(f => (tests.get(f.id).requires || []).includes("online"));

  const offset = options.shard ? (options.shard.index - 1) * 100 : 0;
  const ports = Object.fromEntries(Object.entries(REFERENCE).filter(([k]) => /Port$|^port$/.test(k)).map(([k, v]) => [k, v + offset]));
  const suffix = options.shard ? `-shard-${options.shard.index}` : "";
  const memory = String(flags.memory || (options.shard ? "2G" : "3G"));
  const java = String(flags.java || "java");

  for (const port of [ports.port, ports.rconPort]) {
    if (!(await portFree(port))) throw new SetupError(`port ${port} is in use; stop whatever is on it first`);
  }

  const jar = await serverJar(flags, version);
  const main = new VanillaServer(`${resultName(version)}${suffix}`, jar, properties({
    "server-port": ports.port, "rcon.port": ports.rconPort, "query.port": ports.queryPort,
  }), { fresh: !flags["keep-world"], memory, java });
  const online = needsOnline
    ? new VanillaServer(`${resultName(version)}-online${suffix}`, jar, properties({
      "online-mode": "true", "server-port": ports.onlinePort, "enable-rcon": "false", "enable-query": "false",
      "level-type": "minecraft\\:flat", "white-list": "false",
    }), { memory: "1G", java })
    : null;

  console.log(`Starting vanilla ${version} (seed ${REFERENCE.seed}) on port ${ports.port}${options.shard ? ` for shard ${options.shard.index} of ${options.shard.count} (${selected.length} tests)` : ""}`);
  main.prepare();
  await main.start();
  if (online) {
    online.prepare();
    await online.start();
  }

  let exitCode = 0;
  try {
    const { results } = await runSuite({
      ...options,
      port: ports.port,
      rcon: { port: ports.rconPort, password: REFERENCE.rconPassword },
      queryPort: ports.queryPort,
      onlinePort: online ? ports.onlinePort : null,
      restart: () => main.restart(),
    }, { onResult: reporter() });
    if (flags.child) {
      summarise(results);
      saveResults(`${resultName(version)}.shard-${options.shard.index}-of-${options.shard.count}`, results);
    } else {
      exitCode = finish(results, null, version);
    }
  } finally {
    if (!flags["keep-running"]) {
      await main.stop();
      if (online) await online.stop();
    } else {
      console.log(`Leaving vanilla running on port ${ports.port} (RCON ${ports.rconPort}, password ${REFERENCE.rconPassword})`);
    }
  }
  process.exit(exitCode);
})().catch(e => {
  console.error(e instanceof SetupError ? `\nSetup problem: ${e.message}` : e.stack);
  process.exit(2);
});

module.exports = { REFERENCE, properties };
