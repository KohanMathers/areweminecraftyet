const crypto = require("crypto");
const mc = require("minecraft-protocol");

const { section } = require("../../lib/define");
const { exchange, handshake, loginStart, readString, protocolClient } = require("../../lib/raw");
const { translateKeys, normalize } = require("../../lib/chat");
const { version: VERSION, mcData, compare } = require("../../lib/version");

const PROTOCOL = () => mcData().version.version;
// Any lower protocol number is "older"; one below the server's is always another release or snapshot.
const OLD_PROTOCOL = () => PROTOCOL() - 1;

// Entries in each synced registry, counted from each server jar's data/minecraft folder. A version
// takes the newest row at or below it; 1.20.2 to 1.20.4 sent registries in another shape, so the
// rows start at 1.21.8 (the oldest target with per-registry packets).
const REGISTRIES = ["worldgen/biome", "chat_type", "dimension_type", "damage_type", "enchantment", "painting_variant",
  "banner_pattern", "jukebox_song", "trim_pattern", "trim_material", "wolf_variant", "cat_variant", "instrument", "dialog",
  "timeline", "world_clock"];
const REGISTRY_COUNTS = {
  "1.21.8": [65, 7, 4, 49, 42, 51, 43, 21, 18, 11, 9, 11, 8, 3, null, null],
  "1.21.11": [65, 7, 4, 50, 43, 51, 43, 21, 18, 11, 9, 11, 8, 3, 4, null],
  "26.1": [65, 7, 4, 50, 43, 51, 43, 21, 18, 11, 9, 11, 8, 3, 4, 2],
  "26.2": [66, 7, 4, 51, 43, 51, 43, 22, 18, 11, 9, 11, 8, 3, 4, 2],
  "26.3": [67, 7, 4, 51, 43, 51, 43, 22, 18, 11, 9, 11, 8, 3, 4, 2],
};
// How many registries the configuration phase syncs in all (recorded from vanilla).
const SYNCED = { "26.3": 32 };

function registryCounts(version) {
  const row = Object.keys(REGISTRY_COUNTS).filter(v => compare(v, version) <= 0).sort(compare).pop();
  if (!row) return {};
  return Object.fromEntries(REGISTRIES.map((id, i) => [`minecraft:${id}`, REGISTRY_COUNTS[row][i]]).filter(([, n]) => n !== null));
}

