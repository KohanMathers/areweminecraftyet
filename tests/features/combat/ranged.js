const { section } = require("../../lib/define");
const { mcData } = require("../../lib/version");
const { lastNumber, hp, target, noRegen } = require("../../lib/combat");
const { meta } = require("../../lib/entity");

const ench = (item, enchantments = {}) => {
  const list = Object.entries(enchantments).map(([k, v]) => `"minecraft:${k}":${v}`).join(",");
  return list ? `${item}[enchantments={${list}}]` : item;
};
const typeId = name => mcData().entitiesByName[name]?.id;

async function shooter(t, item, extra = []) {
  const op = await t.bot("A");
  await t.tp(op, t.at(-6, 0, 8));
  const bot = await t.bot("S", { gamemode: "survival" });
  await noRegen(t);
  await t.tp(bot, t.at(-4, 0, 0));
  bot.setQuickBarSlot(0);
  await t.cmd(`/item replace entity @s hotbar.0 with ${item}`, { bot });
  for (const [i, it] of extra.entries()) await t.cmd(`/item replace entity @s hotbar.${i + 1} with ${it}`, { bot });
  await t.until(() => bot.quickBarSlot === 0 && bot.heldItem, { timeout: 2000 });
  await t.sleep(300);
  return bot;
}

async function mark(t, tag, dx = 4, nbt = "", type = "minecraft:husk") {
  return target(t, tag, t.at(dx, 0, 0), `attributes:[{id:"minecraft:armor",base:0.0},{id:"minecraft:max_health",base:100.0}],Health:100f${nbt ? "," + nbt : ""}`, type);
}

async function aim(bot, mob, up = 0.6) {
  await bot.lookAt(mob.position.offset(0, mob.height * up, 0), true);
}

async function draw(t, bot, ms) {
  bot.activateItem();
  await t.sleep(ms);
  bot.deactivateItem();
}

const has = async (t, bot, test) => (await t.cmd(`/execute if items entity @s ${test}`, { bot })).has("commands.execute.conditional.pass");

async function count(t, bot, item) {
  const r = await t.cmd(`/clear @s ${item} 0`, { bot });
  return r.has("commands.clear.test.single") || r.has("commands.clear.test.multiple") ? lastNumber(r.text) : 0;
}

async function fallAndStrike(t, bot, height, strike) {
  const write = bot._client.write.bind(bot._client);
  const MOVES = new Set(["position", "position_look", "look", "flying"]);
  const { x, z } = bot.entity.position;
  const base = t.center.y;
  bot._client.write = (name, d) => (MOVES.has(name) ? undefined : write(name, d));
  bot.physicsEnabled = false;
  try {
    await t.cmd(`/tp @s ${x} ${base + height} ${z}`, { bot });
    await t.until(() => Math.abs(bot.entity.position.y - (base + height)) < 0.01, { timeout: 3000 });
    await t.sleep(400);
    let y = base + height;
    for (let i = 0; i < 8; i++) {
      write("position", { x, y, z, flags: { onGround: false, hasHorizontalCollision: false } });
      write("tick_end", {});
      await t.sleep(50);
    }
    let v = 0;
    let struck = false;
    while (y > base) {
      v = (v - 0.08) * 0.98;
      y = Math.max(base, y + v);
      if (!struck && y - base < 1.2) {
        await strike();
        struck = true;
      }
      write("position", { x, y, z, flags: { onGround: y === base, hasHorizontalCollision: false } });
      write("tick_end", {});
      await t.sleep(50);
    }
    for (let i = 0; i < 3; i++) {
      write("position", { x, y: base, z, flags: { onGround: true, hasHorizontalCollision: false } });
      write("tick_end", {});
      await t.sleep(50);
    }
  } finally {
    bot._client.write = write;
    bot.physicsEnabled = true;
  }
}

async function pool(t) {
  await t.fill(t.at(-1, -5, -4), t.at(7, -1, 4), "minecraft:stone");
  await t.fill(t.at(0, -4, -3), t.at(6, -1, 3), "minecraft:water");
}

