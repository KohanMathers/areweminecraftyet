const { section } = require("../../lib/define");
const { mcData, meta } = require("../../lib/entity");
const { translateKeys, normalize } = require("../../lib/chat");

const effectId = name => Object.values(mcData().effects).find(e => e.name.toLowerCase() === name.replace(/_/g, "").toLowerCase())?.id;

async function survivor(t, suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  await t.until(() => bot.game.gameMode === "survival", { timeout: 2000 });
  await t.until(() => bot.health === 20 && bot.food === 20, { timeout: 2000 });
  return bot;
}

async function starve(t, bot) {
  await t.cmd("/effect give @s minecraft:hunger 30 255 true");
  const empty = await t.until(() => bot.food === 0, { timeout: 15000 });
  await t.cmd("/effect clear @s minecraft:hunger");
  return !!empty;
}

function attribute(bot, name) {
  const attrs = bot.entity.attributes || {};
  return attrs[`minecraft:${name}`] || attrs[name] || attrs[`generic.${name}`] || null;
}

module.exports = section("player", "state", {
  "health-sync": {
    name: "Health Sync",
    description: "Set Health tells the player their health, food and saturation whenever they change: damage, healing and joining.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      t.equal("joins with 20 health", bot.health, 20);
      t.equal("joins with 20 food", bot.food, 20);
      await t.cmd("/damage @s 4 minecraft:generic");
      t.check("damage lowers health to 16", await t.until(() => bot.health === 16, { timeout: 2000 }), bot.health);
      await t.cmd("/effect give @s minecraft:instant_health 1 0 true");
      t.check("healing raises it back to 20", await t.until(() => bot.health === 20, { timeout: 2000 }), bot.health);
    },
  },

  "natural-regeneration": {
    name: "Natural Regeneration",
    description: "With full food a player with saturation heals every 10 ticks by min(saturation, 6)/6, paying for it from saturation (FoodData.tick).",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      const heals = t.capture(bot, ["update_health"]);
      await t.cmd("/damage @s 6 minecraft:generic");
      await t.until(() => bot.health === 14, { timeout: 2000 });
      const saturation = bot.foodSaturation;
      t.check("starts healing within a second", await t.until(() => bot.health > 14, { timeout: 1500 }), bot.health);
      await t.sleep(2500);
      const rises = heals.stop().filter((e, i, all) => i > 0 && e.data.health > all[i - 1].data.health);
      const gaps = rises.slice(1).map((e, i) => (e.at - rises[i].at) / 1000).sort((a, b) => a - b);
      const median = gaps[Math.floor(gaps.length / 2)];
      t.check("heals several times", rises.length >= 3, rises.length);
      t.near("every 10 ticks", median, 0.5, 0.15);
      const step = rises.length ? rises[0].data.health - 14 : 0;
      t.near("by min(saturation, 6) / 6 each time", step, Math.min(saturation, 6) / 6, 0.05);
      t.check("saturation pays for it", bot.foodSaturation < saturation, { before: saturation, after: bot.foodSaturation });
    },
  },

  "hunger-exhaustion": {
    name: "Hunger & Exhaustion",
    description: "Exhaustion drains saturation first and then food; the Hunger effect adds exhaustion every tick.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.cmd("/effect give @s minecraft:hunger 20 60 true");
      const started = Date.now();
      t.check("then food drops", await t.until(() => bot.food < 20, { timeout: 15000 }), bot.food);
      t.check("saturation was used first (food held for over a second)", (Date.now() - started) / 1000 > 1, (Date.now() - started) / 1000);
      t.check("saturation is empty once food drops", bot.foodSaturation === 0, bot.foodSaturation);
      await t.cmd("/effect clear @s minecraft:hunger");
      const food = bot.food;
      await t.sleep(1500);
      t.check("stops when the effect is cleared", bot.food >= food - 1, { before: food, after: bot.food });
    },
  },

  "starvation": {
    name: "Starvation",
    description: "At zero food a player takes a point of starvation damage every 80 ticks while above 1 health on Normal.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await survivor(t);
      t.check("food runs out", await starve(t, bot), bot.food);
      await t.cmd("/damage @s 16 minecraft:generic");
      await t.until(() => bot.health === 4, { timeout: 2000 });
      const started = Date.now();
      t.check("starvation hurts", await t.until(() => bot.health < 4, { timeout: 6000 }), bot.health);
      t.check("hurts while above 1 health", await t.until(() => bot.health <= 1, { timeout: 14000 }), bot.health);
      t.near("one point every 4 s", (Date.now() - started) / 1000, 12, 4.5);
      const floor = bot.health;
      await t.sleep(5000);
      t.check("then stops, still alive, on Normal", bot.health === floor && bot.health > 0, { floor, now: bot.health });
    },
  },

  "eating": {
    name: "Eating",
    description: "Using food takes 32 ticks and then restores its nutrition and saturation (bread: 5 food, saturation 6 capped at the food level), using up one item.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await starve(t, bot);
      await t.hold(bot, "minecraft:bread", 3);
      const started = Date.now();
      bot.activateItem();
      const fed = await t.until(() => bot.food > 0, { timeout: 4000 });
      const seconds = (Date.now() - started) / 1000;
      bot.deactivateItem();
      t.check("food is eaten", !!fed);
      t.near("after 32 ticks", seconds, 1.6, 0.4);
      t.equal("restores 5 food", bot.food, 5);
      t.near("and saturation up to the food level", bot.foodSaturation, 5, 0.01);
      t.check("uses one bread", await t.until(() => bot.inventory.items().find(i => i.name === "bread")?.count === 2, { timeout: 2000 }));
    },
  },

  "experience": {
    name: "Experience Levels",
    description: "Experience points convert to levels with vanilla's curve (2L+7 points per level below 16) and are synced as level, total and bar progress.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      await t.cmd("/experience add @s 30 points");
      await t.until(() => bot.experience.points === 30, { timeout: 2000 });
      t.equal("30 points is level 3", bot.experience.level, 3);
      t.near("with the bar 3/13 full", bot.experience.progress, 3 / 13, 0.001);
      await t.cmd("/experience add @s 14 levels");
      await t.until(() => bot.experience.level === 17, { timeout: 2000 });
      t.equal("adding levels keeps the fraction", Math.round(bot.experience.progress * 1000) / 1000, Math.round((3 / 13) * 1000) / 1000);
      await t.cmd("/experience set @s 0 levels");
      await t.cmd("/experience set @s 0 points");
      await t.cmd("/experience add @s 352 points");
      await t.until(() => bot.experience.points === 352, { timeout: 2000 });
      t.equal("352 points is exactly level 16", bot.experience.level, 16);
      await t.cmd("/experience add @s 42 points");
      await t.until(() => bot.experience.points === 394, { timeout: 2000 });
      t.equal("42 more (5L-38 at level 16) reach level 17", bot.experience.level, 17);
    },
  },

  "death-respawn": {
    name: "Death & Respawn",
    description: "A dying player gets the death screen with its message, the death is announced, and respawning resets health, food and experience at the spawn point.",
    weight: 0.5,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B");
      const announced = t.capture(watcher, ["system_chat"]);
      const deaths = t.capture(bot, ["death_combat_event", "respawn"]);
      const world = bot.spawnPoint;
      if (world) await t.cmd(`/spawnpoint @s ${Math.floor(world.x)} ${Math.floor(world.y)} ${Math.floor(world.z)}`);
      await t.cmd("/experience add @s 5 levels");
      await t.cmd("/kill @s");
      const death = await deaths.wait("death_combat_event");
      t.check("death screen is shown", !!death);
      t.check("with the death message", death && translateKeys(normalize(death.message)).includes("death.attack.genericKill"), death?.message);
      const announcement = await announced.wait("system_chat", d => translateKeys(normalize(d.content)).includes("death.attack.genericKill"));
      t.check("death is announced to others", !!announcement);
      const respawn = await deaths.wait("respawn", null, 5000);
      t.check("respawns", !!respawn);
      t.check("with full health", await t.until(() => bot.health === 20, { timeout: 3000 }), bot.health);
      t.equal("and full food", bot.food, 20);
      t.equal("and no experience", bot.experience.level, 0);
      const spawn = bot.spawnPoint;
      t.check("near the world spawn", spawn && bot.entity.position.distanceTo(spawn) < 24, { at: bot.entity.position, spawn });
    },
  },

  "death-drops": {
    name: "Death Drops",
    description: "A player who dies drops their inventory and experience orbs worth 7 per level (up to 100) where they died.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      const watcher = await t.bot("B", { gamemode: "spectator" });
      await t.give(bot, "minecraft:diamond", 5);
      await t.cmd("/experience add @s 5 levels");
      await t.cmd("/kill @s");
      const drop = await t.until(() => t.entities("item", { bot: watcher, near: t.center, radius: 8 })[0], { timeout: 3000 });
      t.check("inventory drops as items", !!drop);
      const orbValue = () => t.entities("experience_orb", { bot: watcher, near: t.center, radius: 8 })
        .reduce((sum, orb) => sum + (meta(orb, "value") ?? 0), 0);
      const value = (await t.until(() => orbValue() >= 35 && orbValue(), { timeout: 4000 })) || orbValue();
      t.check("experience drops as orbs", value > 0);
      t.equal("orbs are worth 35 (7 x 5 levels)", value, 35);
    },
  },

  "game-modes": {
    name: "Game Mode Abilities",
    description: "Each game mode sends its abilities (invulnerable, flying, may fly, instant build) and the game mode change event.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      const expect = { survival: 0, creative: 0x0d, adventure: 0, spectator: 0x07 };
      for (const [mode, flags] of Object.entries(expect)) {
        const seen = t.capture(bot, ["abilities", "game_state_change"]);
        await t.cmd(`/gamemode ${mode} @s`);
        const abilities = await seen.wait("abilities", null, 2000);
        const change = seen.first("game_state_change", d => d.reason === 3 || d.reason === "change_game_mode");
        seen.stop();
        t.equal(`${mode} abilities`, abilities ? abilities.flags & 0x0f : null, flags);
        t.check(`${mode} is announced as a game mode change`, !!change);
      }
      await t.cmd("/gamemode creative @s");
    },
  },

  "attributes": {
    name: "Attributes",
    description: "Changed player attributes are synced (/attribute), max health caps healing, and lowering it clamps health.",
    weight: 0.3,
    async run(t) {
      const bot = await survivor(t);
      await t.cmd("/attribute @s minecraft:max_health base set 30");
      t.check("change is synced", await t.until(() => attribute(bot, "max_health")?.value === 30, { timeout: 2000 }));
      await t.cmd("/effect give @s minecraft:instant_health 1 3 true");
      t.check("healing goes up to the new maximum", await t.until(() => bot.health === 30, { timeout: 2000 }), bot.health);
      await t.cmd(t.atLeast("1.21.2") ? "/attribute @s minecraft:max_health base reset" : "/attribute @s minecraft:max_health base set 20");
      t.check("reset lowers health to the cap", await t.until(() => bot.health === 20, { timeout: 2000 }), bot.health);
    },
  },

  "effect-sync": {
    name: "Status Effect Sync",
    description: "Effects are sent with id, amplifier and duration, apply their attribute modifiers, and are removed when cleared or expired.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["entity_effect", "remove_entity_effect", "entity_update_attributes"]);
      await t.cmd("/effect give @s minecraft:speed 30 1");
      const effect = await seen.wait("entity_effect", d => d.entityId === bot.entity.id);
      t.equal("effect id", effect?.effectId, effectId("speed"));
      t.equal("amplifier", effect?.amplifier, 1);
      t.near("duration in ticks", effect?.duration, 600, 5);
      const modifier = await t.until(() =>
        attribute(bot, "movement_speed")?.modifiers?.find(m => /effect\.speed/.test(String(m.uuid || m.id || ""))), { timeout: 2000 });
      t.check("adds the speed modifier (+40%, multiply total)", modifier && Math.abs(modifier.amount - 0.4) < 1e-6 && modifier.operation === 2, modifier);
      await t.cmd("/effect clear @s minecraft:speed");
      t.check("clearing removes it", !!(await seen.wait("remove_entity_effect", d => d.effectId === effectId("speed"))));
      await t.cmd("/effect give @s minecraft:haste 1 0");
      t.check("an expired effect is removed",
        !!(await seen.wait("remove_entity_effect", d => d.effectId === effectId("haste"), 3000)));
      seen.stop();
    },
  },
});