function offlineUuid(name) {
  const hash = crypto.createHash("md5").update(`OfflinePlayer:${name}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function loginRejection(env, protocol, intent) {
  const packets = await exchange(env, Buffer.concat([
    handshake(protocol, env.host, env.port, intent),
    loginStart(env.username("Hs")),
  ]));
  const disconnect = packets.find(p => p.id === 0x00);
  if (!disconnect) return null;
  return normalize(readString(disconnect.data));
}

module.exports = section("networking", "protocol", {
  "status-ping": {
    name: "Server List Ping",
    description: "The status request answers with the version name and protocol, player counts and sample and the MOTD, and the ping is echoed back.",
    weight: 0.3,
    async run(t) {
      const status = await mc.ping({ host: t.env.host, port: t.env.port, closeTimeout: 5000 });
      t.equal("version name", status.version?.name, VERSION());
      t.equal("protocol number", status.version?.protocol, PROTOCOL());
      t.check("player counts are numbers", Number.isInteger(status.players?.max) && Number.isInteger(status.players?.online), status.players);
      t.check("description is a text component", status.description !== undefined, status.description);
      t.check("ping is echoed", typeof status.latency === "number" && status.latency >= 0, status.latency);

      const bot = await t.bot("A", { arena: false, reset: false });
      const after = await mc.ping({ host: t.env.host, port: t.env.port, closeTimeout: 5000 });
      t.check("online count includes a joined player", after.players.online >= 1, after.players);
      t.check("sample lists the joined player",
        (after.players.sample || []).some(p => p.name === bot.username && p.id === offlineUuid(bot.username)), after.players.sample);
    },
  },

  "legacy-ping": {
    name: "Legacy Server List Ping",
    description: "Pre-1.7 clients' 0xFE ping gets the 0xFF kick-packet reply carrying protocol, version, MOTD and player counts.",
    weight: 0.1,
    compliance: "optional",
    async run(t) {
      const reply = await exchange(t.env, Buffer.from([0xfe, 0x01]), { raw: true, timeout: 3000 });
      t.equal("answers with packet 0xFF", reply[0], 0xff);
      const text = reply.length > 3 ? reply.subarray(3).swap16().toString("utf16le") : "";
      const fields = text.split("\u0000");
      t.equal("uses the 1.6 reply format", fields[0], "§1");
      t.equal("carries the version name", fields[2], VERSION());
      t.check("carries player counts", fields.length >= 6 && /^\d+$/.test(fields[4]) && /^\d+$/.test(fields[5]), fields);
    },
  },

  "login-offline": {
    name: "Offline-Mode Login",
    description: "Login Start to Login Success with the offline UUID (v3 of OfflinePlayer:<name>), Login Acknowledged moving to configuration.",
    weight: 0.3,
    async run(t) {
      const client = protocolClient(t.env, { username: t.env.username("Login") });
      try {
        const success = await client.wait("success", { state: "login" });
        t.check("login succeeds", !!success);
        t.equal("offline UUID", success?.uuid, offlineUuid(t.env.username("Login")));
        t.equal("username echoed", success?.username, t.env.username("Login"));
        // The configuration phase arrived in 1.20.2; before it login went straight to play.
        if (t.atLeast("1.20.2")) t.check("configuration follows", !!(await client.wait("finish_configuration", { state: "configuration" })));
        t.check("play begins with Login (play)", !!(await client.wait("login", { state: "play" })));
      } finally {
        client.close();
      }
    },
  },

  "compression": {
    name: "Packet Compression",
    description: "Set Compression with vanilla's default threshold (256) during login, then zlib-framed packets in both directions.",
    weight: 0.4,
    async run(t) {
      const client = protocolClient(t.env, { username: t.env.username("Zlib") });
      try {
        const compress = await client.wait("compress", { state: "login" });
        t.check("Set Compression is sent", !!compress);
        t.equal("threshold is 256", compress?.threshold, 256);
        const order = client.packets.map(p => p.name);
        t.check("before Login Success", order.indexOf("compress") >= 0 && order.indexOf("compress") < order.indexOf("success"), order.slice(0, 4));
        // Registries are the first large packet: in configuration from 1.20.2, inside Login (play) before.
        const registries = t.atLeast("1.20.2") ? await client.wait("registry_data", { state: "configuration" }) : await client.wait("login", { state: "play" });
        t.check("large packets decompress", !!registries);
        t.check("play state reached through compression", !!(await client.wait("login", { state: "play" })));
      } finally {
        client.close();
      }
    },
  },

  "encryption": {
    name: "Encryption",
    description: "Online-mode login: Encryption Request with a 1024-bit RSA key and 4-byte verify token, then AES/CFB8 on both directions once the client answers.",
    weight: 0.6,
    requires: ["online"],
    async run(t) {
      const client = protocolClient(t.env, { port: t.env.onlinePort, username: t.env.username("Crypt") });
      try {
        const request = await client.wait("encryption_begin", { state: "login" });
        t.check("Encryption Request is sent", !!request);
        let bits = 0;
        try {
          const key = crypto.createPublicKey({ key: request.publicKey, format: "der", type: "spki" });
          bits = key.asymmetricKeyDetails.modulusLength;
        } catch {
          bits = 0;
        }
        t.equal("RSA key is 1024 bits", bits, 1024);
        t.equal("verify token is 4 bytes", request?.verifyToken?.length, 4);
        if (t.atLeast("1.20.5")) t.check("asks the client to authenticate", request?.shouldAuthenticate === true, request?.shouldAuthenticate);
        await client.ended(15000);
        const disconnect = client.of("disconnect", "login")[0];
        const keys = disconnect ? translateKeys(normalize(disconnect.reason)) : [];
        t.check("encrypted disconnect decodes", keys.includes("multiplayer.disconnect.unverified_username"), keys);
      } finally {
        client.close();
      }
    },
  },

  "configuration-phase": {
    name: "Configuration Phase",
    description: "Known packs (minecraft:core 26.3), every synced registry, tags, feature flags and the brand channel, then Finish Configuration.",
    weight: 0.6,
    since: "1.20.2",
    async run(t) {
      const client = protocolClient(t.env, { username: t.env.username("Cfg") });
      try {
        await client.wait("finish_configuration", { state: "configuration" });
        const packs = client.of("select_known_packs")[0];
        if (t.atLeast("1.20.5")) {
          t.check("offers minecraft:core " + VERSION(),
            (packs?.packs || []).some(p => p.namespace === "minecraft" && p.id === "core" && p.version === VERSION()), packs);
        }
        const registries = new Map(client.of("registry_data").map(r => [r.id, r.entries.length]));
        const expected = registryCounts(t.version);
        for (const [id, count] of Object.entries(expected)) t.equal(`${id} has ${count} entries`, registries.get(id), count);
        if (SYNCED[t.version]) t.equal(`${SYNCED[t.version]} registries synced`, registries.size, SYNCED[t.version]);
        const tags = client.of("tags")[0];
        const tagged = new Set((tags?.tags || []).map(x => x.tagType));
        t.check("block, item, entity and fluid tags sent",
          ["minecraft:block", "minecraft:item", "minecraft:entity_type", "minecraft:fluid"].every(x => tagged.has(x)), [...tagged]);
        t.check("feature flags include minecraft:vanilla",
          (client.of("feature_flags")[0]?.features || []).includes("minecraft:vanilla"));
        t.check("brand sent on minecraft:brand", client.of("custom_payload").some(p => p.channel === "minecraft:brand"));
        const order = client.packets.filter(p => p.state === "configuration").map(p => p.name);
        t.equal("finish configuration is last", order[order.length - 1], "finish_configuration");
      } finally {
        client.close();
      }
    },
  },

  "keep-alive": {
    name: "Keep Alive",
    description: "The server sends Keep Alive about every 15 seconds and keeps a client that answers connected.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { arena: false, reset: false });
      const seen = t.capture(bot, ["keep_alive"]);
      await t.sleep(33000);
      const alive = seen.stop();
      t.check("at least two keep alives in 33 s", alive.length >= 2, alive.length);
      if (alive.length >= 2) t.near("about 15 s apart", (alive[1].at - alive[0].at) / 1000, 15, 2);
      t.check("still connected", !bot._client.ended && !bot.recorder.kicked, bot.recorder.kicked);
    },
  },

  "timeout": {
    name: "Connection Timeout",
    description: "A client that goes silent (no Keep Alive answers, nothing else) is dropped about 30 seconds later, by the read timeout or with disconnect.timeout.",
    weight: 0.2,
    timeout: 70000,
    async run(t) {
      const client = protocolClient(t.env, { username: t.env.username("Mute"), keepAlive: false });
      try {
        await client.wait("login", { state: "play" });
        const started = Date.now();
        const ended = await client.ended(50000);
        const seconds = (Date.now() - started) / 1000;
        t.check("is disconnected", !!ended);
        t.check("about 30 seconds after going silent", ended && seconds >= 25 && seconds <= 36, seconds);
        const kick = client.of("kick_disconnect")[0];
        t.check("any reason given is disconnect.timeout",
          !kick || translateKeys(normalize(kick.reason)).includes("disconnect.timeout"), kick?.reason);
      } finally {
        client.close();
      }
    },
  },

  "ping-request": {
    name: "Ping Request",
    description: "Play-state Ping Request is answered with a Pong Response carrying the same payload.",
    weight: 0.1,
    since: "1.20.2",
    async run(t) {
      const bot = await t.bot("A", { arena: false, reset: false });
      const seen = t.capture(bot, ["ping_response"]);
      const id = BigInt(Date.now());
      bot._client.write("ping_request", { id });
      const reply = await seen.wait("ping_response");
      seen.stop();
      t.check("answered", !!reply);
      t.check("same payload", reply && BigInt(reply.id) === id, reply?.id?.toString());
    },
  },

  "chunk-batching": {
    name: "Chunk Batching",
    description: "Chunks are sent between Chunk Batch Start and Finished (with the batch size), and further batches wait for the client's Chunk Batch Received.",
    weight: 0.4,
    since: "1.20.2",
    async run(t) {
      const client = protocolClient(t.env, { username: t.env.username("Batch") });
      try {
        await client.wait("chunk_batch_finished", { timeout: 15000 });
        const order = client.packets.filter(p => p.state === "play").map(p => p.name);
        const start = order.indexOf("chunk_batch_start");
        const end = order.indexOf("chunk_batch_finished");
        const inside = order.slice(start + 1, end).filter(n => n === "map_chunk").length;
        t.check("chunks are inside a batch", start >= 0 && end > start && inside > 0, { start, end });
        t.equal("batch size counts the chunks", client.of("chunk_batch_finished")[0]?.batchSize, inside);
        await t.sleep(2000);
        t.equal("waits for the client before the next batch", client.of("chunk_batch_finished").length, 1);
        client.client.write("chunk_batch_received", { chunksPerTick: 25 });
        const second = await client.wait("chunk_batch_finished", { predicate: () => client.of("chunk_batch_finished").length > 1, timeout: 5000 });
        t.check("sends the next batch once acknowledged", !!second);
      } finally {
        client.close();
      }
    },
  },

  "bundles": {
    name: "Packet Bundles",
    description: "An entity's spawn packets are grouped between Bundle Delimiters so the client applies them in one frame.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["bundle_delimiter", "spawn_entity", "entity_metadata"]);
      await t.summon("minecraft:pig", t.at(3, 0, 0), "{NoAI:1b}");
      await t.sleep(500);
      const names = seen.stop().map(e => e.name);
      const spawn = names.indexOf("spawn_entity");
      t.check("spawn is preceded by a delimiter", spawn > 0 && names.slice(0, spawn).includes("bundle_delimiter"), names.slice(0, 6));
      t.check("and closed by one", spawn >= 0 && names.slice(spawn).includes("bundle_delimiter"), names.slice(0, 6));
    },
  },

  "version-mismatch": {
    name: "Version Mismatch Handling",
    description: "A client on another protocol version is turned away during login with the vanilla outdated/incompatible message.",
    weight: 0.1,
    async run(t) {
      const older = await loginRejection(t.env, OLD_PROTOCOL(), 2);
      const keys = older ? translateKeys(older) : [];
      t.check("older client is refused", !!older);
      t.check("with multiplayer.disconnect.incompatible", keys.includes("multiplayer.disconnect.incompatible"), keys);
      t.check("naming the server's version", JSON.stringify(older || {}).includes(VERSION()), older);
    },
  },

  "transfer-intent": {
    name: "Transfer Intent",
    description: "A handshake with the transfer intent is refused while accepts-transfers is false (the default).",
    weight: 0.1,
    since: "1.20.5",
    async run(t) {
      const reason = await loginRejection(t.env, PROTOCOL(), 3);
      const keys = reason ? translateKeys(reason) : [];
      t.check("transfer is refused", !!reason);
      t.check("with multiplayer.disconnect.transfers_disabled", keys.includes("multiplayer.disconnect.transfers_disabled"), keys);
    },
  },

  "duplicate-login": {
    name: "Duplicate Login",
    description: "Logging in with a name already online disconnects the old session with duplicate_login and lets the new one in.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { arena: false, reset: false });
      const second = protocolClient(t.env, { username: bot.username });
      try {
        const joined = await second.wait("login", { state: "play" });
        await t.until(() => bot.recorder.kicked, { timeout: 3000 });
        t.check("old session is kicked", !!bot.recorder.kicked);
        t.check("with multiplayer.disconnect.duplicate_login",
          translateKeys(normalize(bot.recorder.kicked)).includes("multiplayer.disconnect.duplicate_login"), bot.recorder.kicked);
        t.check("new session plays", !!joined);
      } finally {
        second.close();
        t.bots.delete("A");
      }
    },
  },
});
