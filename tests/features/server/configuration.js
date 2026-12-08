const mc = require("minecraft-protocol");
const { section } = require("../../lib/define");
const { placeRaw, FACE } = require("../../lib/play");

const { VERSION } = require("../../lib/harness");

const status = t => mc.ping({ host: t.env.host, port: t.env.port, closeTimeout: 5000 });

function join(t, suffix) {
  return new Promise(resolve => {
    const c = mc.createClient({ host: t.env.host, port: t.env.port, username: t.env.username(suffix), auth: "offline", version: VERSION });
    const out = {};
    c.on("login", p => { out.login = p; });
    c.on("difficulty", p => { out.difficulty = p; });
    c.on("error", () => {});
    const done = () => { c.end(); resolve(out); };
    c.on("position", () => setTimeout(done, 300));
    setTimeout(done, 8000);
  });
}

module.exports = section("server", "configuration", {
  "motd": {
    name: "MOTD",
    description: "The server list shows the configured motd (\"Parity reference server\").",
    weight: 0.1,
    async run(t) {
      const s = await status(t);
      t.check("the motd is the configured one", JSON.stringify(s.description).includes("Parity reference server"), s.description);
    },
  },

  "max-players": {
    name: "Max players",
    description: "The server list reports the configured max-players (20).",
    weight: 0.1,
    async run(t) {
      t.equal("max players", (await status(t)).players?.max, 20);
    },
  },

  "view-distance": {
    name: "View distance",
    description: "Joining players are told the configured view distance (8) in the Login packet.",
    weight: 0.2,
    async run(t) {
      t.equal("the Login packet's view distance", (await join(t, "Vd")).login?.viewDistance, 8);
    },
  },

  "simulation-distance": {
    name: "Simulation distance",
    description: "Joining players are told the configured simulation distance (8) in the Login packet.",
    weight: 0.1,
    async run(t) {
      t.equal("the Login packet's simulation distance", (await join(t, "Sd")).login?.simulationDistance, 8);
    },
  },

  "default-gamemode": {
    name: "Default game mode",
    description: "A player joining for the first time starts in the configured game mode (survival).",
    weight: 0.2,
    async run(t) {
      const suffix = `G${Date.now() % 100000}`;
      t.equal("a new player is in survival", (await join(t, suffix)).login?.worldState?.gamemode, "survival");
    },
  },

  "difficulty-setting": {
    name: "Difficulty setting",
    description: "Players are told the server's difficulty (normal) when they join (Change Difficulty).",
    weight: 0.1,
    async run(t) {
      const d = (await join(t, "Df")).difficulty;
      t.check("difficulty normal (2)", d?.difficulty === 2 || d?.difficulty === "normal", d);
    },
  },

  "spawn-protection": {
    name: "Spawn protection",
    description: "With spawn-protection 0 (the reference setting), players who are not operators can build at spawn.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const p = await t.bot(`N${Date.now() % 10000}`, { op: false, arena: false, reset: false });
      const spawn = p.entity.position.floored();
      await t.cmd(`/item replace entity ${p.username} weapon.mainhand with minecraft:dirt 4`);
      await t.sleep(500);
      const below = spawn.offset(0, -1, 0);
      const target = spawn.offset(1, 0, 0);
      await t.cmd(`/setblock ${target.x} ${target.y} ${target.z} minecraft:air`);
      await t.cmd(`/setblock ${target.x} ${below.y} ${target.z} minecraft:stone`);
      await p.lookAt(target.offset(0.5, 0, 0.5), true);
      placeRaw(p, target.offset(0, -1, 0), FACE.up);
      t.check("a non-op places a block beside spawn", await t.until(async () => t.isBlock(target, "minecraft:dirt"), { timeout: 2000 }));
      await t.cmd(`/setblock ${target.x} ${target.y} ${target.z} minecraft:air`);
    },
  },

  "allow-flight": {
    name: "Flight checks",
    description: "With allow-flight off, a survival player hovering in the air for 4 seconds is kicked (\"Flying is not enabled on this server\").",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      const f = await t.bot(`F${Date.now() % 10000}`, { op: false, arena: false, reset: false });
      const kicked = new Promise(r => f.once("kicked", reason => r(reason)));
      const write = f._client.write.bind(f._client);
      f.physicsEnabled = false;
      const { x, y, z } = f.entity.position;
      await t.cmd(`/tp ${f.username} ${x} ${y + 5} ${z}`);
      await t.sleep(500);
      let reason = null;
      kicked.then(r => { reason = r; });
      for (let i = 0; i < 140 && reason === null; i++) {
        write("position", { x, y: y + 5, z, flags: { onGround: false, hasHorizontalCollision: false } });
        write("tick_end", {});
        await t.sleep(50);
      }
      t.check("the player is kicked for flying", reason !== null && JSON.stringify(reason).includes("multiplayer.disconnect.flying"), reason);
    },
  },

  "whitelist": {
    name: "Whitelist",
    description: "With the whitelist on, players not on it are refused (\"You are not white-listed\"); players on it get in.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.cmd("/whitelist on");
      t.onCleanup(() => t.cmd("/whitelist off"));
      const name = t.env.username(`W${Date.now() % 1000}`).toLowerCase();
      const refused = await new Promise(resolve => {
        const c = mc.createClient({ host: t.env.host, port: t.env.port, username: name, auth: "offline", version: require("../../lib/harness").VERSION });
        c.on("disconnect", p => resolve(JSON.stringify(p.reason)));
        c.on("kick_disconnect", p => resolve(JSON.stringify(p.reason)));
        c.on("login", () => { c.end(); resolve(null); });
        c.on("error", () => {});
        setTimeout(() => { c.end(); resolve(undefined); }, 8000);
      });
      t.check("a player not on it is refused", typeof refused === "string" && refused.includes("multiplayer.disconnect.not_whitelisted"), refused);
      await t.cmd(`/whitelist add ${name}`);
      t.onCleanup(() => t.cmd(`/whitelist remove ${name}`));
      const allowed = await new Promise(resolve => {
        const c = mc.createClient({ host: t.env.host, port: t.env.port, username: name, auth: "offline", version: require("../../lib/harness").VERSION });
        c.on("login", () => { c.end(); resolve(true); });
        c.on("disconnect", () => resolve(false));
        c.on("kick_disconnect", () => resolve(false));
        c.on("error", () => {});
        setTimeout(() => { c.end(); resolve(false); }, 8000);
      });
      t.check("once added they get in", allowed);
    },
  },

  "permission-levels": {
    name: "Operator permissions",
    description: "Operators get permission level 4 (Entity Event 28) and can run admin commands; other players get level 0 and are refused.",
    weight: 0.3,
    async run(t) {
      const op = await t.bot("A");
      const plain = await t.bot(`P${Date.now() % 10000}`, { op: false, arena: false, reset: false });
      t.check("the op runs /time set", (await t.cmd("/time set noon", { bot: op })).text.length > 0);
      const r = await t.cmd("/time set noon", { bot: plain }).catch(e => ({ text: String(e.message || e), has: () => false }));
      t.check("a non-op is refused (unknown or incomplete command)", /unknown|incorrect|permission|command\.unknown/i.test(r.text) || r.has("command.unknown.command"), r.text);
    },
  },

  "force-gamemode": {
    name: "Force game mode",
    description: "With force-gamemode false (the reference setting), a returning player keeps the game mode they left in rather than being reset to the default.",
    weight: 0.1,
    async run(t) {
      const suffix = `F${Date.now() % 10000}`;
      await t.bot(suffix, { gamemode: "creative" });
      await t.disconnect(suffix);
      await t.sleep(500);
      t.equal("rejoining, the player is still in creative", (await join(t, suffix)).login?.worldState?.gamemode, "creative");
    },
  },

  "pvp": {
    name: "PvP",
    description: "With pvp on (the reference setting), players can hurt each other.",
    weight: 0.2,
    async run(t) {
      const a = await t.bot("A", { gamemode: "survival" });
      const b = await t.bot("B", { gamemode: "survival" });
      await t.tp(a, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await t.tp(b, t.at(2, 0, 0).offset(0.5, 0, 0.5));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:iron_sword", { bot: a });
      await t.sleep(1200);
      await a.lookAt(b.entity.position.offset(0, 1.4, 0), true);
      a.attack(b.entity);
      t.check("one player's hit hurts the other", await t.until(() => b.health < 20, { timeout: 2000 }), b.health);
    },
  },

  "hardcore": {
    name: "Hardcore",
    description: "With hardcore off (the reference setting), players are told the world is not hardcore when they join (Login).",
    weight: 0.1,
    async run(t) {
      const login = (await join(t, "Hc")).login;
      t.equal("the world is not hardcore", login?.isHardcore, false);
    },
  },

  "player-idle-timeout": {
    name: "Idle timeout",
    description: "With player-idle-timeout 0 (the reference setting) idle players stay; set to a minute (/setidletimeout 1), a player who does nothing for that long is kicked.",
    weight: 0.2,
    timeout: 120000,
    async run(t) {
      const op = await t.bot("A");
      const idle = await t.bot(`I${Date.now() % 10000}`, { op: false, arena: false, reset: false });
      await t.cmd("/setidletimeout 1", { bot: op });
      t.onCleanup(() => t.cmd("/setidletimeout 0"));
      let reason = null;
      idle.on("kicked", r => { reason = JSON.stringify(r); });
      t.check("after a minute doing nothing, the idle player is kicked", await t.until(() => reason, { timeout: 90000, interval: 500 }), reason);
      t.check("for idling", !!reason && reason.includes("multiplayer.disconnect.idling"), reason);
    },
  },

  "max-world-size": {
    name: "Maximum world size",
    description: "With max-world-size at its default (29999984), the world border can be set up to 59999968 blocks across and no further.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const ok = await t.cmd("/worldborder set 59999968");
      t.check("a border 59999968 across is allowed", ok.has("commands.worldborder.set.immediate") || ok.has("commands.worldborder.set.failed.nochange"), ok.text);
      const big = await t.cmd("/worldborder set 59999970");
      t.check("a wider one is refused", big.has("commands.worldborder.set.failed.big") || big.has("argument.double.big"), big.text);
      await t.cmd("/worldborder set 59999968");
    },
  },

  "pause-when-empty": {
    name: "Pausing when empty",
    description: "With pause-when-empty-seconds at its default (60), the server stops ticking a minute after the last player leaves (game time stands still), and starts again when someone joins.",
    weight: 0.2,
    timeout: 150000,
    async run(t) {
      const rcon = t.env.rcon;
      if (!rcon) return t.untestable("needs RCON to watch the server with nobody online");
      const gametime = async () => Number((await rcon.command("time query gametime")).match(/\d+/g)?.pop());
      for (const suffix of [...t.bots.keys()]) await t.disconnect(suffix);
      await rcon.command("kick @a");
      let list = "";
      t.check("nobody is online", await t.until(async () => /\b0 of a max\b/.test(list = await rcon.command("list")), { timeout: 15000, interval: 500 }), list);
      await t.sleep(5000);
      const early = await gametime();
      await t.sleep(2000);
      t.check("at first it keeps ticking", (await gametime()) > early);
      await t.sleep(62000);
      const a = await gametime();
      await t.sleep(3000);
      const b = await gametime();
      t.check("a minute after the last player left, game time stands still", a === b, { a, b });
      await t.bot("A");
      await t.sleep(2000);
      t.check("a player joining starts it again", (await gametime()) > b);
    },
  },
});
