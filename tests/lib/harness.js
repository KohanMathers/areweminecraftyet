const mineflayer = require("mineflayer");
const mc = require("minecraft-protocol");
const { Vec3 } = require("vec3");

const { translateKeys, plainText, looksLikeError, normalize } = require("./chat");
const { Rcon } = require("./rcon");
const versions = require("./version");
const gamerules = require("./gamerules");
const compat = require("./compat");

// Rewrites a command line for the version under test; null means it has no equivalent there.
function forVersion(line) {
  return compat.translate(line, versions.version());
}

// The name a client on the version under test uses for something 26.3 calls `name`.
function local(name, options) {
  return compat.nameFor(name, versions.version(), options);
}
const ARENA_Y = 200;
const ARENA_SPACING = 80;
const ARENA_COLUMNS = 24;
const ARENA_ORIGIN = 2048;

class SetupError extends Error {}
class UnreachableError extends Error {}
class UntestableError extends Error {}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function ticks(n) {
  return sleep(n * 50);
}

async function until(fn, { timeout = 5000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    let value;
    try {
      value = await fn();
    } catch {
      value = null;
    }
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(interval);
  }
}

function vec(x, y, z) {
  if (x instanceof Vec3) return x.clone();
  if (Array.isArray(x)) return new Vec3(x[0], x[1], x[2]);
  return new Vec3(x, y, z);
}