async function fish(t, bot, timeout) {
  await bot.lookAt(t.at(3, -1, 0).offset(0.5, 0.5, 0.5), true);
  const hooks = t.capture(bot, ["spawn_entity", "entity_metadata"]);
  bot.activateItem();
  const hook = await t.until(() => hooks.first("spawn_entity", d => d.type === typeId("fishing_bobber")), { timeout: 3000 });
  if (!hook) return { hook: null };
  const bitingIndex = mcData().entitiesByName.fishing_bobber.metadataKeys.indexOf("biting");
  const bite = await t.until(() => hooks.first("entity_metadata", d => d.entityId === hook.entityId && d.metadata.some(m => m.key === bitingIndex && m.value === true)), { timeout, interval: 50 });
  hooks.stop();
  return { hook, bite };
}

module.exports = section("combat", "ranged", {
  "bow": {
    name: "Bow",
    description: "A fully drawn bow fires an arrow (velocity 3, a critical) dealing 6 + up to 5 critical bonus, and uses up one arrow.",
    weight: 0.4,
    async run(t) {
      const bot = await shooter(t, "minecraft:bow", ["minecraft:arrow 4"]);
      const a = await mark(t, "bow1");
      const spawns = t.capture(bot, ["spawn_entity"]);
      await aim(bot, a.mob);
      await draw(t, bot, 1200);
      t.check("an arrow is fired", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("arrow")), { timeout: 2000 }));
      await t.sleep(800);
      const taken = 100 - (await hp(t, a.sel));
      t.check("it deals 6 to 11", taken >= 6 && taken <= 11, taken);
      t.equal("one arrow is used", await count(t, bot, "minecraft:arrow"), 3);
      spawns.stop();
    },
  },

  "crossbow": {
    name: "Crossbow",
    description: "Holding use for 1.25 s loads a crossbow (charged_projectiles); using it again fires the arrow and empties it.",
    weight: 0.4,
    async run(t) {
      const bot = await shooter(t, "minecraft:crossbow", ["minecraft:arrow 4"]);
      const a = await mark(t, "xb1");
      await draw(t, bot, 1500);
      await t.sleep(200);
      t.check("the crossbow is loaded", await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles]"));
      const spawns = t.capture(bot, ["spawn_entity"]);
      await aim(bot, a.mob);
      bot.activateItem();
      await t.sleep(100);
      bot.deactivateItem();
      t.check("using it fires the arrow", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("arrow")), { timeout: 2000 }));
      const hurt = async () => (await hp(t, a.sel)) < 100;
      let hit = await t.until(hurt, { timeout: 3000, interval: 200 });
      t.check("and the crossbow is empty again", !(await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles]"))
        || await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles=[]]"));
      for (let i = 0; i < 2 && !hit; i++) {
        await draw(t, bot, 1500);
        await t.sleep(200);
        await aim(bot, a.mob);
        bot.activateItem();
        await t.sleep(100);
        bot.deactivateItem();
        hit = await t.until(hurt, { timeout: 3000, interval: 200 });
      }
      t.check("which hits", hit);
      spawns.stop();
    },
  },

  "trident": {
    name: "Trident",
    description: "A trident thrown after charging (10 ticks) flies, deals 8 to what it hits, and stays in the world.",
    weight: 0.3,
    async run(t) {
      const bot = await shooter(t, "minecraft:trident");
      const a = await mark(t, "tri1");
      const spawns = t.capture(bot, ["spawn_entity"]);
      await aim(bot, a.mob);
      await draw(t, bot, 800);
      t.check("the trident is thrown", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("trident")), { timeout: 2000 }));
      await t.sleep(800);
      t.near("it deals 8", 100 - (await hp(t, a.sel)), 8, 0.01);
      t.check("and leaves the player's hand", !(await has(t, bot, "weapon.mainhand minecraft:trident")));
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:trident]");
    },
  },

  "mace": {
    name: "Mace smash attack",
    description: "A mace hit after falling over 1.5 blocks is a smash: +4 damage per block for the first 3, then +2; the attacker's fall is cancelled.",
    weight: 0.3,
    since: "1.21",
    timeout: 60000,
    async run(t) {
      const bot = await shooter(t, "minecraft:mace");
      await t.tp(bot, t.at(0, 0, 0));
      const a = await mark(t, "mace1", 1.5);
      await t.sleep(1800);
      await aim(bot, a.mob);
      await fallAndStrike(t, bot, 4, async () => bot.attack(a.mob));
      await t.sleep(500);
      const taken = 100 - (await hp(t, a.sel));
      t.check("a smash from 4 blocks deals well over the plain 6 (about 3 blocks fallen at 4 each)", taken >= 15, taken);
      t.near("and the attacker takes no fall damage", bot.health, 20, 0.01);
    },
  },

  "spear": {
    name: "Spear stab",
    description: "Spears (26.x) stab (Player Action STAB): a piercing attack that hits every entity along its reach.",
    weight: 0.3,
    since: "1.21.11",
    async run(t) {
      const bot = await shooter(t, "minecraft:iron_spear");
      await t.tp(bot, t.at(0, 0, 0));
      const near = await mark(t, "sp1", 2);
      const far = await mark(t, "sp2", 3);
      await t.sleep(1500);
      await aim(bot, near.mob, 0.7);
      bot._client.write("block_dig", { status: 8, location: { x: 0, y: 0, z: 0 }, face: 0, sequence: 0 });
      await t.sleep(500);
      t.check("the nearer target is hurt", 100 - (await hp(t, near.sel)) > 0);
      t.check("and so is the one behind it", 100 - (await hp(t, far.sel)) > 0);
    },
  },

  "thrown-items": {
    name: "Snowballs and eggs",
    description: "Snowballs and eggs hit entities for no damage (snowballs deal 3 to blazes), and break on impact.",
    weight: 0.2,
    async run(t) {
      const bot = await shooter(t, "minecraft:snowball 16", ["minecraft:egg 16"]);
      const blaze = await mark(t, "snow1", 4, "", "minecraft:blaze");
      await aim(bot, blaze.mob, 0.5);
      bot.activateItem();
      await t.sleep(900);
      t.near("a snowball deals 3 to a blaze", 100 - (await hp(t, blaze.sel)), 3, 0.01);
      await t.cmd("/kill @e[tag=snow1]");
      const husk = await mark(t, "egg1", 4);
      const hurt = t.capture(bot, ["damage_event"]);
      bot.setQuickBarSlot(1);
      await t.sleep(200);
      await aim(bot, husk.mob, 0.5);
      bot.activateItem();
      t.check("an egg hits (the target flinches)", await t.until(() => hurt.first("damage_event", d => d.entityId === husk.mob.id), { timeout: 2000 }));
      t.near("for no damage", 100 - (await hp(t, husk.sel)), 0, 0.01);
      hurt.stop();
      await t.cmd("/kill @e[type=minecraft:chicken]");
    },
  },

  "wind-charge": {
    name: "Wind charge",
    description: "A thrown wind charge bursts on impact (an Explosion with knockback that breaks no blocks).",
    weight: 0.2,
    since: "1.21",
    async run(t) {
      const bot = await shooter(t, "minecraft:wind_charge 4");
      const blasts = t.capture(bot, ["explosion"]);
      await bot.look(-Math.PI / 2, -0.6, true);
      bot.activateItem();
      const blast = await t.until(() => blasts.first("explosion"), { timeout: 3000 });
      t.check("it bursts", !!blast);
      t.check("leaving the floor intact", await t.isBlock(t.at(-2, -1, 0), "minecraft:stone"));
      blasts.stop();
    },
  },

  "fishing-rod-pull": {
    name: "Fishing rod pulls entities",
    description: "A bobber hooks the entity it hits; reeling in pulls the entity toward the player.",
    weight: 0.2,
    async run(t) {
      const bot = await shooter(t, "minecraft:fishing_rod");
      await t.tp(bot, t.at(-1, 0, 0));
      const mob = await t.summon("minecraft:husk", t.at(3, 0, 0), '{Tags:["fr1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fr1]"));
      await t.cmd("/attribute @e[tag=fr1,limit=1] minecraft:movement_speed base set 0");
      await aim(bot, mob, 0.5);
      bot.activateItem();
      const hookedIndex = mcData().entitiesByName.fishing_bobber.metadataKeys.indexOf("hooked_entity");
      const hooked = await t.until(() => Object.values(bot.entities).find(e => e.name === "fishing_bobber" && e.metadata?.[hookedIndex]), { timeout: 3000 });
      t.check("the bobber hooks the husk", !!hooked);
      const before = mob.position.x;
      bot.activateItem();
      await t.sleep(800);
      t.check("reeling in pulls it closer", mob.position.x < before - 0.3, { before, after: mob.position.x });
    },
  },

  "enchant-power": {
    name: "Enchantment: Power",
    description: "Power adds 1 + 0.5 per level above the first to an arrow's base damage (level V: 2 becomes 5, so 15 at full draw before the critical bonus).",
    weight: 0.2,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:bow", { power: 5 }), ["minecraft:arrow 4"]);
      const a = await mark(t, "pow1");
      await aim(bot, a.mob);
      await draw(t, bot, 1200);
      await t.sleep(900);
      const taken = 100 - (await hp(t, a.sel));
      t.check("a full-draw Power V arrow deals 15 to 24", taken >= 15 && taken <= 24, taken);
    },
  },

  "enchant-punch": {
    name: "Enchantment: Punch",
    description: "Punch adds a level of knockback per level to arrows.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:bow", { punch: 2 }), ["minecraft:arrow 4"]);
      const mob = await t.summon("minecraft:husk", t.at(3, 0, 0), '{Tags:["pun1"],PersistenceRequired:1b,attributes:[{id:"minecraft:max_health",base:100.0}],Health:100f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pun1]"));
      await t.cmd("/attribute @e[tag=pun1,limit=1] minecraft:movement_speed base set 0");
      await t.sleep(300);
      const before = mob.position.x;
      await aim(bot, mob);
      await draw(t, bot, 1200);
      await t.sleep(1200);
      t.check("the target is knocked well back", mob.position.x - before > 1.5, { before, after: mob.position.x });
    },
  },

  "enchant-flame": {
    name: "Enchantment: Flame",
    description: "Flame arrows are on fire and set what they hit alight.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:bow", { flame: 1 }), ["minecraft:arrow 4"]);
      const a = await mark(t, "fla1");
      await aim(bot, a.mob);
      await draw(t, bot, 1200);
      await t.sleep(800);
      t.check("the target burns", lastNumber((await t.cmd(`/data get entity ${a.sel} Fire`)).text) > 0);
    },
  },

  "enchant-infinity": {
    name: "Enchantment: Infinity",
    description: "A bow with Infinity fires without using up the arrow (which cannot be picked up).",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:bow", { infinity: 1 }), ["minecraft:arrow 1"]);
      const spawns = t.capture(bot, ["spawn_entity"]);
      await bot.look(-Math.PI / 2, 0, true);
      await draw(t, bot, 1200);
      t.check("an arrow is fired", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("arrow")), { timeout: 2000 }));
      t.equal("the arrow is still in the inventory", await count(t, bot, "minecraft:arrow"), 1);
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:arrow]");
    },
  },

  "enchant-quick-charge": {
    name: "Enchantment: Quick Charge",
    description: "Quick Charge cuts a crossbow's 1.25 s loading time by 0.25 s per level.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:crossbow", { quick_charge: 3 }), ["minecraft:arrow 4"]);
      await draw(t, bot, 700);
      await t.sleep(200);
      t.check("Quick Charge III loads in 0.7 s", await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles]"));
      await t.cmd("/item replace entity @s hotbar.0 with minecraft:crossbow", { bot });
      await t.sleep(300);
      await draw(t, bot, 700);
      await t.sleep(200);
      t.check("a plain crossbow does not", !(await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles]"))
        || await has(t, bot, "weapon.mainhand minecraft:crossbow[charged_projectiles=[]]"));
    },
  },

  "enchant-multishot": {
    name: "Enchantment: Multishot",
    description: "A Multishot crossbow fires three arrows for one.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:crossbow", { multishot: 1 }), ["minecraft:arrow 4"]);
      await draw(t, bot, 1500);
      await t.sleep(200);
      const spawns = t.capture(bot, ["spawn_entity"]);
      await bot.look(-Math.PI / 2, 0, true);
      bot.activateItem();
      await t.sleep(100);
      bot.deactivateItem();
      await t.sleep(800);
      t.equal("three arrows fly", spawns.of("spawn_entity").filter(d => d.type === typeId("arrow")).length, 3);
      t.equal("for one arrow used", await count(t, bot, "minecraft:arrow"), 3);
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:arrow]");
    },
  },

  "enchant-piercing": {
    name: "Enchantment: Piercing",
    description: "Piercing crossbow arrows pass through one more entity per level.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:crossbow", { piercing: 4 }), ["minecraft:arrow 4"]);
      await t.tp(bot, t.at(-4, 0, 0));
      const first = await mark(t, "pie1", 0);
      const second = await mark(t, "pie2", 3);
      await draw(t, bot, 1500);
      await t.sleep(200);
      await aim(bot, first.mob);
      bot.activateItem();
      await t.sleep(100);
      bot.deactivateItem();
      await t.sleep(1000);
      t.check("the first target is hit", 100 - (await hp(t, first.sel)) > 0);
      t.check("and the arrow goes on to hit the second", 100 - (await hp(t, second.sel)) > 0);
    },
  },

  "enchant-loyalty": {
    name: "Enchantment: Loyalty",
    description: "A thrown Loyalty trident flies back to its thrower after hitting something.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:trident", { loyalty: 3 }));
      const a = await mark(t, "loy1");
      const spawns = t.capture(bot, ["spawn_entity"]);
      await aim(bot, a.mob);
      await draw(t, bot, 800);
      t.check("it is thrown", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("trident")), { timeout: 2000 }));
      spawns.stop();
      t.check("and comes back", await t.until(() => has(t, bot, "container.* minecraft:trident").then(x => x || has(t, bot, "weapon.mainhand minecraft:trident")), { timeout: 8000, interval: 300 }));
    },
  },

  "enchant-riptide": {
    name: "Enchantment: Riptide",
    description: "A Riptide trident used in water launches the player into a spin attack (other players see the spin flag) instead of being thrown.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:trident", { riptide: 3 }));
      const watcher = t.bots.get("A");
      await t.fill(t.at(-5, 0, -1), t.at(-3, 1, 1), "minecraft:water");
      await t.sleep(500);
      const spawns = t.capture(bot, ["spawn_entity"]);
      await bot.look(-Math.PI / 2, 0.3, true);
      await draw(t, bot, 800);
      const seen = () => watcher.players[bot.username]?.entity;
      t.check("the player spins (living flag 0x04)", await t.until(() => (meta(seen(), "living_entity_flags") & 0x04) !== 0, { timeout: 2000, interval: 25 }));
      t.check("and no trident is thrown", !spawns.first("spawn_entity", d => d.type === typeId("trident")));
      spawns.stop();
    },
  },

  "enchant-channeling": {
    name: "Enchantment: Channeling",
    description: "In a thunderstorm, a Channeling trident summons lightning on the mob it hits.",
    weight: 0.15,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:trident", { channeling: 1 }));
      await t.cmd("/weather thunder");
      t.onCleanup(() => t.cmd("/weather clear"));
      await t.sleep(5500);
      const a = await mark(t, "chn1", 4, 'active_effects:[{id:"minecraft:fire_resistance",duration:2000}]');
      const spawns = t.capture(bot, ["spawn_entity"]);
      await aim(bot, a.mob);
      await draw(t, bot, 800);
      t.check("lightning strikes", await t.until(() => spawns.first("spawn_entity", d => d.type === typeId("lightning_bolt")), { timeout: 3000 }));
      spawns.stop();
      await t.cmd("/kill @e[type=minecraft:trident]");
    },
  },

  "enchant-density": {
    name: "Enchantment: Density",
    description: "Density adds 0.5 per level to a mace smash for each block fallen.",
    weight: 0.15,
    since: "1.21",
    timeout: 60000,
    async run(t) {
      const smash = async (item, tag) => {
        const bot = await shooter(t, item);
        await t.tp(bot, t.at(0, 0, 0));
        const a = await mark(t, tag, 1.5);
        await t.sleep(1800);
        await aim(bot, a.mob);
        await fallAndStrike(t, bot, 4, async () => bot.attack(a.mob));
        await t.sleep(500);
        const taken = 100 - (await hp(t, a.sel));
        await t.cmd(`/kill @e[tag=${tag}]`);
        return taken;
      };
      const plain = await smash("minecraft:mace", "den0");
      const dense = await smash(ench("minecraft:mace", { density: 5 }), "den1");
      t.check("Density V adds about 2.5 per block fallen (6 to 9 over a plain smash)", dense - plain >= 6 && dense - plain <= 9, { plain, dense });
    },
  },

  "enchant-breach": {
    name: "Enchantment: Breach",
    description: "Breach takes 0.15 per level off the target's armour effectiveness (mace 6 against 20 armour, 68% effective: 1.92 plain, 5.52 with Breach IV).",
    weight: 0.15,
    since: "1.21",
    async run(t) {
      const bot = await shooter(t, ench("minecraft:mace", { breach: 4 }));
      await t.tp(bot, t.at(0, 0, 0));
      const a = await target(t, "bre1", t.at(1.5, 0, 0), 'attributes:[{id:"minecraft:armor",base:20.0},{id:"minecraft:max_health",base:100.0}],Health:100f');
      await t.sleep(1800);
      await aim(bot, a.mob);
      bot.attack(a.mob);
      await t.sleep(400);
      t.near("the hit deals 5.52", 100 - (await hp(t, a.sel)), 6 * (1 - (0.68 - 0.6)), 0.02);
    },
  },

  "enchant-wind-burst": {
    name: "Enchantment: Wind Burst",
    description: "A Wind Burst mace smash bursts like a wind charge, launching the attacker back up.",
    weight: 0.15,
    since: "1.21",
    timeout: 60000,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:mace", { wind_burst: 1 }));
      await t.tp(bot, t.at(0, 0, 0));
      const a = await mark(t, "wb1", 1.5);
      await t.sleep(1800);
      await aim(bot, a.mob);
      const blasts = t.capture(bot, ["explosion"]);
      await fallAndStrike(t, bot, 4, async () => bot.attack(a.mob));
      t.check("the smash bursts (Explosion with knockback for the attacker)", !!(await t.until(() => blasts.first("explosion", d => d.playerKnockback), { timeout: 1500 })), blasts.of("explosion"));
      blasts.stop();
    },
  },

  "enchant-lunge": {
    name: "Enchantment: Lunge",
    description: "Lunge (26.x spears) costs 4 exhaustion per level on each stab and throws the player forward.",
    weight: 0.15,
    since: "1.21.11",
    async run(t) {
      const bot = await shooter(t, ench("minecraft:iron_spear", { lunge: 3 }));
      await t.tp(bot, t.at(0, 0, 0));
      await t.cmd("/effect clear @s", { bot });
      const sat = async () => lastNumber((await t.cmd("/data get entity @s foodSaturationLevel", { bot })).text);
      await t.sleep(1500);
      const before = await sat();
      const motion = t.capture(bot, ["entity_velocity"]);
      await bot.look(-Math.PI / 2, 0, true);
      bot._client.write("block_dig", { status: 8, location: { x: 0, y: 0, z: 0 }, face: 0, sequence: 0 });
      await t.sleep(600);
      const after = await sat();
      t.check("the stab costs exhaustion (Lunge III: 12, 3 saturation)", before - after >= 2.9, { before, after });
      t.check("and pushes the player (motion sent)", !!motion.first("entity_velocity", d => d.entityId === bot.entity.id));
      motion.stop();
    },
  },

  "enchant-lure": {
    name: "Enchantment: Lure",
    description: "Lure cuts the wait for a bite by 5 seconds per level.",
    weight: 0.15,
    timeout: 60000,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:fishing_rod", { lure: 5 }));
      await pool(t);
      const { hook, bite } = await fish(t, bot, 12000);
      t.check("the bobber lands", !!hook);
      t.check("a fish bites within about 9 seconds (Lure V)", !!bite);
    },
  },

  "enchant-luck-of-the-sea": {
    name: "Enchantment: Luck of the Sea",
    description: "Luck of the Sea adds luck to fishing loot rolls: at level 100 open-water fishing only ever catches treasure.",
    weight: 0.15,
    timeout: 60000,
    async run(t) {
      const bot = await shooter(t, ench("minecraft:fishing_rod", { luck_of_the_sea: 100, lure: 5 }));
      await pool(t);
      const { bite } = await fish(t, bot, 12000);
      if (!bite) return t.check("a fish bites", false);
      bot.activateItem();
      const TREASURE = ["bow", "enchanted_book", "fishing_rod", "name_tag", "nautilus_shell", "saddle"];
      const caught = await t.until(async () => {
        for (const item of TREASURE) {
          const n = await count(t, bot, `minecraft:${item}`);
          if (n > (item === "fishing_rod" ? 1 : 0)) return item;
        }
        return null;
      }, { timeout: 4000, interval: 300 });
      t.check("the catch is treasure", !!caught, caught);
    },
  },
});
