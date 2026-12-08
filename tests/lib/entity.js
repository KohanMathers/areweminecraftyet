const data = require("minecraft-data")(require("./harness").VERSION);
const { until } = require("./harness");

function metaIndex(entityName, key) {
  const keys = data.entitiesByName[entityName]?.metadataKeys;
  if (!keys) return -1;
  return keys.indexOf(key);
}

function meta(entity, key) {
  if (!entity?.metadata) return undefined;
  const index = metaIndex(entity.name || (entity.type === "player" ? "player" : ""), key);
  return index < 0 ? undefined : entity.metadata[index];
}

const SHARED_FLAGS = { onFire: 0x01, crouching: 0x02, sprinting: 0x08, swimming: 0x10, invisible: 0x20, glowing: 0x40, fallFlying: 0x80 };

function flag(entity, name) {
  const flags = meta(entity, "shared_flags");
  return typeof flags === "number" ? (flags & SHARED_FLAGS[name]) !== 0 : false;
}

const POSES = ["standing", "fall_flying", "sleeping", "swimming", "spin_attack", "crouching", "long_jumping", "dying", "croaking", "using_tongue", "sitting", "roaring", "sniffing", "emerging", "digging", "sliding", "shooting", "inhaling"];

function pose(entity) {
  const value = meta(entity, "pose");
  return typeof value === "number" ? POSES[value] : value;
}

function health(entity) {
  const value = meta(entity, "health");
  return typeof value === "number" ? value : null;
}

function waitMeta(entity, key, test, timeout = 3000) {
  return until(() => {
    const value = meta(entity, key);
    return value !== undefined && test(value) ? { value } : null;
  }, { timeout });
}

function waitGone(bot, entity, timeout = 5000) {
  return until(() => !bot.entities[entity.id], { timeout });
}

function flatDistance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

async function track(entity, ms) {
  const samples = [];
  const end = Date.now() + ms;
  while (Date.now() < end) {
    samples.push({ at: Date.now(), pos: entity.position.clone(), yaw: entity.yaw, pitch: entity.pitch, headYaw: entity.headYaw });
    await new Promise(r => setTimeout(r, 50));
  }
  return samples;
}

function travelled(samples) {
  let sum = 0;
  for (let i = 1; i < samples.length; i++) sum += samples[i].pos.distanceTo(samples[i - 1].pos);
  return sum;
}

module.exports = { data, meta, metaIndex, flag, pose, health, waitMeta, waitGone, flatDistance, track, travelled, SHARED_FLAGS };