function canonical(value) {
  return JSON.stringify(value === undefined ? null : value, (key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}

function coords(pos) {
  const p = vec(pos);
  return `${p.x} ${p.y} ${p.z}`;
}

class Environment {
  constructor(options) {
    this.host = options.host || "localhost";
    this.port = Number(options.port || 25565);
    this.prefix = options.prefix || "Parity";
    this.rconConfig = options.rcon || null;
    this.queryPort = options.queryPort || null;
    this.onlinePort = options.onlinePort || null;
    this.restartHook = options.restart || null;
    this.verbose = !!options.verbose;
    this.forcedVersion = options.version || null;
    this.version = null;
    this.rcon = null;
  }

  async init() {
    let status;
    for (let attempt = 1; ; attempt++) {
      try {
        status = await mc.ping({ host: this.host, port: this.port, closeTimeout: 8000 });
        break;
      } catch (e) {
        if (attempt >= 30) throw new SetupError(`cannot reach ${this.host}:${this.port}: ${e.message}`);
        await sleep(2000);
      }
    }
    this.status = status;
    const protocol = status?.version?.protocol;
    const detected = versions.fromProtocol(protocol);
    if (this.forcedVersion && versions.mcData(this.forcedVersion)?.version.version !== protocol) {
      throw new SetupError(`--version=${this.forcedVersion} was given, but the server speaks protocol ${protocol} (${detected || status?.version?.name})`);
    }
    const version = this.forcedVersion || detected;
    if (!version) {
      throw new SetupError(
        `the server speaks protocol ${protocol} (${status?.version?.name}), which the client stack does not know. ` +
        `Tested versions: ${versions.TARGETS.join(", ")}`
      );
    }
    if (!versions.TARGETS.includes(version)) {
      console.error(`Warning: ${version} is not one of the versions the tests are checked against (${versions.TARGETS.join(", ")}); expect some false failures.`);
    }
    versions.setVersion(version);
    this.version = version;
    if (this.rconConfig) {
      try {
        this.rcon = await Rcon.connect(this.host, this.rconConfig.port, this.rconConfig.password);
      } catch (e) {
        this.log(`RCON unavailable (${e.message}); bots must already be operators`);
      }
    }
  }

  log(...args) {
    if (this.verbose) console.error("[harness]", ...args);
  }

  username(suffix) {
    return `${this.prefix}${suffix}`.slice(0, 16);
  }

  async restart() {
    if (!this.restartHook) throw new UntestableError("no way to restart this server (pass --restart-cmd)");
    if (this.rcon) {
      this.rcon.close();
      this.rcon = null;
    }
    await this.restartHook();
    await until(async () => mc.ping({ host: this.host, port: this.port, closeTimeout: 3000 }), { timeout: 180000, interval: 1000 });
    if (this.rconConfig) this.rcon = await Rcon.connect(this.host, this.rconConfig.port, this.rconConfig.password).catch(() => null);
  }

  close() {
    if (this.rcon) this.rcon.close();
  }
}

function attachRecorder(bot) {
  const log = { packets: {}, first: {}, listeners: new Set(), commandTree: null, kicked: null };
  bot.recorder = log;
  bot._client.on("packet", (data, meta) => {
    log.packets[meta.name] = (log.packets[meta.name] || 0) + 1;
    if (!(meta.name in log.first)) log.first[meta.name] = data;
    if ((meta.name === "window_items" || meta.name === "set_slot") && data.stateId !== undefined) log.stateId = data.stateId;
    if (meta.name === "declare_commands") log.commandTree = data;
    for (const listener of log.listeners) listener(meta.name, data);
  });
  bot.on("kicked", reason => {
    log.kicked = reason;
  });
  bot.on("error", () => {});
}

function capture(bot, names) {
  const wanted = names ? new Set(names) : null;
  const events = [];
  const listener = (name, data) => {
    if (!wanted || wanted.has(name)) events.push({ name, data, at: Date.now() });
  };
  bot.recorder.listeners.add(listener);
  return {
    events,
    of(name, predicate) {
      return events.filter(e => e.name === name && (!predicate || predicate(e.data))).map(e => e.data);
    },
    first(name, predicate) {
      return this.of(name, predicate)[0] || null;
    },
    wait(name, predicate, timeout = 5000) {
      return until(() => this.first(name, predicate), { timeout, interval: 25 });
    },
    stop() {
      bot.recorder.listeners.delete(listener);
      return events;
    },
  };
}

function rootCommands(tree) {
  if (!tree) return [];
  const root = tree.nodes[tree.rootIndex];
  return root.children.map(i => tree.nodes[i]?.extraNodeData?.name).filter(Boolean);
}

function sendLooksPromptly(bot) {
  let sent = 0;
  const write = bot._client.write.bind(bot._client);
  bot._client.write = (name, data) => {
    if (name === "look" || name === "position_look") sent++;
    return write(name, data);
  };
  for (const method of ["look", "lookAt"]) {
    const original = bot[method];
    if (!original) continue;
    bot[method] = async (...args) => {
      const before = sent;
      const yaw = bot.entity?.yaw;
      const pitch = bot.entity?.pitch;
      await original.apply(bot, args);
      if (bot.entity && (bot.entity.yaw !== yaw || bot.entity.pitch !== pitch)) await until(() => sent > before, { timeout: 500, interval: 10 });
    };
  }
}

async function spawnBot(env, username, { timeout = 30000, settle = 400, botOptions = {} } = {}) {
  let bot;
  try {
    bot = mineflayer.createBot({
      host: env.host,
      port: env.port,
      username,
      auth: "offline",
      version: versions.version(),
      hideErrors: true,
      checkTimeoutInterval: 90000,
      ...botOptions,
    });
  } catch (e) {
    throw new UnreachableError(`could not start a client: ${e.message}`);
  }
  attachRecorder(bot);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new UnreachableError(`${username} did not spawn within ${timeout}ms`)), timeout);
    const done = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    bot.once("spawn", () => done(resolve));
    bot.once("kicked", reason => done(reject, new UnreachableError(`${username} kicked while joining: ${plainText(reason)}`)));
    bot.once("end", reason => done(reject, new UnreachableError(`${username} disconnected while joining: ${reason}`)));
  });
  sendLooksPromptly(bot);
  await sleep(settle);
  if (bot.health !== undefined && bot.health <= 0) {
    bot.respawn();
    await until(() => bot.health > 0, { timeout: 5000 });
    await sleep(200);
  }
  return bot;
}

async function ensureOp(env, bot) {
  const isOp = () => rootCommands(bot.recorder.commandTree).includes("gamemode");
  if (isOp()) return;
  if (env.rcon) {
    await env.rcon.command(`op ${bot.username}`).catch(() => {});
    if (await until(isOp, { timeout: 5000 })) return;
  }
  const reply = await command(bot, "/gamemode creative @s", { timeout: 1500 });
  if (reply.ok && reply.messages.length) return;
  throw new SetupError(
    `${bot.username} is not an operator. Op the test accounts (${env.username("A")}, ${env.username("B")}) ` +
    "on the server, or pass --rcon-port and --rcon-password so the harness can."
  );
}

async function quit(bot) {
  if (!bot) return;
  try {
    bot.quit("test finished");
  } catch {
  }
  await sleep(150);
}

