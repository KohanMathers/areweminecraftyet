// Raw serverbound packets whose shape changed between the tested versions. Tests call these instead of
// writing the packet themselves, so one test covers every version.

const versions = require("./version");

function attack(bot, entityId) {
  if (versions.atLeast("26.1")) bot._client.write("attack", { entityId });
  else bot._client.write("use_entity", { target: entityId, mouse: 1, sneaking: false });
}

// Right-click an entity at a point on it (interact_at, then interact, before 26.1 folded them together).
function interactAt(bot, target, location, { hand = "main_hand", sneaking = false } = {}) {
  if (versions.atLeast("26.1")) {
    bot._client.write("use_entity", { target, hand, location, sneaking });
    return;
  }
  const handId = hand === "off_hand" ? 1 : 0;
  bot._client.write("use_entity", { target, mouse: 2, x: location.x, y: location.y, z: location.z, hand: handId, sneaking });
  bot._client.write("use_entity", { target, mouse: 0, hand: handId, sneaking });
}

// Held movement keys. Before 1.21.2 only a vehicle cared (steer_vehicle: jump bit 1, dismount bit 2),
// and until 1.21.6 sneaking was an entity_action of its own.
function input(bot, inputs = {}) {
  if (versions.atLeast("1.21.2")) {
    bot._client.write("player_input", { inputs });
    if (versions.before("1.21.6")) sneak(bot, !!inputs.shift);
    return;
  }
  const forward = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
  const sideways = (inputs.left ? 1 : 0) - (inputs.right ? 1 : 0);
  bot._client.write("player_input", { sideways, forward, jump: (inputs.jump ? 1 : 0) | (inputs.shift ? 2 : 0) });
  sneak(bot, !!inputs.shift);
}

function sneak(bot, on) {
  if (versions.atLeast("1.21.6")) return;
  bot._client.write("entity_action", { entityId: bot.entity.id, actionId: on ? 0 : 1, jumpBoost: 0 });
}

// A mount's jump charge: numbered before 1.21.6, "horse" until 26.1, "riding" after.
function ridingJump(bot, start, jumpBoost = 0) {
  let actionId;
  if (versions.before("1.21.6")) actionId = start ? 5 : 6;
  else if (versions.before("26.1")) actionId = start ? "start_horse_jump" : "stop_horse_jump";
  else actionId = start ? "start_riding_jump" : "stop_riding_jump";
  bot._client.write("entity_action", { entityId: bot.entity.id, actionId, jumpBoost });
}

// Movement with on-ground (and, from 1.21.2, horizontal collision) as flags.
function position(bot, { x, y, z, onGround = true, horizontalCollision = false }) {
  if (versions.atLeast("1.21.2")) bot._client.write("position", { x, y, z, flags: { onGround, hasHorizontalCollision: horizontalCollision } });
  else bot._client.write("position", { x, y, z, onGround });
}

module.exports = { attack, interactAt, input, sneak, ridingJump, position };
