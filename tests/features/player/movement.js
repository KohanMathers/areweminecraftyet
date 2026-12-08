const { section } = require("../../lib/define");
const { pose } = require("../../lib/entity");
const { protocolClient } = require("../../lib/raw");

async function serverPos(t, bot, target = "@s") {
  const reply = await t.cmd(`/data get entity ${target} Pos`, { bot });
  const nums = (reply.text.match(/-?\d+(?:\.\d+)?(?:E-?\d+)?(?=d)/gi) || []).map(Number);
  return nums.length >= 3 ? { x: nums[nums.length - 3], y: nums[nums.length - 2], z: nums[nums.length - 1] } : null;
}

const flags = (onGround = true) => ({ onGround, hasHorizontalCollision: false });

const MOVES = new Set(["position", "position_look", "look", "flying"]);
async function takeControl(t, bot) {
  const write = bot._client.write.bind(bot._client);
  bot._client.write = (name, data) => (MOVES.has(name) ? undefined : write(name, data));
  bot.physicsEnabled = false;
  bot.rawWrite = write;
  const release = () => {
    bot._client.write = write;
    bot.physicsEnabled = true;
    delete bot.rawWrite;
  };
  t.onCleanup(release);
  await t.sleep(120);
  return release;
}
function move(bot, x, y, z, onGround = true, endTick = true) {
  const write = bot.rawWrite || bot._client.write.bind(bot._client);
  write("position", { x, y, z, flags: flags(onGround) });
  if (endTick) write("tick_end", {});
}

async function survivor(t, suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  await t.until(() => bot.game.gameMode === "survival", { timeout: 2000 });
  return bot;
}

