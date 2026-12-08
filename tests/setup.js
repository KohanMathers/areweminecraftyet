#!/usr/bin/env node
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const VENDOR = path.join(ROOT, "vendor");
const MINECRAFT_DATA_NPM = "3.119.0";

const STACK = {
  "minecraft-data": [
    ["suisarbre", "port-26.3", "312f3cada17a7d9e2e1a1834fe26f17296163096"],
    ["lantern-eight", "pc26_3-attribute-mapper", "d94e06a1067d6b3c33fe6a70ccd91f60d3e5ff4d"],
    ["Pix3lPirat3", "pc26.3-player-info", "440b6bb0f126e9459d125abef6e90dc8c59cb05e"],
    ["Pix3lPirat3", "pc26.3-animate-without-swings", "07fa80d8775507afa93fc7dd2690f5283fa88ca2"],
  ],
  "node-minecraft-protocol": [
    ["suisarbre", "port-26.3", "3473413d32ee09af55aa77579000391be3bb9753"],
  ],
  mineflayer: [
    ["suisarbre", "port-26.3", "ad4af12611fd55309bb387b2b416212bffb0eddf"],
    ["Pix3lPirat3", "pc26.3-animation", "a265a764ce545f63a3b9f69fefa9e0f53e9512e8"],
  ],
  "prismarine-chunk": [
    ["suisarbre", "port-26.3", "a96fd7050163b5ae3cbce240deab453a03cd3bc2"],
  ],
  "prismarine-physics": [
    ["Pix3lPirat3", "feat/pc-26.3-physics", "a69fc2a162845cc84e3f0b6dc1f32dc1903d5d75"],
  ],
};

const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare", "prepublishOnly"];

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString();
}

function git(cwd, ...args) {
  const config = ["user.name=parity", "user.email=parity@localhost", "gc.auto=0", "maintenance.auto=false"];
  return run("git", [...config.flatMap(c => ["-c", c]), ...args], cwd);
}

function fetch(dir, url, sha) {
  for (let attempt = 1; ; attempt++) {
    try {
      return git(dir, "fetch", "-q", "--depth", "300", url, sha);
    } catch (e) {
      if (attempt === 3) throw e;
    }
  }
}

function checkout(repo, layers) {
  const dir = path.join(VENDOR, "src", repo);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  const [first, ...rest] = layers;
  for (const [owner, , sha] of layers) {
    fetch(dir, `https://github.com/${owner}/${repo}.git`, sha);
  }
  git(dir, "checkout", "-q", first[2]);
  for (const [owner, branch, sha] of rest) {
    try {
      git(dir, "merge", "-q", "--no-edit", sha);
    } catch (e) {
      throw new Error(`${repo}: ${owner}/${branch} does not merge cleanly onto the stack; update the pins.`);
    }
  }
  process.stdout.write(`  ${repo}: ${layers.map(([owner, branch]) => `${owner}/${branch}`).join(" + ")}\n`);
  return dir;
}

function stripInstallScripts(dir) {
  const file = path.join(dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const name of INSTALL_SCRIPTS) if (pkg.scripts) delete pkg.scripts[name];
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
}

function place(name, from) {
  const to = path.join(VENDOR, name);
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, filter: src => !src.includes(`${path.sep}.git`) });
  stripInstallScripts(to);
}

function buildMinecraftData(dataRepo) {
  const out = path.join(VENDOR, "minecraft-data");
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const tarball = run("npm", ["pack", `minecraft-data@${MINECRAFT_DATA_NPM}`, "--silent", "--pack-destination", VENDOR], VENDOR).trim();
  run("tar", ["xzf", path.join(VENDOR, tarball), "-C", out, "--strip-components=1"], VENDOR);
  fs.rmSync(path.join(VENDOR, tarball));
  const data = path.join(out, "minecraft-data", "data");
  fs.rmSync(data, { recursive: true, force: true });
  fs.cpSync(path.join(dataRepo, "data"), data, { recursive: true });
  run(process.execPath, [path.join(out, "bin", "generate_data.js")], out);
  stripInstallScripts(out);
}

// Upstream lists 26.1 and 26.3 but not 26.2, though minecraft-data has its protocol and 26.2 needs none
// of the 26.3-only protocol features. List it so mineflayer and minecraft-protocol accept it.
function addVersion(file, list, version, after) {
  const text = fs.readFileSync(file, "utf8");
  const listed = new RegExp(`${list}\\s*[:=]\\s*\\[[^\\]]*`).exec(text)?.[0];
  if (!listed || !listed.includes(`'${after}'`)) throw new Error(`${path.relative(ROOT, file)}: cannot find ${list} to add ${version}`);
  if (listed.includes(`'${version}'`)) return;
  fs.writeFileSync(file, text.replace(listed, listed.replace(`'${after}'`, `'${after}', '${version}'`)));
}

function main() {
  console.log("Building the client stack (up to 26.3) in tests/vendor/");
  fs.rmSync(VENDOR, { recursive: true, force: true });
  const src = {};
  for (const [repo, layers] of Object.entries(STACK)) src[repo] = checkout(repo, layers);

  buildMinecraftData(src["minecraft-data"]);
  place("minecraft-protocol", src["node-minecraft-protocol"]);
  place("mineflayer", src.mineflayer);
  place("prismarine-chunk", src["prismarine-chunk"]);
  place("prismarine-physics", src["prismarine-physics"]);
  fs.rmSync(path.join(VENDOR, "src"), { recursive: true, force: true });
  addVersion(path.join(VENDOR, "minecraft-protocol", "src", "version.js"), "supportedVersions", "26.2", "26.1");
  addVersion(path.join(VENDOR, "mineflayer", "lib", "version.js"), "testedVersions", "26.2", "26.1");

  console.log("Installing");
  fs.rmSync(path.join(ROOT, "node_modules"), { recursive: true, force: true });
  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--install-links"], { cwd: ROOT, stdio: "inherit" });

  const versions = require(path.join(ROOT, "node_modules", "minecraft-protocol")).supportedVersions;
  const { TARGETS } = require("./lib/version");
  const missing = TARGETS.filter(v => !versions.includes(v));
  if (missing.length) throw new Error(`the installed minecraft-protocol does not list ${missing.join(", ")}`);
  console.log(`Ready: mineflayer speaks ${TARGETS.join(", ")}`);
}

try {
  main();
} catch (e) {
  console.error(`setup failed: ${e.message}`);
  process.exit(1);
}
