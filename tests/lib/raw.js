const net = require("net");
const mc = require("minecraft-protocol");

const { UnreachableError, until } = require("./harness");
const versions = require("./version");

function varint(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v) byte |= 0x80;
    bytes.push(byte);
  } while (v);
  return Buffer.from(bytes);
}

function readVarint(buffer, offset = 0) {
  let value = 0;
  let shift = 0;
  let i = offset;
  for (;;) {
    if (i >= buffer.length) return null;
    const byte = buffer[i++];
    value |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) return { value, size: i - offset };
    shift += 7;
    if (shift > 35) throw new Error("varint too long");
  }
}

function string(text) {
  const bytes = Buffer.from(text, "utf8");
  return Buffer.concat([varint(bytes.length), bytes]);
}

function frame(id, ...parts) {
  const body = Buffer.concat([varint(id), ...parts]);
  return Buffer.concat([varint(body.length), body]);
}

function handshake(protocol, host, port, intent) {
  const portBytes = Buffer.alloc(2);
  portBytes.writeUInt16BE(port);
  return frame(0x00, varint(protocol), string(host), portBytes, varint(intent));
}

function loginStart(name, uuid = Buffer.alloc(16)) {
  return frame(0x00, string(name), uuid);
}

function exchange(env, payload, { timeout = 5000, raw = false } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: env.host, port: env.port });
    let buffer = Buffer.alloc(0);
    const finish = () => {
      clearTimeout(timer);
      socket.destroy();
      if (raw) return resolve(buffer);
      const packets = [];
      let offset = 0;
      for (;;) {
        const length = readVarint(buffer, offset);
        if (!length || offset + length.size + length.value > buffer.length) break;
        const start = offset + length.size;
        const id = readVarint(buffer, start);
        packets.push({ id: id.value, data: buffer.subarray(start + id.size, start + length.value) });
        offset = start + length.value;
      }
      resolve(packets);
    };
    const timer = setTimeout(finish, timeout);
    socket.on("connect", () => socket.write(payload));
    socket.on("data", chunk => {
      buffer = Buffer.concat([buffer, chunk]);
    });
    socket.on("close", finish);
    socket.on("error", e => {
      clearTimeout(timer);
      if (buffer.length) finish();
      else reject(new UnreachableError(e.message));
    });
  });
}

function readString(data, offset = 0) {
  const length = readVarint(data, offset);
  if (!length) return null;
  return data.toString("utf8", offset + length.size, offset + length.size + length.value);
}

function protocolClient(env, { username, port, keepAlive = true, version = versions.version(), ...options } = {}) {
  const client = mc.createClient({
    host: env.host,
    port: port || env.port,
    username: username || env.username("Raw"),
    auth: "offline",
    version,
    keepAlive,
    hideErrors: true,
    ...options,
  });
  const packets = [];
  client.on("packet", (data, meta) => packets.push({ name: meta.name, state: meta.state, data, at: Date.now() }));
  client.on("error", () => {});
  const endings = [];
  client.on("end", reason => endings.push(reason));
  return {
    client,
    packets,
    endings,
    of(name, state) {
      return packets.filter(p => p.name === name && (!state || p.state === state)).map(p => p.data);
    },
    wait(name, { state, timeout = 10000, predicate } = {}) {
      return until(() => packets.find(p => p.name === name && (!state || p.state === state) && (!predicate || predicate(p.data)))?.data, { timeout, interval: 25 });
    },
    ended(timeout = 10000) {
      return until(() => endings.length > 0 || client.ended, { timeout, interval: 50 });
    },
    close() {
      try {
        client.end("test finished");
      } catch {
      }
    },
  };
}

module.exports = { varint, readVarint, string, frame, handshake, loginStart, exchange, readString, protocolClient };
