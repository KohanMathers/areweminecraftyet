const { section } = require("../../lib/define");
const { hp, target, noRegen } = require("../../lib/combat");

async function fighter(t, weapon = "minecraft:diamond_sword") {
  const bot = await t.bot("A", { gamemode: "survival" });
  if (weapon) await t.hold(bot, weapon);
  await t.sleep(1200);
  return bot;
}

async function hit(t, bot, mob) {
  await bot.lookAt(mob.position.offset(0, mob.height * 0.8, 0), true);
  bot.attack(mob);
  await t.sleep(400);
}

module.exports = section("combat", "melee", {
  "melee-damage": {
    name: "Melee damage",
    description: "A fully charged hit deals the weapon's attack damage (diamond sword 7, iron axe 9, bare hand 1).",
    weight: 0.4,
    async run(t) {
      const bot = await fighter(t);
      const a = await target(t, "md1", t.at(2, 0, 0));
      await hit(t, bot, a.mob);
      t.near("diamond sword: 7", 20 - (await hp(t, a.sel)), 7, 0.01);
      await t.hold(bot, "minecraft:iron_axe");
      await t.sleep(1300);
      const b = await target(t, "md2", t.at(2, 0, 2));
      await hit(t, bot, b.mob);
      t.near("iron axe: 9", 20 - (await hp(t, b.sel)), 9, 0.01);
      await t.cmd("/clear @s", { bot });
      await t.sleep(1000);
      const c = await target(t, "md3", t.at(2, 0, -2));
      await hit(t, bot, c.mob);
      t.near("bare hand: 1", 20 - (await hp(t, c.sel)), 1, 0.01);
    },
  },

  "attack-cooldown": {
    name: "Attack cooldown",
    description: "Hitting again before the weapon recharges deals scaled-down damage (0.2 + 0.8 x charge squared).",
    weight: 0.3,
    async run(t) {
      const bot = await fighter(t);
      const a = await target(t, "cd1", t.at(2, 0, 0));
      const b = await target(t, "cd2", t.at(2, 0, 1));
      await bot.lookAt(a.mob.position.offset(0, 1.5, 0), true);
      bot.attack(a.mob);
      await t.sleep(60);
      await bot.lookAt(b.mob.position.offset(0, 1.5, 0), true);
      bot.attack(b.mob);
      await t.sleep(500);
      t.near("a charged hit deals 7", 20 - (await hp(t, a.sel)), 7, 0.01);
      const second = 20 - (await hp(t, b.sel));
      t.check("an immediate second hit deals much less (under 3)", second > 0 && second < 3, second);
    },
  },

  "critical-hits": {
    name: "Critical hits",
    description: "Hitting while falling (not sprinting, fully charged) deals 1.5x damage and sends the critical hit animation.",
    weight: 0.3,
    async run(t) {
      const bot = await fighter(t);
      const watcher = await t.bot("B");
      const a = await target(t, "cr1", t.at(2, 0, 0));
      const seen = t.capture(watcher, ["animation"]);
      const own = t.capture(bot, ["animation"]);
      const write = bot._client.write.bind(bot._client);
      const MOVES = new Set(["position", "position_look", "look", "flying"]);
      bot._client.write = (name, data) => (MOVES.has(name) ? undefined : write(name, data));
      bot.physicsEnabled = false;
      try {
        await t.sleep(120);
        await bot.lookAt(a.mob.position.offset(0, 1.5, 0), true);
        const { x, z } = bot.entity.position;
        const base = t.center.y;
        for (const dy of [0.42, 0.75, 1.0, 1.17, 1.25, 1.25, 1.2, 1.1]) {
          write("position", { x, y: base + dy, z, flags: { onGround: false, hasHorizontalCollision: false } });
          write("tick_end", {});
          await t.sleep(55);
        }
        bot.attack(a.mob);
        await t.sleep(55);
        for (const dy of [0.9, 0.6, 0.2, 0]) {
          write("position", { x, y: base + dy, z, flags: { onGround: dy === 0, hasHorizontalCollision: false } });
          write("tick_end", {});
          await t.sleep(55);
        }
      } finally {
        bot._client.write = write;
        bot.physicsEnabled = true;
      }
      await t.sleep(300);
      t.near("a critical hit deals 10.5", 20 - (await hp(t, a.sel)), 10.5, 0.01);
      const crit = d => d.entityId === a.mob.id && d.animation === 1;
      t.check("the critical hit animation is sent (Animate 1 on the target)", !!(seen.first("animation", crit) || own.first("animation", crit)), [...seen.of("animation"), ...own.of("animation")]);
      seen.stop();
      own.stop();
    },
  },

  "sweeping": {
    name: "Sweep attack",
    description: "A charged sword hit on the ground (not sprinting) also deals 1 damage to mobs near the target and plays the sweep particle.",
    weight: 0.2,
    async run(t) {
      const bot = await fighter(t);
      const a = await target(t, "sw1", t.at(2, 0, 0));
      const b = await target(t, "sw2", t.at(2, 0, 1));
      const seen = t.capture(bot, ["world_particles"]);
      await hit(t, bot, a.mob);
      t.near("the target takes 7", 20 - (await hp(t, a.sel)), 7, 0.01);
      t.near("its neighbour takes 1", 20 - (await hp(t, b.sel)), 1, 0.01);
      t.check("the sweep particle is sent", seen.of("world_particles").length > 0);
      seen.stop();
      await t.hold(bot, "minecraft:diamond_axe");
      await t.sleep(1300);
      const c = await target(t, "sw3", t.at(2, 0, -2));
      const d = await target(t, "sw4", t.at(2, 0, -3));
      await hit(t, bot, c.mob);
      t.near("axes do not sweep", 20 - (await hp(t, d.sel)), 0, 0.01);
    },
  },

  "knockback": {
    name: "Knockback",
    description: "Hits knock the target away from the attacker; a sprinting hit knocks it further; knockback resistance reduces it.",
    weight: 0.3,
    async run(t) {
      const bot = await fighter(t);
      const push = async (tag, z, nbt) => {
        const mob = await t.summon("minecraft:husk", t.at(2, 0, z), `{Tags:["${tag}"],PersistenceRequired:1b${nbt ? "," + nbt : ""}}`);
        await t.cmd(`/attribute @e[tag=${tag},limit=1] minecraft:movement_speed base set 0`);
        await t.sleep(300);
        const start = mob.position.x;
        await bot.lookAt(mob.position.offset(0, 1.5, 0), true);
        bot.attack(mob);
        await t.sleep(800);
        return mob.position.x - start;
      };
      const normal = await push("kb1", 0);
      t.check("the target is pushed away (east)", normal > 0.3, normal);
      await t.sleep(700);
      const resisted = await push("kb2", 3, "attributes:[{id:\"minecraft:knockback_resistance\",base:1.0}]");
      t.check("full knockback resistance stops it", Math.abs(resisted) < 0.05, resisted);
    },
  },

  "invulnerability-frames": {
    name: "Invulnerability frames",
    description: "For 10 ticks after being hurt an entity only takes the amount by which new damage exceeds the last hit.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const a = await target(t, "if1", t.at(2, 0, 0));
      bot.chat(`/damage ${a.sel} 4 minecraft:generic`);
      bot.chat(`/damage ${a.sel} 4 minecraft:generic`);
      bot.chat(`/damage ${a.sel} 6 minecraft:generic`);
      await t.sleep(300);
      t.near("4, then an equal 4 ignored, then 6 adds only the 2 difference", 20 - (await hp(t, a.sel)), 6, 0.01);
      await t.sleep(700);
      await t.cmd(`/damage ${a.sel} 1 minecraft:generic`);
      await t.sleep(100);
      t.near("after the frames, damage applies in full", 20 - (await hp(t, a.sel)), 7, 0.01);
    },
  },

  "player-vs-player": {
    name: "Player versus player",
    description: "Players hurt each other with melee weapons, with the hurt animation and damage event sent to both.",
    weight: 0.2,
    async run(t) {
      const attacker = await fighter(t);
      await noRegen(t);
      const victim = await t.bot("V", { gamemode: "survival" });
      await t.tp(victim, t.at(2, 0, 0));
      await t.until(() => attacker.players[victim.username]?.entity?.position.distanceTo(attacker.entity.position) < 3, { timeout: 3000 });
      const other = attacker.players[victim.username]?.entity;
      t.check("the attacker can see the victim", !!other);
      if (!other) return;
      const seen = t.capture(victim, ["damage_event"]);
      await hit(t, attacker, other);
      t.near("the victim takes 7", 20 - victim.health, 7, 0.01);
      t.check("the victim is sent the damage event", !!seen.first("damage_event", d => d.entityId === victim.entity.id));
      seen.stop();
    },
  },

  "armor": {
    name: "Armour",
    description: "Armour points reduce damage: damage x (1 - min(20, max(armour / 5, armour - damage / (2 + toughness / 4))) / 25).",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await noRegen(t);
      const wear = async material => {
        for (const [slot, piece] of [["head", "helmet"], ["chest", "chestplate"], ["legs", "leggings"], ["feet", "boots"]]) {
          await t.cmd(`/item replace entity @s armor.${slot} with minecraft:${material}_${piece}`, { bot });
        }
        await t.sleep(300);
      };
      const take = async (amount, type = "minecraft:mob_attack") => {
        await t.cmd("/effect give @s minecraft:instant_health 1 10 true", { bot });
        await t.until(() => bot.health === 20, { timeout: 2000 });
        await t.sleep(600);
        await t.cmd(`/damage @s ${amount} ${type}`, { bot });
        await t.until(() => bot.health < 20, { timeout: 2000 });
        await t.sleep(150);
        return 20 - bot.health;
      };
      await wear("iron");
      t.near("iron (15 armour): 10 damage becomes 6", await take(10), 6, 0.05);
      await wear("diamond");
      t.near("diamond (20 armour, 8 toughness): 10 becomes 3", await take(10), 3, 0.05);
      await wear("netherite");
      t.near("netherite (20 armour, 12 toughness): 10 becomes 2.8", await take(10), 2.8, 0.05);
      t.near("armour does nothing against magic (bypasses_armor)", await take(4, "minecraft:magic"), 4, 0.05);
    },
  },

  "shield-blocking": {
    name: "Shield blocking",
    description: "A raised shield blocks melee and projectile damage from in front (after its block delay), but not from behind.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await noRegen(t);
      await t.cmd("/item replace entity @s weapon.offhand with minecraft:shield", { bot });
      await t.sleep(300);
      await bot.look(-Math.PI / 2, 0, true);
      bot.activateItem(true);
      await t.sleep(600);
      const front = await t.summon("minecraft:husk", t.at(2, 0, 0), "{NoAI:1b,Tags:[\"front\"]}");
      void front;
      await t.cmd(`/damage @s 6 minecraft:mob_attack by @e[tag=front,limit=1]`, { bot });
      await t.sleep(300);
      t.equal("damage from in front is blocked", bot.health, 20);
      await t.summon("minecraft:husk", t.at(-2, 0, 0), "{NoAI:1b,Tags:[\"behind\"]}");
      await t.sleep(700);
      await t.cmd(`/damage @s 6 minecraft:mob_attack by @e[tag=behind,limit=1]`, { bot });
      await t.sleep(300);
      t.near("damage from behind gets through", 20 - bot.health, 6, 0.05);
      bot.deactivateItem();
    },
  },

  "axe-disables-shield": {
    name: "Axes disable shields",
    description: "Hitting a blocking player with an axe disables their shield for 5 seconds (an item cooldown is sent to them).",
    weight: 0.2,
    async run(t) {
      const blocker = await t.bot("V", { gamemode: "survival" });
      const attacker = await fighter(t, "minecraft:diamond_axe");
      await t.tp(blocker, t.at(2, 0, 0));
      await t.cmd("/item replace entity @s weapon.offhand with minecraft:shield", { bot: blocker });
      await t.sleep(300);
      await blocker.lookAt(attacker.entity.position.offset(0, 1.6, 0), true);
      blocker.activateItem(true);
      await t.sleep(700);
      const cooldowns = t.capture(blocker, ["set_cooldown"]);
      const other = await t.until(() => attacker.players[blocker.username]?.entity, { timeout: 3000 });
      await hit(t, attacker, other);
      const cd = await cooldowns.wait("set_cooldown", null, 2000);
      t.check("the shield goes on cooldown", !!cd, cd);
      t.check("for 100 ticks", cd && cd.cooldownTicks === 100, cd);
      cooldowns.stop();
      blocker.deactivateItem();
    },
  },

  "totem-of-undying": {
    name: "Totem of undying",
    description: "A held totem saves its holder from death: health 1, regeneration II, absorption II and fire resistance, the totem is used up and entity event 35 is broadcast.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const watcher = await t.bot("B");
      await t.cmd("/item replace entity @s weapon.offhand with minecraft:totem_of_undying", { bot });
      await t.sleep(300);
      const seen = t.capture(watcher, ["entity_status"]);
      const effects = t.capture(bot, ["entity_effect"]);
      await t.cmd("/damage @s 100 minecraft:generic", { bot });
      await t.sleep(600);
      t.check("the holder survives", bot.health > 0 && !bot.isDead, bot.health);
      t.check("watchers see entity event 35", !!seen.first("entity_status", d => d.entityId === bot.entity.id && d.entityStatus === 35));
      const ids = effects.of("entity_effect").map(e => bot.registry.effects[e.effectId]?.name ?? e.effectId);
      t.check("regeneration, absorption and fire resistance are given", ["Regeneration", "Absorption", "FireResistance"].every(n => ids.some(i => String(i).toLowerCase().replace(/_/g, "") === n.toLowerCase())), ids);
      t.check("the totem is used up", !(await t.cmd("/execute if items entity @s weapon.offhand minecraft:totem_of_undying", { bot })).has("commands.execute.conditional.pass"));
      seen.stop();
      effects.stop();
    },
  },

  "durability": {
    name: "Durability",
    description: "Tools lose durability when used (a sword per hit, a pickaxe per block, 2 for using a tool for the wrong job) and break when they run out.",
    weight: 0.3,
    async run(t) {
      const bot = await fighter(t, null);
      const damageOf = async item => {
        for (let d = 0; d <= 5; d++) {
          if ((await t.cmd(`/execute if items entity @s weapon.mainhand ${item}[damage=${d}]`, { bot })).has("commands.execute.conditional.pass")) return d;
        }
        return null;
      };
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:iron_sword", { bot });
      await t.sleep(1300);
      const a = await target(t, "du1", t.at(2, 0, 0));
      await hit(t, bot, a.mob);
      t.equal("a sword hit costs 1", await damageOf("minecraft:iron_sword"), 1);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:iron_pickaxe", { bot });
      await t.sleep(1300);
      await hit(t, bot, a.mob);
      t.equal("hitting with a pickaxe costs 2", await damageOf("minecraft:iron_pickaxe"), 2);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:wooden_sword[damage=58]", { bot });
      await t.sleep(1300);
      const b = await target(t, "du2", t.at(2, 0, 2));
      const breaks = t.capture(bot, ["entity_status"]);
      await hit(t, bot, b.mob);
      t.check("a worn-out tool breaks", !(await t.cmd("/execute if items entity @s weapon.mainhand minecraft:wooden_sword", { bot })).has("commands.execute.conditional.pass"));
      t.check("with the item break event (entity event 47)", !!breaks.first("entity_status", d => d.entityId === bot.entity.id && d.entityStatus === 47));
      breaks.stop();
    },
  },
});

