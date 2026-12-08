const { section } = require("../../lib/define");
const { flag } = require("../../lib/entity");
const { introduced } = require("../../lib/fixtures");

const SINCE = introduced().effects;

const ORDER = [
  "speed", "slowness", "haste", "mining_fatigue", "strength", "instant_health", "instant_damage", "jump_boost",
  "nausea", "regeneration", "resistance", "fire_resistance", "water_breathing", "invisibility", "blindness",
  "night_vision", "hunger", "weakness", "poison", "wither", "health_boost", "absorption", "saturation", "glowing",
  "levitation", "luck", "unluck", "slow_falling", "conduit_power", "dolphins_grace", "bad_omen",
  "hero_of_the_village", "darkness", "trial_omen", "raid_omen", "wind_charged", "weaving", "oozing", "infested",
  "breath_of_the_nautilus",
];

const lastNum = text => {
  const n = String(text).match(/-?\d+(\.\d+)?(E-?\d+)?/gi);
  return n ? Number(n[n.length - 1]) : NaN;
};

async function attr(t, bot, name) {
  return lastNum((await t.cmd(`/attribute @s minecraft:${name} get`, { bot })).text);
}

async function setRule(t, rule, value, restore) {
  await t.cmd(`/gamerule ${rule} ${value}`);
  t.onCleanup(() => t.cmd(`/gamerule ${rule} ${restore}`));
}

async function subject(t) {
  const op = await t.bot("A");
  await t.tp(op, t.at(-6, 0, 6));
  const bot = await t.bot("V", { gamemode: "survival" });
  await setRule(t, "natural_health_regeneration", "false", "true");
  await t.tp(bot, t.center);
  await t.cmd("/effect clear @s", { bot });
  await t.sleep(200);
  return bot;
}

async function hurtTo(t, bot, health) {
  await t.cmd(`/damage @s ${bot.health - health} minecraft:generic`, { bot });
  await t.until(() => bot.health <= health + 0.01, { timeout: 2000 });
  await t.sleep(600);
}

async function air(t, bot) {
  return lastNum((await t.cmd("/data get entity @s Air", { bot })).text);
}

function effect(name, description, weight, check, { amplifier = 1, seconds = 30, sync = true } = {}) {
  const id = ORDER.indexOf(name);
  if (id < 0) throw new Error(`unknown effect ${name}`);
  const title = name.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  return {
    [`effect-${name.replace(/_/g, "-")}`]: {
      name: `Effect: ${title}`,
      description,
      weight,
      ...(SINCE[name] ? { since: SINCE[name] } : {}),
      timeout: 150000,
      async run(t) {
        const bot = await subject(t);
        const packets = t.capture(bot, ["entity_effect", "remove_entity_effect"]);
        const give = (amp = amplifier, secs = seconds) => t.cmd(`/effect give @s minecraft:${name} ${secs} ${amp}`, { bot });
        if (sync) {
          await give();
          const added = await t.until(() => packets.first("entity_effect", d => d.entityId === bot.entity.id && d.effectId === id), { timeout: 2000 });
          t.check(`the player is sent the effect (id ${id}, amplifier ${amplifier})`, !!added && added.amplifier === amplifier && Math.abs(added.duration - seconds * 20) <= 20, added);
        }
        await check(t, bot, give);
        if (sync) {
          await t.cmd(`/effect clear @s minecraft:${name}`, { bot });
          const removed = await t.until(() => packets.first("remove_entity_effect", d => d.entityId === bot.entity.id && d.effectId === id), { timeout: 2000 });
          if (!["instant_health", "instant_damage", "saturation", "bad_omen", "raid_omen"].includes(name)) t.check("clearing it is sent", !!removed);
        }
        packets.stop();
      },
    },
  };
}

const attribute = (name, attr_, expected, weight, what) =>
  effect(name, `${what} (Level II: ${attr_} becomes ${expected}); removed again when it ends.`, weight, async (t, bot) => {
    t.near(`${attr_} is ${expected} at level II`, await attr(t, bot, attr_), expected, 1e-4);
  });

async function mob(t, tag, type, effectName, { amplifier = 0, pos = t.at(2, 0, 2), nbt = "" } = {}) {
  const effects = effectName ? `,active_effects:[{id:"minecraft:${effectName}",amplifier:${amplifier}b,duration:1200}]` : "";
  await t.summon(type, pos, `{Tags:["${tag}"],PersistenceRequired:1b${effects}${nbt ? "," + nbt : ""}}`);
  const sel = `@e[tag=${tag}]`;
  t.onCleanup(() => t.cmd(`/kill ${sel}`));
  return sel;
}

