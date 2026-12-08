const { section } = require("../../lib/define");
const { meta, flag, pose, health } = require("../../lib/entity");

async function pair(t, { actorMode = "creative" } = {}) {
  const actor = await t.bot("A", { gamemode: actorMode });
  const watcher = await t.bot("B");
  const seen = await t.until(() => watcher.players[actor.username]?.entity, { timeout: 5000 });
  return { actor, watcher, seen };
}

module.exports = section("player", "visibility", {
  "player-list": {
    name: "Player List",
    description: "Player Info adds players with profile, game mode, latency and listed flag, updates them on changes, and Player Remove drops them on leaving.",
    weight: 0.3,
    async run(t) {
      const watcher = await t.bot("B");
      const infos = t.capture(watcher, ["player_info", "player_remove"]);
      const actor = await t.bot("A");
      const uuid = actor.player?.uuid;
      const added = await infos.wait("player_info", d => (d.data || []).some(p => p.uuid === uuid || p.player?.name === actor.username));
      const entry = (added?.data || []).find(p => p.uuid === uuid || p.player?.name === actor.username);
      t.check("a joining player is added", !!entry);
      t.equal("with their name", entry?.player?.name, actor.username);
      t.check("listed", entry?.listed === true || entry?.listed === 1, entry?.listed);
      t.check("with a game mode and latency", entry && entry.gamemode !== undefined && entry.latency !== undefined, entry);
      await t.cmd("/gamemode adventure @s");
      const update = await infos.wait("player_info", d => (d.data || []).some(p => p.uuid === uuid && p.gamemode === 2));
      t.check("game mode changes are sent to others", !!update);
      await t.disconnect("A");
      const removed = await infos.wait("player_remove", d => (d.players || []).includes(uuid));
      t.check("leaving removes them", !!removed);
      infos.stop();
    },
  },

  "player-tracking": {
    name: "Player Tracking",
    description: "Players in range are spawned for each other at the right position, and removed when they leave or move out of range.",
    weight: 0.4,
    async run(t) {
      const { actor, watcher, seen } = await pair(t);
      t.check("a nearby player is spawned for others", !!seen);
      t.check("at their position", seen && seen.position.distanceTo(actor.entity.position) < 0.5, seen?.position);
      const id = seen?.id;
      await t.tp(actor, t.at(4000, 0, 0));
      t.check("moving far away removes them", await t.until(() => !watcher.entities[id], { timeout: 5000 }));
      await t.tp(actor, t.at(-2, 0, 0));
      const back = await t.until(() => watcher.players[actor.username]?.entity, { timeout: 5000 });
      t.check("coming back spawns them again", back && back.position.distanceTo(actor.entity.position) < 0.5, back?.position);
      await t.disconnect("A");
      t.check("leaving the server removes them", await t.until(() => !watcher.players[actor.username]?.entity, { timeout: 5000 }));
    },
  },

  "player-movement-sync": {
    name: "Player Movement Sync",
    description: "A player's movement and head rotation are relayed to the players watching them.",
    weight: 0.4,
    async run(t) {
      const { actor, seen } = await pair(t);
      const start = seen.position.clone();
      await actor.look(Math.PI / 2, 0, true);
      actor.setControlState("forward", true);
      await t.sleep(1500);
      actor.setControlState("forward", false);
      await t.sleep(500);
      t.check("others see the player move", seen.position.distanceTo(start) > 2, { start, now: seen.position });
      t.check("to where they are", seen.position.distanceTo(actor.entity.position) < 0.3, { seen: seen.position, actual: actor.entity.position });
      await actor.look(Math.PI, -0.5, true);
      await t.sleep(500);
      const yaw = ((seen.yaw - Math.PI) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      t.check("and which way they face", Math.abs(yaw) < 0.1, seen.yaw);
      t.check("with the head rotation", seen.headYaw !== undefined && Math.abs(Math.abs(seen.headYaw) - Math.PI) < 0.1, seen.headYaw);
    },
  },

  "player-health-visibility": {
    name: "Player Health to Watchers",
    description: "A player's health (and absorption) is part of their synced entity data, so players watching them are told when it changes.",
    weight: 0.2,
    async run(t) {
      const { actor, seen } = await pair(t, { actorMode: "survival" });
      t.equal("others see full health", health(seen), 20);
      await t.cmd("/damage @s 5 minecraft:generic", { bot: actor });
      t.check("damage is seen by others", await t.until(() => health(seen) === 15, { timeout: 2000 }), health(seen));
      await t.cmd("/effect give @s minecraft:absorption 30 1 true", { bot: actor });
      t.check("absorption is seen by others", await t.until(() => meta(seen, "player_absorption") === 8, { timeout: 2000 }), meta(seen, "player_absorption"));
    },
  },

  "skin-layers": {
    name: "Skin Layers & Main Hand",
    description: "Client Information's displayed skin parts and main hand become the player's synced data, seen by others.",
    weight: 0.2,
    async run(t) {
      const { actor, seen } = await pair(t);
      const parts = { showCape: true, showJacket: false, showLeftSleeve: true, showRightSleeve: false, showLeftPants: true, showRightPants: false, showHat: true };
      actor.setSettings({ skinParts: parts, mainHand: "left" });
      const expected = 0x01 | 0x04 | 0x10 | 0x40;
      t.check("skin parts are relayed", await t.until(() => meta(seen, "player_mode_customisation") === expected, { timeout: 3000 }), meta(seen, "player_mode_customisation"));
      t.check("main hand is relayed", await t.until(() => [0, "left"].includes(meta(seen, "player_main_hand")), { timeout: 3000 }), meta(seen, "player_main_hand"));
      actor.setSettings({ skinParts: { ...parts, showJacket: true }, mainHand: "right" });
      t.check("changes are relayed", await t.until(() => meta(seen, "player_mode_customisation") === (expected | 0x02), { timeout: 3000 }));
    },
  },

  "pose-visibility": {
    name: "Crouching & Sprinting Seen by Others",
    description: "Sneaking sets the crouching pose and flag, sprinting the sprint flag, and others see both start and stop.",
    weight: 0.3,
    async run(t) {
      const { actor, seen } = await pair(t);
      actor.setControlState("sneak", true);
      t.check("crouching pose is seen", await t.until(() => pose(seen) === "crouching", { timeout: 2000 }), pose(seen));
      t.check("crouching flag is seen", flag(seen, "crouching"));
      actor.setControlState("sneak", false);
      t.check("standing up is seen", await t.until(() => pose(seen) === "standing", { timeout: 2000 }), pose(seen));
      await actor.look(0, 0, true);
      actor.setControlState("forward", true);
      actor.setControlState("sprint", true);
      t.check("sprinting is seen", await t.until(() => flag(seen, "sprinting"), { timeout: 2000 }));
      actor.setControlState("sprint", false);
      actor.setControlState("forward", false);
      t.check("stopping is seen", await t.until(() => !flag(seen, "sprinting"), { timeout: 2000 }));
    },
  },

  "equipment-visibility": {
    name: "Equipment Seen by Others",
    description: "What a player holds in either hand and wears is sent to others with Set Equipment, and updated when it changes.",
    weight: 0.3,
    async run(t) {
      const { actor, seen } = await pair(t);
      const name = slot => seen.equipment?.[slot]?.name;
      await t.hold(actor, "minecraft:diamond_sword");
      t.check("main hand item is seen", await t.until(() => name(0) === "diamond_sword", { timeout: 2000 }), name(0));
      await t.cmd("/item replace entity @s weapon.offhand with minecraft:shield", { bot: actor });
      t.check("off hand item is seen", await t.until(() => name(1) === "shield", { timeout: 2000 }), name(1));
      await t.cmd("/item replace entity @s armor.head with minecraft:iron_helmet", { bot: actor });
      await t.cmd("/item replace entity @s armor.feet with minecraft:golden_boots", { bot: actor });
      t.check("helmet is seen", await t.until(() => name(5) === "iron_helmet", { timeout: 2000 }), name(5));
      t.check("boots are seen", await t.until(() => name(2) === "golden_boots", { timeout: 2000 }), name(2));
      actor.setQuickBarSlot((actor.quickBarSlot + 1) % 9);
      t.check("switching hotbar slot updates the hand", await t.until(() => !name(0), { timeout: 2000 }), name(0));
    },
  },

  "player-animations": {
    name: "Player Animations",
    description: "Arm swings are relayed to watchers, and getting hurt sends them the damage event (with its damage type).",
    weight: 0.2,
    async run(t) {
      const { actor, watcher, seen } = await pair(t, { actorMode: "survival" });
      const packets = t.capture(watcher, ["animation", "swing_animation", "hurt_animation", "damage_event"]);
      actor.swingArm("right");
      const swing = await t.until(() => packets.events.find(e =>
        (e.name === "animation" || e.name === "swing_animation") && e.data.entityId === seen.id), { timeout: 2000 });
      t.check("swing is relayed", !!swing);
      await t.cmd("/damage @s 2 minecraft:generic", { bot: actor });
      const damage = await packets.wait("damage_event", d => d.entityId === seen.id);
      t.check("damage event is relayed", !!damage);
      packets.stop();
    },
  },
});