module.exports = section("player", "movement", {
  "movement-acceptance": {
    name: "Accepting movement",
    description: "Ordinary walking, sprinting and jumping is accepted as sent and relayed to other players.",
    weight: 0.4,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      await t.tp(bot, t.at(-6, 0, 0));
      await t.sleep(300);
      const start = await serverPos(t, bot);
      bot.setControlState("forward", true);
      bot.setControlState("sprint", true);
      await bot.look(-Math.PI / 2, 0, true);
      await t.sleep(1200);
      bot.clearControlStates();
      await t.sleep(300);
      const end = await serverPos(t, bot);
      const moved = start && end ? end.x - start.x : 0;
      t.check("the server accepts the walk (eastward)", moved > 3, { start, end });
      t.near("the server agrees with the client", end?.x, bot.entity.position.x, 0.1);
      const seen = watcher.players[bot.username]?.entity?.position;
      t.near("other players see the new position", seen?.x, bot.entity.position.x, 0.5);
      bot.setControlState("jump", true);
      const rose = await t.until(async () => {
        const p = await serverPos(t, bot);
        return p && p.y > t.center.y + 0.5;
      }, { timeout: 2000, interval: 100 });
      bot.clearControlStates();
      t.check("jumps are accepted", !!rose);
    },
  },

  "moved-too-quickly": {
    name: "Moved too quickly",
    description: "A survival player moving more than 10 blocks further than their velocity allows is teleported back (player_movement_check).",
    weight: 0.4,
    async run(t) {
      const bot = await survivor(t);
      await t.tp(bot, t.center);
      await t.sleep(400);
      await takeControl(t, bot);
      const corrections = t.capture(bot, ["position"]);
      move(bot, t.center.x + 0.5 + 14, t.center.y, t.center.z + 0.5);
      await t.sleep(600);
      t.check("the client is teleported back", corrections.of("position").length > 0);
      const at = await serverPos(t, bot);
      t.check("the server keeps the old position", at && Math.abs(at.x - (t.center.x + 0.5)) < 1, at);
      corrections.stop();
    },
  },

  "one-move-per-tick": {
    name: "One movement packet per client tick",
    description: "26.x disconnects a client that sends a second movement packet before Client Tick End (multiplayer.disconnect.invalid_player_movement).",
    weight: 0.1,
    async run(t) {
      const bot = await survivor(t, "Twice");
      await takeControl(t, bot);
      const p = bot.entity.position;
      move(bot, p.x, p.y, p.z);
      move(bot, p.x, p.y, p.z);
      await t.sleep(200);
      t.check("moves separated by Client Tick End are fine, however close", !bot.recorder.kicked && !bot._client.ended);
      move(bot, p.x, p.y, p.z, true, false);
      move(bot, p.x, p.y, p.z, true, false);
      await t.until(() => bot.recorder.kicked, { timeout: 2000 });
      t.check("two in one client tick disconnect", JSON.stringify(bot.recorder.kicked || "").includes("multiplayer.disconnect.invalid_player_movement"), bot.recorder.kicked);
      t.bots.delete("Twice");
    },
  },

  "flying-kick": {
    name: "Flying kick",
    description: "A survival player who hovers in the air without allow-flight is kicked for flying (multiplayer.disconnect.flying) after 80 ticks.",
    weight: 0.3,
    timeout: 30000,
    async run(t) {
      const bot = await survivor(t, "Fly");
      await t.tp(bot, t.at(0, 2, 0));
      await t.sleep(300);
      await takeControl(t, bot);
      const pos = { x: t.center.x + 0.5, y: t.center.y + 3.5, z: t.center.z + 0.5 };
      const started = Date.now();
      const timer = setInterval(() => {
        if (!bot._client.ended) move(bot, pos.x, pos.y, pos.z, false);
      }, 150);
      await t.until(() => bot.recorder.kicked, { timeout: 8000 });
      clearInterval(timer);
      t.check("kicked for flying", JSON.stringify(bot.recorder.kicked || "").includes("multiplayer.disconnect.flying"), bot.recorder.kicked);
      t.check("after about 4 seconds", Date.now() - started > 3500, Date.now() - started);
      t.bots.delete("Fly");
    },
  },

  "teleport-confirm": {
    name: "Teleport confirmation",
    description: "Teleports carry an id the client must confirm (26.x confirmations also carry the position): movement before confirming is ignored, moves a second later get the teleport resent with a new id, and movement is accepted once confirmed.",
    weight: 0.3,
    async run(t) {
      const op = await t.bot("A");
      const name = t.env.username("Tp");
      const raw = protocolClient(t.env, { username: name });
      t.onCleanup(() => raw.close());
      const first = await raw.wait("position", { state: "play", timeout: 15000 });
      t.check("joining sends a teleport with an id", first && Number.isInteger(first.teleportId), first);
      if (!first) return;
      const rawMove = (x, y, z) => {
        raw.client.write("position", { x, y, z, flags: flags() });
        raw.client.write("tick_end", {});
      };
      await t.sleep(150);
      rawMove(first.x + 4, first.y, first.z);
      await t.sleep(400);
      const before = await serverPos(t, op, name);
      t.check("a move before confirming is ignored", before && Math.abs(before.x - first.x) < 0.5, { before, first: [first.x, first.y, first.z] });
      let resent = null;
      for (let i = 0; i < 12 && !resent; i++) {
        await t.sleep(500);
        rawMove(first.x + 4, first.y, first.z);
        resent = await raw.wait("position", { state: "play", timeout: 100, predicate: d => d.teleportId !== first.teleportId });
      }
      t.check("an unconfirmed teleport is resent with a new id", !!resent && resent.teleportId > first.teleportId, resent?.teleportId);
      const latest = raw.of("position", "play").pop();
      raw.client.write("teleport_confirm", { teleportId: latest.teleportId, x: latest.x, y: latest.y, z: latest.z, yRot: latest.yaw ?? 0, xRot: latest.pitch ?? 0 });
      raw.client.write("tick_end", {});
      await t.sleep(150);
      rawMove(latest.x + 0.3, latest.y, latest.z);
      await t.sleep(400);
      const after = await serverPos(t, op, name);
      t.check("once confirmed, movement is accepted", after && Math.abs(after.x - (latest.x + 0.3)) < 0.05, { after, latest: latest.x });
    },
  },

  "elytra-gliding": {
    name: "Elytra gliding",
    description: "A falling player wearing an elytra starts gliding (Player Command start_fall_flying): the server sets FallFlying and others see the pose; without an elytra it is refused.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      const glide = async () => {
        const release = await takeControl(t, bot);
        await t.tp(bot, t.at(0, 15, 0));
        await t.sleep(100);
        let y = t.center.y + 15;
        const x = t.center.x + 0.5, z = t.center.z + 0.5;
        for (let i = 0; i < 5; i++) {
          y -= 0.08 * (i + 1);
          move(bot, x, y, z, false);
          await t.sleep(55);
        }
        bot.rawWrite("entity_action", { entityId: bot.entity.id, actionId: "start_fall_flying", jumpBoost: 0 });
        for (let i = 0; i < 4; i++) {
          y -= 0.3;
          move(bot, x, y, z, false);
          await t.sleep(55);
        }
        const flying = (await t.cmd("/data get entity @s FallFlying", { bot })).text.includes("1b");
        const other = watcher.players[bot.username]?.entity;
        const seen = await t.until(() => pose(other) === "fall_flying", { timeout: 1000 });
        release();
        return { flying, seen: !!seen };
      };
      const without = await glide();
      t.check("without an elytra it is refused", !without.flying, without);
      await t.cmd("/item replace entity @s armor.chest with minecraft:elytra", { bot });
      await t.sleep(300);
      const withElytra = await glide();
      t.check("with an elytra the server starts gliding", withElytra.flying, withElytra);
      t.check("and others see the pose", withElytra.seen, withElytra);
      await t.tp(bot, t.center);
    },
  },

  "swimming-pose": {
    name: "Swimming",
    description: "Sprinting under water switches to the swimming pose (shown to others), and leaving the water ends it.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      await t.fill(t.at(-6, -3, -2), t.at(6, -1, 2), "minecraft:water");
      await t.tp(bot, t.at(-5, -2, 0));
      await bot.look(-Math.PI / 2, 0.3, true);
      await t.sleep(400);
      bot.setControlState("forward", true);
      bot.setControlState("sprint", true);
      const other = await t.until(() => watcher.players[bot.username]?.entity, { timeout: 2000 });
      const swam = await t.until(() => pose(other) === "swimming", { timeout: 3000 });
      bot.clearControlStates();
      t.check("others see the swimming pose", !!swam, pose(other));
      await t.tp(bot, t.center);
      t.check("leaving the water stands them up", await t.until(() => pose(other) === "standing" || pose(other) === undefined, { timeout: 3000 }));
      await t.fill(t.at(-6, -3, -2), t.at(6, -1, 2), "minecraft:stone");
    },
  },

  "riding-input": {
    name: "Vehicle input",
    description: "Riders' Player Input is applied: sneaking dismounts, and a boat follows the client's Move Vehicle packets.",
    weight: 0.2,
    async run(t) {
      const bot = await survivor(t);
      const boat = await t.summon("minecraft:oak_boat", t.at(2, 0, 0));
      await t.cmd("/ride @s mount @e[type=minecraft:oak_boat,limit=1,sort=nearest]", { bot });
      t.check("mounted", await t.until(() => bot.vehicle, { timeout: 2000 }));
      const start = boat.position.clone();
      for (let i = 1; i <= 10; i++) {
        bot._client.write("vehicle_move", { x: start.x + i * 0.2, y: start.y, z: start.z, yaw: -90, pitch: 0, onGround: false });
        await t.sleep(50);
      }
      await t.sleep(300);
      const pos = await t.cmd("/data get entity @e[type=minecraft:oak_boat,limit=1,sort=nearest] Pos[0]");
      const x = Number((pos.text.match(/-?\d+(?:\.\d+)?(?=d)/) || [])[0]);
      t.check("the boat moves where the rider steers it", x - start.x > 1.5, { start: start.x, now: x });
      const passengers = t.capture(bot, ["set_passengers"]);
      bot._client.write("player_input", { inputs: { shift: true } });
      await t.sleep(100);
      bot._client.write("player_input", { inputs: {} });
      t.check("sneaking dismounts", !!(await passengers.wait("set_passengers", d => d.entityId === boat.id && !d.passengers.includes(bot.entity.id), 2000)));
      passengers.stop();
    },
  },
});