async function village(t) {
  await t.fill(t.at(-7, 0, -7), t.at(-3, 2, -3), "minecraft:glass");
  await t.fill(t.at(-6, 0, -6), t.at(-4, 1, -4), "minecraft:air");
  await t.setblock(t.at(-6, 0, -6), "minecraft:white_bed[facing=east,part=foot]");
  await t.setblock(t.at(-5, 0, -6), "minecraft:white_bed[facing=east,part=head]");
  await t.setblock(t.at(-4, 0, -4), "minecraft:bell[attachment=floor]");
  const sel = await mob(t, "villager_home", "minecraft:villager", null, { pos: t.at(-5, 0, -5) });
  const claimed = await t.until(async () => /minecraft:(home|meeting_point)/.test((await t.cmd(`/data get entity ${sel.replace("]", ",limit=1]")} Brain.memories`)).text), { timeout: 60000, interval: 1000 });
  t.check("a villager claims the bed or bell (making a village)", !!claimed);
  return !!claimed;
}

async function spawning(t) {
  await setRule(t, "spawn_mobs", "true", "false");
  await setRule(t, "spawn_monsters", "true", "false");
}

async function count(t, type, radius = 8) {
  const c = t.center;
  const r = await t.cmd(`/execute positioned ${c.x} ${c.y} ${c.z} if entity @e[type=minecraft:${type},distance=..${radius}]`);
  return r.has("commands.execute.conditional.pass_count") ? lastNum(r.text) : 0;
}