async function command(bot, text, { timeout = 2500, quiet = 250, expect = 1 } = {}) {
  const messages = [];
  const listener = (name, data) => {
    if (name === "system_chat" && !data.isActionBar) messages.push(normalize(data.content));
    if (name === "profileless_chat" || name === "player_chat") {
      messages.push(normalize(data.message || data.unsignedChatContent || data.plainMessage || data.formattedMessage));
    }
  };
  const line = forVersion(text.startsWith("/") ? text : `/${text}`);
  if (line === null) {
    return { messages: [], keys: [], text: "", ok: false, error: true, skipped: true, has: () => false };
  }
  bot.recorder.listeners.add(listener);
  try {
    bot.chat(line);
    const deadline = Date.now() + timeout;
    let seen = 0;
    let lastAt = Date.now();
    while (Date.now() < deadline) {
      await sleep(25);
      if (messages.length !== seen) {
        seen = messages.length;
        lastAt = Date.now();
      }
      if (expect === 0 && Date.now() - lastAt >= quiet + 150) break;
      if (seen >= expect && Date.now() - lastAt >= quiet) break;
    }
  } finally {
    bot.recorder.listeners.delete(listener);
  }
  const keys = messages.flatMap(translateKeys);
  const error = messages.some(looksLikeError);
  return {
    messages,
    keys,
    text: messages.map(plainText).join("\n"),
    ok: !error,
    error,
    has: key => keys.some(k => k === key || k.startsWith(key)),
  };
}

async function sendAll(bot, lines, { timeout = 4000 } = {}) {
  let done = false;
  const listener = (name, data) => {
    if (name === "system_chat" && !data.isActionBar && translateKeys(normalize(data.content)).some(k => k.startsWith("commands.execute.conditional.pass"))) done = true;
  };
  bot.recorder.listeners.add(listener);
  try {
    for (const line of lines) {
      const translated = forVersion(line.startsWith("/") ? line : `/${line}`);
      if (translated !== null) bot.chat(translated);
    }
    bot.chat("/execute if entity @s");
    await until(() => done, { timeout, interval: 25 });
  } finally {
    bot.recorder.listeners.delete(listener);
  }
}

class Test {
  constructor(env, feature, slot) {
    this.env = env;
    this.feature = feature;
    this.slot = slot;
    this.checks = [];
    this.bots = new Map();
    this.cleanups = [];
    this.arenaInfo = null;
    const gx = slot % ARENA_COLUMNS;
    const gz = Math.floor(slot / ARENA_COLUMNS);
    this.center = new Vec3(ARENA_ORIGIN + gx * ARENA_SPACING, ARENA_Y, ARENA_ORIGIN + gz * ARENA_SPACING);
  }

  get version() {
    return versions.version();
  }

  get data() {
    return versions.mcData();
  }

  atLeast(min) {
    return versions.atLeast(min);
  }

  before(max) {
    return versions.before(max);
  }

  check(name, passed, detail) {
    const pass = !!passed;
    this.checks.push({ name, pass, detail: pass ? undefined : detail });
    if (this.env.verbose) console.error(`  ${pass ? "ok  " : "FAIL"} ${name}${!pass && detail !== undefined ? ` (${JSON.stringify(detail)})` : ""}`);
    return pass;
  }

  equal(name, actual, expected) {
    const same = canonical(actual) === canonical(expected);
    return this.check(name, same, { actual, expected });
  }

  near(name, actual, expected, tolerance) {
    const ok = typeof actual === "number" && Math.abs(actual - expected) <= tolerance;
    return this.check(name, ok, { actual, expected, tolerance });
  }

  untestable(reason) {
    throw new UntestableError(reason);
  }

  onCleanup(fn) {
    this.cleanups.push(fn);
  }

  async bot(suffix = "A", { op = true, gamemode = "creative", arena = true, reset = true, botOptions } = {}) {
    if (this.bots.has(suffix)) return this.bots.get(suffix);
    const username = this.env.username(suffix);
    const bot = await spawnBot(this.env, username, { botOptions });
    this.bots.set(suffix, bot);
    bot.test = this;
    if (op) {
      await ensureOp(this.env, bot);
      if (reset || arena) await command(bot, "/gamemode creative @s", { timeout: 1500 });
      if (arena) await this.enterArena(bot);
      if (reset) await this.resetPlayer(bot, gamemode);
    } else if (this.env.rcon) {
      await this.env.rcon.command(`deop ${username}`).catch(() => {});
    }
    return bot;
  }

  async resetPlayer(bot, gamemode = "creative") {
    const lines = [
      `/gamemode ${gamemode} @s`,
      "/clear @s",
      "/effect clear @s",
      "/experience set @s 0 levels",
      "/experience set @s 0 points",
      "/effect give @s minecraft:instant_health 1 10 true",
      "/effect give @s minecraft:saturation 1 10 true",
      versions.atLeast(compat.UNPREFIXED_IN) ? "/attribute @s minecraft:movement_speed base reset" : "/attribute @s minecraft:movement_speed base set 0.1",
    ];
    await sendAll(bot, lines);
    await until(() => bot.health >= 20 && bot.food === 20, { timeout: 2000 });
    await sleep(100);
  }

