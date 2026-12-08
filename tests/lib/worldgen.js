const SEED = "8675309";

function numbers(text) {
  return (String(text).replace(/[a-z_]+:[a-z0-9_/]+/g, " ").match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
}

const inDim = (dim, cmd) => `execute in minecraft:${dim} ${cmd.startsWith("run ") ? cmd : `run ${cmd}`}`;

async function load(run, dim, x1, z1, x2 = x1, z2 = z1, { timeout = 60000 } = {}) {
  await run(inDim(dim, `forceload add ${x1} ${z1} ${x2} ${z2}`));
  const deadline = Date.now() + timeout;
  for (const [x, z] of [[x1, z1], [x2, z2], [x1, z2], [x2, z1]]) {
    for (;;) {
      const reply = await run(`execute in minecraft:${dim} if loaded ${x} 0 ${z}`);
      if (/pass|Test passed/i.test(reply)) break;
      if (Date.now() > deadline) throw new Error(`chunk at ${x},${z} in ${dim} never loaded`);
      await new Promise(r => setTimeout(r, 200));
    }
  }
}

async function unload(run, dim, x1, z1, x2 = x1, z2 = z1) {
  await run(inDim(dim, `forceload remove ${x1} ${z1} ${x2} ${z2}`));
}

const passed = reply => /conditional\.pass|Test passed/i.test(reply);

const PROBES = {
  async locate(run, { dim, what, id, from = [0, 0] }) {
    const reply = await run(`execute in minecraft:${dim} positioned ${from[0]} 64 ${from[1]} run locate ${what} ${id}`);
    const n = numbers(reply);
    if (n.length < 3) return null;
    return n.length >= 4 ? [n[0], n[1], n[2]] : [n[0], n[1]];
  },

  async inStructure(run, { dim, structure, pos }) {
    await load(run, dim, pos[0] - 16, pos[2] - 16, pos[0] + 16, pos[2] + 16);
    const predicate = `{type:"minecraft:location_check",predicate:{structures:"${structure}"}}`;
    const reply = await run(`execute in minecraft:${dim} positioned ${pos.join(" ")} if predicate ${predicate}`);
    await unload(run, dim, pos[0] - 16, pos[2] - 16, pos[0] + 16, pos[2] + 16);
    return passed(reply);
  },

  async height(run, { dim, x, z, heightmap = "world_surface" }) {
    await load(run, dim, x, z);
    const tag = `wg${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
    await run(inDim(dim, `summon minecraft:marker ${x} 0 ${z} {Tags:["${tag}"]}`));
    await run(inDim(dim, `execute as @e[type=minecraft:marker,tag=${tag}] positioned ${x} 0 ${z} positioned over ${heightmap} run tp @s ~ ~ ~`));
    const reply = await run(`data get entity @e[type=minecraft:marker,tag=${tag},limit=1] Pos[1]`);
    await run(`kill @e[type=minecraft:marker,tag=${tag}]`);
    await unload(run, dim, x, z);
    const n = numbers(reply);
    return n.length ? Math.round(n[n.length - 1]) : null;
  },

  async biome(run, { dim, pos, candidates }) {
    await load(run, dim, pos[0], pos[2]);
    try {
      for (const id of candidates) {
        if (passed(await run(`execute in minecraft:${dim} if biome ${pos.join(" ")} ${id}`))) return id;
      }
      return null;
    } finally {
      await unload(run, dim, pos[0], pos[2]);
    }
  },

  async count(run, { dim, from, to, block, marker = "minecraft:barrier" }) {
    await load(run, dim, from[0], from[2], to[0], to[2]);
    const box = `${from.join(" ")} ${to.join(" ")}`;
    const reply = await run(inDim(dim, `fill ${box} ${marker} replace ${block}`));
    if (/toobig|too many/i.test(reply)) throw new Error(`count box too big: ${box}`);
    const n = /no blocks|failed/i.test(reply) ? 0 : (numbers(reply).pop() ?? 0);
    if (n) await run(inDim(dim, `fill ${box} ${block} replace ${marker}`));
    await unload(run, dim, from[0], from[2], to[0], to[2]);
    return n;
  },

  async blockAt(run, { dim, pos, candidates }) {
    await load(run, dim, pos[0], pos[2]);
    try {
      for (const id of candidates) {
        if (passed(await run(`execute in minecraft:${dim} if block ${pos.join(" ")} ${id}`))) return id;
      }
      return null;
    } finally {
      await unload(run, dim, pos[0], pos[2]);
    }
  },

};

async function probe(run, spec) {
  return PROBES[spec.kind](run, spec);
}

module.exports = { SEED, numbers, passed, load, unload, probe, PROBES };
