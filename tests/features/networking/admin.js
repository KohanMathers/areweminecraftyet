const dgram = require("dgram");

const { section } = require("../../lib/define");
const { Rcon } = require("../../lib/rcon");
const { version } = require("../../lib/version");

function querySession(host, port) {
  const socket = dgram.createSocket("udp4");
  const inbox = [];
  let waiter = null;
  socket.on("message", msg => {
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(msg);
    } else inbox.push(msg);
  });
  socket.on("error", () => {});
  const address = host === "localhost" ? "127.0.0.1" : host;
  return {
    send(payload, timeout = 3000) {
      return new Promise(resolve => {
        if (inbox.length) return resolve(inbox.shift());
        const timer = setTimeout(() => {
          waiter = null;
          resolve(null);
        }, timeout);
        waiter = msg => {
          clearTimeout(timer);
          resolve(msg);
        };
        socket.send(payload, port, address);
      });
    },
    close() {
      socket.close();
    },
  };
}

const SESSION = 0x01020304 & 0x0f0f0f0f;

function queryPacket(type, token, padding = false) {
  const head = Buffer.from([0xfe, 0xfd, type, 0, 0, 0, 0]);
  head.writeInt32BE(SESSION, 3);
  const parts = [head];
  if (token !== undefined) {
    const t = Buffer.alloc(4);
    t.writeInt32BE(token);
    parts.push(t);
  }
  if (padding) parts.push(Buffer.alloc(4));
  return Buffer.concat(parts);
}

async function challenge(session) {
  const reply = await session.send(queryPacket(9));
  if (!reply || reply[0] !== 9) return null;
  return { token: Number.parseInt(reply.toString("latin1", 5).replace(/\0.*$/s, ""), 10), session: reply.readInt32BE(1) };
}

module.exports = section("networking", "admin", {
  "rcon": {
    name: "RCON",
    description: "Remote console: password login (wrong passwords answered with request id -1) and commands run with their output returned.",
    weight: 0.3,
    compliance: "optional",
    requires: ["rcon"],
    async run(t) {
      const { port, password } = t.env.rconConfig;
      let rcon = null;
      try {
        rcon = await Rcon.connect(t.env.host, port, password);
        t.check("logs in with the password", true);
      } catch (e) {
        t.check("logs in with the password", false, e.message);
      }
      if (rcon) {
        const list = await rcon.command("list").catch(e => e.message);
        t.check("runs /list", /There are \d+ of a max of \d+ players online/.test(list), list);
        const seed = await rcon.command("seed").catch(e => e.message);
        t.check("runs /seed", /^Seed: \[-?\d+\]$/.test(seed.trim()), seed);
        const unknown = await rcon.command("definitelynotacommand").catch(e => e.message);
        t.check("reports unknown commands", /Unknown or incomplete command/.test(unknown), unknown);
        rcon.close();
      }
      let rejected = false;
      try {
        const bad = await Rcon.connect(t.env.host, port, `${password}-wrong`);
        bad.close();
      } catch (e) {
        rejected = /rejected/.test(e.message);
      }
      t.check("rejects a wrong password", rejected);
    },
  },

  "query": {
    name: "Query",
    description: "GameSpy4 UDP query: challenge handshake, basic stat (MOTD, game type, map, players, port) and full stat (key-values, version, player list).",
    weight: 0.2,
    compliance: "optional",
    requires: ["query"],
    async run(t) {
      const session = querySession(t.env.host, t.env.queryPort);
      t.onCleanup(() => session.close());
      const shake = await challenge(session);
      t.check("handshake returns a challenge token", shake && Number.isInteger(shake.token), shake);
      if (!shake) return;
      t.equal("echoes the session id", shake.session, SESSION);

      const basic = await session.send(queryPacket(0, shake.token));
      const fields = basic ? basic.toString("latin1", 5).split("\0") : [];
      t.check("basic stat answers", basic && basic[0] === 0, basic && basic[0]);
      t.equal("basic stat game type", fields[1], "SMP");
      t.check("basic stat player counts", /^\d+$/.test(fields[3] || "") && /^\d+$/.test(fields[4] || ""), fields);

      const bot = await t.bot("A", { arena: false, reset: false });
      const full = await session.send(queryPacket(0, shake.token, true));
      const text = full ? full.toString("latin1", 16) : "";
      const [kv = "", players = ""] = text.split("\0\u0001player_\0\0");
      const pairs = kv.split("\0");
      const values = {};
      for (let i = 0; i + 1 < pairs.length; i += 2) values[pairs[i]] = pairs[i + 1];
      t.check("full stat answers", full && full[0] === 0);
      t.equal("full stat version", values.version, version());
      t.equal("full stat game id", values.game_id, "MINECRAFT");
      t.check("full stat lists the player", players.split("\0").includes(bot.username), players);
    },
  },
});