  async arena({ radius = 10, height = 8, floor = "minecraft:stone", walls = "minecraft:glass", bot } = {}) {
    const b = bot || (await this.bot());
    if (this.arenaInfo) return this.arenaInfo;
    const c = this.center;
    const r = radius;
    await this.tp(b, c);
    await until(() => b.blockAt(c.offset(0, -1, 0)) !== null, { timeout: 10000 });
    const sends = [
      `/fill ${c.x - r - 1} ${c.y - 2} ${c.z - r - 1} ${c.x + r + 1} ${c.y + height} ${c.z + r + 1} minecraft:air`,
      `/fill ${c.x - r} ${c.y - 1} ${c.z - r} ${c.x + r} ${c.y - 1} ${c.z + r} ${floor}`,
    ];
    if (walls) {
      sends.push(
        `/fill ${c.x - r - 1} ${c.y - 1} ${c.z - r - 1} ${c.x + r + 1} ${c.y + 2} ${c.z - r - 1} ${walls}`,
        `/fill ${c.x - r - 1} ${c.y - 1} ${c.z + r + 1} ${c.x + r + 1} ${c.y + 2} ${c.z + r + 1} ${walls}`,
        `/fill ${c.x - r - 1} ${c.y - 1} ${c.z - r} ${c.x - r - 1} ${c.y + 2} ${c.z + r} ${walls}`,
        `/fill ${c.x + r + 1} ${c.y - 1} ${c.z - r} ${c.x + r + 1} ${c.y + 2} ${c.z + r} ${walls}`
      );
    }
    sends.push(`/fillbiome ${c.x - r - 1} ${c.y - 4} ${c.z - r - 1} ${c.x + r + 1} ${c.y + height} ${c.z + r + 1} minecraft:plains`);
    for (const line of sends) await command(b, line, { timeout: 2000 });
    await this.tp(b, c);
    await until(() => b.blockAt(c.offset(0, -1, 0))?.name === floor.replace("minecraft:", ""), { timeout: 5000 });
    this.arenaInfo = { center: c.clone(), radius: r, height, floor };
    this.onCleanup(async () => {
      const killer = [...this.bots.values()].find(x => x.recorder.commandTree && !x._client.ended);
      if (killer) {
        await command(killer, `/kill @e[type=!minecraft:player,x=${c.x - r - 4},y=${c.y - 8},z=${c.z - r - 4},dx=${2 * r + 8},dy=${height + 24},dz=${2 * r + 8}]`, { timeout: 1500 });
      }
    });
    return this.arenaInfo;
  }

  async enterArena(bot) {
    if (this.arenaInfo) await this.tp(bot, this.center.offset(bot === this.bots.get("A") ? 0 : 2, 0, 0));
    else await this.arena({ bot });
  }

  at(dx = 0, dy = 0, dz = 0) {
    return this.center.offset(dx, dy, dz);
  }

  async tp(bot, pos, yaw = null, pitch = null) {
    const p = vec(pos);
    const target = new Vec3(p.x + (Number.isInteger(p.x) ? 0.5 : 0), p.y, p.z + (Number.isInteger(p.z) ? 0.5 : 0));
    const rotation = yaw === null ? "" : ` ${yaw} ${pitch ?? 0}`;
    let arrived = false;
    const onMove = () => { if (bot.entity.position.distanceTo(target) < 0.6) arrived = true; };
    bot.on("forcedMove", onMove);
    try {
      await command(bot, `/tp @s ${target.x} ${target.y} ${target.z}${rotation}`, { timeout: 1500 });
      await until(() => arrived || bot.entity.position.distanceTo(target) < 0.6, { timeout: 3000 });
    } finally {
      bot.removeListener("forcedMove", onMove);
    }
  }

  cmd(text, { bot, ...options } = {}) {
    const b = bot || this.bots.get("A");
    if (!b) throw new Error("t.cmd needs a bot; call t.bot() first");
    return command(b, text, options);
  }

  async run(lines, { bot } = {}) {
    const b = bot || this.bots.get("A");
    const list = lines.filter(Boolean);
    if (!list.length) return null;
    await sendAll(b, list.slice(0, -1));
    return command(b, list[list.length - 1]);
  }

  until(fn, options) {
    return until(fn, options);
  }

  ticks(n) {
    return ticks(n);
  }

  sleep(ms) {
    return sleep(ms);
  }

  capture(bot, names) {
    return capture(bot, names);
  }

  block(pos, bot) {
    const b = bot || this.bots.get("A");
    return b.blockAt(vec(pos));
  }

