const net = require("net");

const AUTH = 3;
const EXEC = 2;
const AUTH_RESPONSE = 2;

function encode(id, type, body) {
  const payload = Buffer.from(body, "utf8");
  const packet = Buffer.alloc(14 + payload.length);
  packet.writeInt32LE(10 + payload.length, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  payload.copy(packet, 12);
  return packet;
}

class Rcon {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.waiting = new Map();
    socket.on("data", chunk => this.receive(chunk));
    socket.on("error", () => this.failAll(new Error("RCON connection failed")));
    socket.on("close", () => this.failAll(new Error("RCON connection closed")));
  }

  static connect(host, port, password, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host, port });
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`RCON ${host}:${port} did not answer`));
      }, timeoutMs);
      socket.once("error", e => {
        clearTimeout(timer);
        reject(e);
      });
      socket.once("connect", async () => {
        const rcon = new Rcon(socket);
        try {
          const reply = await rcon.request(AUTH, password, timeoutMs);
          clearTimeout(timer);
          if (reply.id === -1) throw new Error("RCON password rejected");
          resolve(rcon);
        } catch (e) {
          clearTimeout(timer);
          socket.destroy();
          reject(e);
        }
      });
    });
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 4) {
      const length = this.buffer.readInt32LE(0);
      if (this.buffer.length < length + 4) return;
      const id = this.buffer.readInt32LE(4);
      const type = this.buffer.readInt32LE(8);
      const body = this.buffer.toString("utf8", 12, length + 2);
      this.buffer = this.buffer.subarray(length + 4);
      const key = this.waiting.has(id) ? id : this.waiting.keys().next().value;
      const pending = this.waiting.get(key);
      if (!pending) continue;
      if (pending.type === AUTH && type !== AUTH_RESPONSE) continue;
      this.waiting.delete(key);
      clearTimeout(pending.timer);
      pending.resolve({ id, type, body });
    }
  }

  failAll(error) {
    for (const pending of this.waiting.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.waiting.clear();
  }

  request(type, body, timeoutMs = 10000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`RCON request timed out: ${body}`));
      }, timeoutMs);
      this.waiting.set(id, { type, resolve, reject, timer });
      this.socket.write(encode(id, type, body));
    });
  }

  async command(text, timeoutMs) {
    const reply = await this.request(EXEC, text.replace(/^\//, ""), timeoutMs);
    return reply.body;
  }

  close() {
    this.socket.end();
    this.socket.destroy();
  }
}

module.exports = { Rcon, encode };