module.exports = section("combat", "effects", {
  ...attribute("speed", "movement_speed", 0.14, 0.2, "Speed adds 20% movement speed per level"),
  ...attribute("slowness", "movement_speed", 0.07, 0.2, "Slowness takes 15% movement speed per level"),
  ...attribute("haste", "attack_speed", 4.8, 0.2, "Haste adds 10% attack speed per level (and digs faster)"),
  ...attribute("mining_fatigue", "attack_speed", 3.2, 0.2, "Mining Fatigue takes 10% attack speed per level (and digs slower)"),
  ...attribute("strength", "attack_damage", 7, 0.2, "Strength adds 3 attack damage per level"),
  ...attribute("weakness", "attack_damage", 0, 0.2, "Weakness takes 4 attack damage per level (never below 0)"),
  ...attribute("jump_boost", "safe_fall_distance", 5, 0.2, "Jump Boost adds a block of safe fall distance per level"),
  ...attribute("luck", "luck", 2, 0.1, "Luck adds 1 luck per level"),
  ...attribute("unluck", "luck", -2, 0.1, "Bad Luck takes 1 luck per level"),

  ...effect("health_boost", "Health Boost adds 4 maximum health per level, and the client is told the new maximum.", 0.2, async (t, bot) => {
    t.near("max_health is 28 at level II", await attr(t, bot, "max_health"), 28, 1e-4);
  }),

  ...effect("absorption", "Absorption gives 4 absorption hearts per level, which take damage before health.", 0.2, async (t, bot) => {
    t.near("max_absorption is 8 at level II", await attr(t, bot, "max_absorption"), 8, 1e-4);
    t.near("and the player has 8 absorption", lastNum((await t.cmd("/data get entity @s AbsorptionAmount", { bot })).text), 8, 1e-4);
    await t.cmd("/damage @s 5 minecraft:generic", { bot });
    await t.sleep(300);
    t.near("damage comes off absorption first", bot.health, 20, 0.01);
  }),

  ...effect("instant_health", "Instant Health heals 4 << level at once.", 0.2, async (t, bot, give) => {
    await t.cmd("/effect clear @s minecraft:instant_health", { bot });
    await hurtTo(t, bot, 6);
    await give(0, 1);
    await t.sleep(300);
    t.near("level I heals 4", bot.health, 10, 0.01);
  }, { sync: false }),

  ...effect("instant_damage", "Instant Damage deals 6 << level at once (as magic).", 0.2, async (t, bot, give) => {
    await give(0, 1);
    await t.sleep(300);
    t.near("level I deals 6", 20 - bot.health, 6, 0.01);
  }, { sync: false }),

  ...effect("regeneration", "Regeneration heals 1 health every 50 >> level ticks.", 0.2, async (t, bot, give) => {
    await t.cmd("/effect clear @s minecraft:regeneration", { bot });
    await hurtTo(t, bot, 10);
    await give(1, 30);
    await t.sleep(3000);
    t.check("level II heals about 1 per 1.25 seconds", bot.health >= 11.9 && bot.health <= 13.1, bot.health);
  }),

  ...effect("resistance", "Resistance reduces incoming damage by 20% per level.", 0.2, async (t, bot) => {
    await t.cmd("/damage @s 10 minecraft:generic", { bot });
    await t.sleep(300);
    t.near("level II takes 40% off 10 damage", 20 - bot.health, 6, 0.01);
  }),

  ...effect("fire_resistance", "Fire Resistance makes fire and lava harmless.", 0.2, async (t, bot) => {
    await t.setblock(t.center, "minecraft:fire");
    await t.sleep(2500);
    t.near("standing in fire does nothing", bot.health, 20, 0.01);
  }),

  ...effect("poison", "Poison deals 1 damage every 25 >> level ticks, but never kills.", 0.2, async (t, bot) => {
    await t.cmd("/effect clear @s minecraft:poison", { bot });
    await hurtTo(t, bot, 3);
    await t.cmd("/effect give @s minecraft:poison 30 3", { bot });
    await t.sleep(3000);
    t.near("it stops at 1 health", bot.health, 1, 0.01);
    t.check("and the player is alive", bot.health > 0);
  }),

  ...effect("wither", "Wither deals 1 damage every 40 >> level ticks, and can kill.", 0.2, async (t, bot) => {
    await t.sleep(2500);
    t.check("it hurts about 1 per second", 20 - bot.health >= 1.9 && 20 - bot.health <= 3.1, bot.health);
  }),

  ...effect("hunger", "Hunger adds exhaustion every tick (0.005 per level), draining saturation then food.", 0.2, async (t, bot) => {
    await t.cmd("/effect clear @s minecraft:saturation", { bot });
    await t.cmd("/effect give @s minecraft:hunger 30 255", { bot });
    t.check("food drops", await t.until(() => bot.food < 20, { timeout: 15000 }), bot.food);
  }),

  ...effect("saturation", "Saturation restores level + 1 food and saturation every tick.", 0.2, async (t, bot, give) => {
    await t.cmd("/effect clear @s minecraft:saturation", { bot });
    await t.cmd("/effect give @s minecraft:hunger 30 255", { bot });
    await t.until(() => bot.food <= 10, { timeout: 15000 });
    await t.cmd("/effect clear @s minecraft:hunger", { bot });
    const before = bot.food;
    await give(0, 1);
    t.check("food goes back up", await t.until(() => bot.food > before, { timeout: 3000 }), { before, after: bot.food });
  }, { sync: false }),

  ...effect("water_breathing", "Water Breathing keeps a player's air full underwater.", 0.2, async (t, bot) => {
    await t.fill(t.at(0, 0, 0), t.at(0, 2, 0), "minecraft:water");
    await t.sleep(3000);
    t.equal("air stays at 300", await air(t, bot), 300);
  }),

  ...effect("conduit_power", "Conduit Power keeps air full underwater (and digs faster).", 0.2, async (t, bot) => {
    await t.fill(t.at(0, 0, 0), t.at(0, 2, 0), "minecraft:water");
    await t.sleep(3000);
    t.equal("air stays at 300", await air(t, bot), 300);
  }),

  ...effect("breath_of_the_nautilus", "Breath of the Nautilus (26.x) keeps air full underwater.", 0.1, async (t, bot) => {
    await t.fill(t.at(0, 0, 0), t.at(0, 2, 0), "minecraft:water");
    await t.sleep(3000);
    t.equal("air stays at 300", await air(t, bot), 300);
  }),

  ...effect("invisibility", "Invisibility sets the invisible flag other players see, and hides the player's locator bar waypoint.", 0.2, async (t, bot) => {
    const watcher = t.bots.get("A");
    const seen = () => watcher.players[bot.username]?.entity;
    t.check("watchers see the invisible flag", await t.until(() => seen() && flag(seen(), "invisible"), { timeout: 2000 }));
    t.near("waypoint_transmit_range is 0", await attr(t, bot, "waypoint_transmit_range"), 0, 1e-4);
  }),

  ...effect("glowing", "Glowing sets the glowing flag other players see.", 0.1, async (t, bot) => {
    const watcher = t.bots.get("A");
    const seen = () => watcher.players[bot.username]?.entity;
    t.check("watchers see the glowing flag", await t.until(() => seen() && flag(seen(), "glowing"), { timeout: 2000 }));
  }),

  ...effect("levitation", "Levitation lifts a mob 0.05 x (level + 1) blocks a tick.", 0.2, async (t) => {
    const sel = await mob(t, "lev", "minecraft:pig", "levitation", { amplifier: 4 });
    const y0 = lastNum((await t.cmd(`/data get entity ${sel.replace("]", ",limit=1]")} Pos[1]`)).text);
    await t.sleep(2000);
    const y1 = lastNum((await t.cmd(`/data get entity ${sel.replace("]", ",limit=1]")} Pos[1]`)).text);
    t.check("the pig rises", y1 - y0 > 2, { y0, y1 });
  }),

  ...effect("slow_falling", "Slow Falling caps falling speed, and the faller takes no fall damage.", 0.2, async (t) => {
    const sel = await mob(t, "slf", "minecraft:pig", "slow_falling", { pos: t.at(2, 6, 2) });
    await t.sleep(1000);
    const y = lastNum((await t.cmd(`/data get entity ${sel.replace("]", ",limit=1]")} Pos[1]`)).text);
    t.check("after a second the pig has fallen less than 4 blocks", t.center.y + 6 - y < 4, y);
    await t.until(async () => (await t.cmd(`/execute if entity ${sel.replace("]", ",nbt={OnGround:1b}]")}`)).has("commands.execute.conditional.pass"), { timeout: 10000 });
    t.near("and lands unhurt", lastNum((await t.cmd(`/data get entity ${sel.replace("]", ",limit=1]")} Health`)).text), 10, 0.01);
  }),

  ...effect("blindness", "Blindness is client-side fog; on the server it stops critical hits. Synced to the player.", 0.1, async () => {}),
  ...effect("nausea", "Nausea is a client-side screen effect, synced to the player.", 0.05, async () => {}),
  ...effect("night_vision", "Night Vision is client-side, synced to the player.", 0.05, async () => {}),
  ...effect("darkness", "Darkness (wardens, shriekers) is client-side, synced to the player.", 0.05, async () => {}),
  ...effect("dolphins_grace", "Dolphin's Grace speeds swimming (client-side for players), synced to the player.", 0.05, async () => {}),

  ...effect("bad_omen", "Bad Omen turns into Raid Omen when the player is in a village (not on Peaceful).", 0.2, async (t, bot) => {
    t.onCleanup(() => t.cmd("/effect clear @a minecraft:raid_omen"));
    const raid = ORDER.indexOf("raid_omen");
    const packets = t.capture(bot, ["entity_effect"]);
    if (!(await village(t))) return;
    t.check("it becomes Raid Omen", await t.until(() => packets.first("entity_effect", d => d.entityId === bot.entity.id && d.effectId === raid), { timeout: 5000 }));
    packets.stop();
  }, { seconds: 120 }),

  ...effect("raid_omen", "Raid Omen (what Bad Omen becomes in a village) starts a raid there when its 30 seconds run out.", 0.2, async (t, bot) => {
    t.onCleanup(async () => {
      await t.cmd("/difficulty peaceful");
      await t.cmd("/kill @e[type=#minecraft:raiders]");
      await t.cmd("/difficulty normal");
    });
    await spawning(t);
    if (!(await village(t))) return;
    const bars = t.capture(bot, ["boss_bar"]);
    await t.cmd("/effect give @s minecraft:bad_omen 60 0", { bot });
    const bar = await t.until(() => bars.events.find(e => JSON.stringify(e.data).includes("event.minecraft.raid")), { timeout: 45000, interval: 500 });
    t.check("a raid starts when Raid Omen ends (its boss bar appears)", !!bar);
    bars.stop();
  }, { sync: false }),

  ...effect("hero_of_the_village", "Hero of the Village gives villagers' trades a discount (30% + 6.25% per level of the first cost).", 0.2, async (t, bot) => {
    await t.cmd("/effect give @s minecraft:hero_of_the_village 60 0", { bot });
    await mob(t, "hero", "minecraft:villager", null, {
      nbt: 'NoAI:1b,VillagerData:{profession:"minecraft:armorer",level:2,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:emerald",count:10},sell:{id:"minecraft:diamond",count:1},maxUses:10,rewardExp:0b}]}',
    });
    const villager = await t.until(() => t.entities("villager", { bot })[0], { timeout: 3000 });
    const trades = t.capture(bot, ["trade_list"]);
    bot.activateEntity(villager).catch(() => {});
    const list = await t.until(() => trades.first("trade_list"), { timeout: 3000 });
    const offer = list?.trades?.[0];
    t.equal("the 10 emerald trade is 3 cheaper", offer?.specialPrice, -3);
    trades.stop();
    bot.closeWindow?.(bot.currentWindow);
  }, { amplifier: 0 }),

  ...effect("trial_omen", "Trial Omen turns nearby trial spawners ominous.", 0.2, async (t, bot) => {
    await spawning(t);
    const pos = t.at(3, 0, 0);
    await t.cmd(`/setblock ${pos.x} ${pos.y} ${pos.z} minecraft:trial_spawner{normal_config:"minecraft:trial_chamber/melee/zombie/normal",ominous_config:"minecraft:trial_chamber/melee/zombie/ominous"}`);
    t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zombie]"));
    t.check("the trial spawner turns ominous", await t.until(async () => (await t.cmd(`/execute if block ${pos.x} ${pos.y} ${pos.z} minecraft:trial_spawner[ominous=true]`)).has("commands.execute.conditional.pass"), { timeout: 8000 }));
  }),

  ...effect("wind_charged", "A mob dying with Wind Charged bursts like a wind charge.", 0.1, async (t, bot) => {
    const sel = await mob(t, "wnd", "minecraft:husk", "wind_charged", { nbt: "NoAI:1b" });
    const blasts = t.capture(bot, ["explosion"]);
    await t.cmd(`/kill ${sel}`);
    t.check("its death makes a wind burst (Explosion sent)", await t.until(() => blasts.first("explosion"), { timeout: 3000 }));
    blasts.stop();
  }),

  ...effect("weaving", "A mob dying with Weaving spreads cobwebs around where it died (mobs only with mob_griefing).", 0.1, async (t) => {
    await setRule(t, "mob_griefing", "true", "true");
    const sel = await mob(t, "wvg", "minecraft:husk", "weaving", { nbt: "NoAI:1b" });
    await t.cmd(`/kill ${sel}`);
    await t.sleep(1800);
    const r = await t.cmd(`/fill ${t.at(-1, -1, -1).x} ${t.center.y} ${t.at(-1, 0, -1).z} ${t.at(5, 0, 5).x} ${t.center.y + 3} ${t.at(5, 0, 5).z} minecraft:air replace minecraft:cobweb`);
    t.check("cobwebs appear", r.has("commands.fill.success") && lastNum(r.text) >= 1, r.text);
  }),

  ...effect("oozing", "A mob dying with Oozing releases two slimes.", 0.1, async (t) => {
    t.onCleanup(() => t.cmd("/kill @e[type=minecraft:slime]"));
    const sel = await mob(t, "ooz", "minecraft:husk", "oozing", { nbt: "NoAI:1b" });
    await t.cmd(`/kill ${sel}`);
    t.check("slimes appear", await t.until(async () => (await count(t, "slime", 12)) >= 2, { timeout: 3000 }));
  }),

  ...effect("infested", "A mob hurt with Infested has a 10% chance each hit of releasing silverfish.", 0.1, async (t) => {
    t.onCleanup(() => t.cmd("/kill @e[type=minecraft:silverfish]"));
    await setRule(t, "mob_griefing", "false", "true");
    for (let i = 0; i < 8; i++) await mob(t, "inf", "minecraft:husk", null, { pos: t.at(-3 + i, 0, 3), nbt: 'NoAI:1b,attributes:[{id:"minecraft:max_health",base:1000.0}],Health:1000f' });
    await t.cmd("/effect give @e[tag=inf] minecraft:infested 60 0");
    for (let round = 0; round < 10 && (await count(t, "silverfish", 15)) === 0; round++) {
      await t.cmd("/execute as @e[tag=inf] run damage @s 1 minecraft:generic");
      await t.sleep(550);
    }
    t.check("silverfish appear", (await count(t, "silverfish", 15)) >= 1);
  }),
});