  async isBlock(pos, block, { bot } = {}) {
    const reply = await this.cmd(`/execute if block ${coords(pos)} ${block}`, { bot });
    return reply.has("commands.execute.conditional.pass");
  }

  blockName(pos, bot) {
    return this.block(pos, bot)?.name ?? null;
  }

  async setblock(pos, state, { bot, mode = "" } = {}) {
    const b = bot || this.bots.get("A");
    const name = local(state.replace(/^minecraft:/, "").replace(/[[{].*$/, ""));
    const reply = await command(b, `/setblock ${coords(pos)} ${state}${mode ? " " + mode : ""}`, { timeout: 1500 });
    await until(() => b.blockAt(vec(pos))?.name === name, { timeout: 2000 });
    return reply;
  }

  async fill(from, to, state, { bot } = {}) {
    const b = bot || this.bots.get("A");
    return command(b, `/fill ${coords(from)} ${coords(to)} ${state}`, { timeout: 2000 });
  }

  waitBlock(pos, fn, timeout = 5000, bot) {
    const test = typeof fn === "string" ? b => b?.name === local(fn.replace(/^minecraft:/, "")) : fn;
    return until(() => {
      const block = this.block(pos, bot);
      return block && test(block) ? block : null;
    }, { timeout });
  }

  async summon(type, pos, nbt = "", { bot, timeout = 3000 } = {}) {
    const b = bot || this.bots.get("A");
    const name = local(type.replace(/^minecraft:/, ""), { entity: true });
    const p = vec(pos);
    const target = new Vec3(p.x + (Number.isInteger(p.x) ? 0.5 : 0), p.y, p.z + (Number.isInteger(p.z) ? 0.5 : 0));
    const before = new Set(Object.keys(b.entities));
    await command(b, `/summon ${type.includes(":") ? type : "minecraft:" + type} ${target.x} ${target.y} ${target.z}${nbt ? " " + nbt : ""}`, { timeout: 1500 });
    return until(() => Object.values(b.entities).find(e =>
      !before.has(String(e.id)) && e.name === name && e.position.distanceTo(target) < 4), { timeout });
  }

  entities(type, { bot, near, radius = 30 } = {}) {
    const b = bot || this.bots.get("A");
    const name = type ? local(type.replace(/^minecraft:/, ""), { entity: true }) : null;
    const centre = near ? vec(near) : this.center;
    return Object.values(b.entities).filter(e =>
      e !== b.entity && (!name || e.name === name) && e.position.distanceTo(centre) <= radius);
  }

  async give(bot, item, count = 1) {
    const b = bot || this.bots.get("A");
    const name = local(item.replace(/^minecraft:/, "").replace(/[[{].*$/, ""));
    const before = b.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0);
    await command(b, `/give @s ${item} ${count}`, { timeout: 1500 });
    return until(() => b.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0) >= before + count, { timeout: 2000 });
  }

  async hold(bot, item, count = 1) {
    const b = bot || this.bots.get("A");
    const name = local(item.replace(/^minecraft:/, "").replace(/[[{].*$/, ""));
    await this.give(b, item, count);
    const stack = b.inventory.items().find(i => i.name === name);
    if (!stack) return null;
    await b.equip(stack, "hand").catch(() => {});
    await until(() => b.heldItem?.name === name, { timeout: 2000 });
    return b.heldItem;
  }

  async restart() {
    for (const bot of this.bots.values()) await quit(bot);
    this.bots.clear();
    this.arenaInfo = null;
    await this.env.restart();
  }

  async disconnect(suffix) {
    const bot = this.bots.get(suffix);
    if (!bot) return;
    this.bots.delete(suffix);
    await quit(bot);
  }

  async finish() {
    for (const bot of this.bots.values()) {
      if (bot.health !== undefined && bot.health <= 0 && !bot._client.ended) {
        bot.respawn();
        await until(() => bot.health > 0, { timeout: 3000 });
      }
    }
    for (const fn of this.cleanups.reverse()) {
      try {
        await fn();
      } catch {
      }
    }
    for (const bot of this.bots.values()) await quit(bot);
    this.bots.clear();
  }
}

function classify(checks) {
  const passed = checks.filter(c => c.pass).length;
  if (checks.length === 0 || passed === 0) return "incomplete";
  if (passed === checks.length) return "complete";
  return "inDev";
}

module.exports = {
  versions, gamerules, compat, forVersion, local, Environment, Test, SetupError, UnreachableError, UntestableError,
  classify, command, capture, spawnBot, ensureOp, quit, rootCommands,
  sleep, ticks, until, vec, coords, Vec3,
};
