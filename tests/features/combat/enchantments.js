const { section } = require("../../lib/define");
const { lastNumber, hp, target, noRegen, fighter, hit } = require("../../lib/combat");
const { MODE, rawClick } = require("../../lib/play");

const enchanted = (item, enchantments) => `${item}[enchantments={${Object.entries(enchantments).map(([k, v]) => `"minecraft:${k}":${v}`).join(",")}}]`;

async function attr(t, bot, name) {
  return lastNumber((await t.cmd(`/attribute @s minecraft:${name} get`, { bot })).text);
}

async function wearer(t) {
  const op = await t.bot("A");
  await t.tp(op, t.at(-6, 0, 6));
  const bot = await t.bot("V", { gamemode: "survival" });
  await noRegen(t);
  await t.tp(bot, t.center);
  return bot;
}

async function wear(t, bot, slot, item) {
  await t.cmd(`/item replace entity @s ${slot} with ${item}`, { bot });
  await t.sleep(200);
}

async function damageTaken(t, bot, amount, type) {
  const before = bot.health;
  await t.cmd(`/damage @s ${amount} ${type}`, { bot });
  await t.sleep(400);
  return before - bot.health;
}

function meleeBonus(name, title, weapon, base, bonus, targetType, why, weight = 0.2) {
  return {
    [`enchant-${name.replace(/_/g, "-")}`]: {
      name: `Enchantment: ${title}`,
      description: `${why} (${weapon.replace("minecraft:", "")} ${base} + ${bonus}).`,
      weight,
      async run(t) {
        const bot = await fighter(t, enchanted(weapon, { [name]: name === "sharpness" ? 5 : 1 }));
        const a = await target(t, `en_${name}`, t.at(2, 0, 0), "", targetType);
        const start = await hp(t, a.sel);
        await hit(t, bot, a.mob);
        t.near(`a hit deals ${base + bonus}`, start - (await hp(t, a.sel)), base + bonus, 0.01);
      },
    },
  };
}

function attribute(name, title, level, slot, item, attribute_, expected, why, weight = 0.15) {
  return {
    [`enchant-${name.replace(/_/g, "-")}`]: {
      name: `Enchantment: ${title}`,
      description: `${why} (${title} ${level}: ${attribute_} ${expected}).`,
      weight,
      async run(t) {
        const bot = await wearer(t);
        await wear(t, bot, slot, enchanted(item, { [name]: level }));
        t.near(`${attribute_} is ${expected}`, await attr(t, bot, attribute_), expected, 1e-4);
        await wear(t, bot, slot, "minecraft:air");
        const plain = await attr(t, bot, attribute_);
        t.check(`and goes back when it is taken off (${plain})`, Math.abs(plain - expected) > 1e-4, plain);
      },
    },
  };
}

function protection(name, title, perLevel, type, extra) {
  const epf = perLevel * 4;
  const expected = 10 * (1 - Math.min(epf, 20) / 25);
  return {
    [`enchant-${name.replace(/_/g, "-")}`]: {
      name: `Enchantment: ${title}`,
      description: `${title} adds ${perLevel} protection per level against ${type.replace("minecraft:", "")} damage; each point takes 4% off (capped at 80%). Level IV: 10 becomes ${expected.toFixed(1)}.`,
      weight: 0.2,
      async run(t) {
        const bot = await wearer(t);
        await wear(t, bot, "armor.head", enchanted("minecraft:stick", { [name]: 4 }));
        t.near(`10 ${type} damage becomes ${expected.toFixed(2)}`, await damageTaken(t, bot, 10, type), expected, 0.01);
        if (extra) await extra(t, bot);
      },
    },
  };
}

async function loot(t, bot, source) {
  await t.cmd(`/loot replace entity @s hotbar.8 ${source}`, { bot });
  const id = (await t.cmd("/data get entity @s Inventory[{Slot:8b}].id", { bot })).text.match(/"(minecraft:[a-z_]+)"/)?.[1] || null;
  const count = lastNumber((await t.cmd("/data get entity @s Inventory[{Slot:8b}].count", { bot })).text);
  return { id, count: Number.isFinite(count) ? count : 0 };
}

module.exports = section("combat", "enchantments", {
  ...meleeBonus("sharpness", "Sharpness", "minecraft:diamond_sword", 7, 3, "minecraft:husk", "Sharpness adds 1 + 0.5 per level above the first to melee damage; level V adds 3", 0.3),
  ...meleeBonus("smite", "Smite", "minecraft:diamond_sword", 7, 2.5, "minecraft:husk", "Smite adds 2.5 per level against undead mobs"),
  ...meleeBonus("bane_of_arthropods", "Bane of Arthropods", "minecraft:diamond_sword", 7, 2.5, "minecraft:spider", "Bane of Arthropods adds 2.5 per level against arthropods"),
  ...meleeBonus("impaling", "Impaling", "minecraft:trident", 9, 2.5, "minecraft:axolotl", "Impaling adds 2.5 per level against aquatic mobs"),

  "enchant-knockback": {
    name: "Enchantment: Knockback",
    description: "Knockback adds a level of knockback strength per level to melee hits.",
    weight: 0.2,
    async run(t) {
      const push = async (bot, tag, z) => {
        const mob = await t.summon("minecraft:husk", t.at(2, 0, z), `{Tags:["${tag}"],PersistenceRequired:1b}`);
        t.onCleanup(() => t.cmd(`/kill @e[tag=${tag}]`));
        await t.cmd(`/attribute @e[tag=${tag},limit=1] minecraft:movement_speed base set 0`);
        await t.sleep(300);
        const start = mob.position.x;
        await t.tp(bot, t.at(0, 0, z));
        await bot.lookAt(mob.position.offset(0, 1.5, 0), true);
        bot.attack(mob);
        await t.sleep(900);
        return mob.position.x - start;
      };
      const bot = await fighter(t, "minecraft:stick");
      const plain = await push(bot, "kbp", -3);
      await t.cmd(`/item replace entity @s weapon.mainhand with ${enchanted("minecraft:stick", { knockback: 2 })}`, { bot });
      await t.sleep(1200);
      const strong = await push(bot, "kbe", 3);
      t.check("Knockback II knocks much further than a plain hit", strong > plain + 1, { plain, strong });
    },
  },

  "enchant-fire-aspect": {
    name: "Enchantment: Fire Aspect",
    description: "Fire Aspect sets the victim on fire for 4 seconds per level.",
    weight: 0.2,
    async run(t) {
      const bot = await fighter(t, enchanted("minecraft:diamond_sword", { fire_aspect: 2 }));
      const a = await target(t, "en_fire", t.at(2, 0, 0));
      await hit(t, bot, a.mob);
      const fire = lastNumber((await t.cmd(`/data get entity ${a.sel} Fire`)).text);
      t.check("the victim burns (about 160 ticks at level II)", fire > 100 && fire <= 160, fire);
    },
  },

  ...attribute("sweeping_edge", "Sweeping Edge", 3, "weapon.mainhand", "minecraft:diamond_sword", "sweeping_damage_ratio", 0.75, "Sweeping Edge sets the sweep's share of the hit to level / (level + 1)"),
  ...attribute("efficiency", "Efficiency", 5, "weapon.mainhand", "minecraft:diamond_pickaxe", "mining_efficiency", 26, "Efficiency adds level squared + 1 mining efficiency"),
  ...attribute("respiration", "Respiration", 3, "armor.head", "minecraft:stick", "oxygen_bonus", 3, "Respiration adds 1 oxygen bonus per level"),
  ...attribute("aqua_affinity", "Aqua Affinity", 1, "armor.head", "minecraft:stick", "submerged_mining_speed", 1, "Aqua Affinity multiplies underwater mining speed by 5"),
  ...attribute("depth_strider", "Depth Strider", 3, "armor.feet", "minecraft:leather_boots", "water_movement_efficiency", 1, "Depth Strider adds a third of water movement efficiency per level"),
  ...attribute("swift_sneak", "Swift Sneak", 3, "armor.legs", "minecraft:leather_leggings", "sneaking_speed", 0.75, "Swift Sneak adds 0.15 sneaking speed per level"),

  ...protection("protection", "Protection", 1, "minecraft:generic"),
  ...protection("fire_protection", "Fire Protection", 2, "minecraft:in_fire", async (t, bot) => {
    t.near("and burning time is cut by 15% per level (0.4)", await attr(t, bot, "burning_time"), 0.4, 1e-4);
  }),
  ...protection("blast_protection", "Blast Protection", 2, "minecraft:explosion", async (t, bot) => {
    t.near("and explosion knockback resistance is 0.15 per level (0.6)", await attr(t, bot, "explosion_knockback_resistance"), 0.6, 1e-4);
  }),
  ...protection("projectile_protection", "Projectile Protection", 2, "minecraft:arrow"),
  ...protection("feather_falling", "Feather Falling", 3, "minecraft:fall"),

  "enchant-thorns": {
    name: "Enchantment: Thorns",
    description: "Thorns (15% chance per level) hurts whoever hits the wearer for 1 to 5, and costs the thorns item extra durability.",
    weight: 0.2,
    async run(t) {
      const victim = await wearer(t);
      await wear(t, victim, "armor.chest", enchanted("minecraft:leather_chestplate", { thorns: 10 }));
      const attacker = await fighter(t, null, "B");
      await t.tp(attacker, t.at(-2, 0, 0));
      const other = await t.until(() => attacker.players[victim.username]?.entity, { timeout: 3000 });
      if (!other) return t.check("the attacker can see the wearer", false);
      await hit(t, attacker, other);
      await t.until(() => attacker.health < 20, { timeout: 3000 });
      await t.sleep(200);
      const taken = 20 - attacker.health;
      t.check("the attacker takes 1 to 5 thorns damage", taken >= 1 && taken <= 5, taken);
    },
  },

  "enchant-looting": {
    name: "Enchantment: Looting",
    description: "Looting raises mob drops: a cow's 1-3 beef gains up to one more per level.",
    weight: 0.2,
    async run(t) {
      const bot = await wearer(t);
      await wear(t, bot, "weapon.mainhand", enchanted("minecraft:diamond_sword", { looting: 3 }));
      await target(t, "en_loot", t.at(2, 0, 0), "", "minecraft:cow");
      let most = 0;
      for (let i = 0; i < 25 && most <= 3; i++) most = Math.max(most, (await loot(t, bot, "kill @e[tag=en_loot,limit=1]")).count);
      t.check("Looting III sometimes drops more than 3 beef", most > 3, most);
    },
  },

  "enchant-fortune": {
    name: "Enchantment: Fortune",
    description: "Fortune multiplies ore drops: diamond ore mined with Fortune III drops 1 to 4 diamonds.",
    weight: 0.2,
    async run(t) {
      const bot = await wearer(t);
      const p = t.at(3, 0, 0);
      await t.setblock(p, "minecraft:diamond_ore");
      let most = 0;
      for (let i = 0; i < 25 && most <= 1; i++) most = Math.max(most, (await loot(t, bot, `mine ${p.x} ${p.y} ${p.z} ${enchanted("minecraft:diamond_pickaxe", { fortune: 3 })}`)).count);
      t.check("Fortune III sometimes drops more than one diamond", most > 1, most);
    },
  },

  "enchant-silk-touch": {
    name: "Enchantment: Silk Touch",
    description: "Silk Touch drops the block itself: stone drops stone instead of cobblestone, and ores drop no experience.",
    weight: 0.2,
    async run(t) {
      const bot = await wearer(t);
      const p = t.at(3, 0, 0);
      await t.setblock(p, "minecraft:stone");
      const plain = await loot(t, bot, `mine ${p.x} ${p.y} ${p.z} minecraft:diamond_pickaxe`);
      t.equal("a plain pickaxe gets cobblestone", plain.id, "minecraft:cobblestone");
      const silk = await loot(t, bot, `mine ${p.x} ${p.y} ${p.z} ${enchanted("minecraft:diamond_pickaxe", { silk_touch: 1 })}`);
      t.equal("Silk Touch gets stone", silk.id, "minecraft:stone");
    },
  },

  "enchant-unbreaking": {
    name: "Enchantment: Unbreaking",
    description: "Unbreaking gives each point of tool damage a level / (level + 1) chance of being ignored.",
    weight: 0.2,
    async run(t) {
      const bot = await fighter(t, enchanted("minecraft:iron_sword", { unbreaking: 100 }));
      const a = await target(t, "en_unb", t.at(2, 0, 0), 'attributes:[{id:"minecraft:max_health",base:500.0}],Health:500f');
      for (let i = 0; i < 5; i++) {
        await hit(t, bot, a.mob);
        await t.sleep(400);
      }
      const undamaged = (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:iron_sword[damage=0]", { bot })).has("commands.execute.conditional.pass")
        || (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:iron_sword[damage=1]", { bot })).has("commands.execute.conditional.pass");
      t.check("five hits with Unbreaking C cost at most 1 durability (5 without)", undamaged);
    },
  },

  "enchant-mending": {
    name: "Enchantment: Mending",
    description: "Mending spends picked-up experience repairing the item, 2 durability per point.",
    weight: 0.2,
    async run(t) {
      const bot = await wearer(t);
      await wear(t, bot, "weapon.mainhand", `minecraft:iron_sword[damage=100,enchantments={"minecraft:mending":1}]`);
      await t.cmd(`/summon minecraft:experience_orb ${bot.entity.position.x} ${bot.entity.position.y + 0.5} ${bot.entity.position.z} {Value:10s}`);
      await t.sleep(1500);
      const repaired = !(await t.cmd("/execute if items entity @s weapon.mainhand minecraft:iron_sword[damage=100]", { bot })).has("commands.execute.conditional.pass");
      t.check("the orb repairs the sword", repaired);
      t.check("instead of all going to experience", bot.experience.points < 10, bot.experience.points);
    },
  },

  "enchant-frost-walker": {
    name: "Enchantment: Frost Walker",
    description: "Frost Walker freezes still water around a walking wearer into frosted ice (radius 2 + level).",
    weight: 0.2,
    async run(t) {
      const bot = await wearer(t);
      await t.fill(t.at(-4, -2, -4), t.at(4, -2, 4), "minecraft:stone");
      await t.fill(t.at(-4, -1, -4), t.at(4, -1, 4), "minecraft:water");
      await t.setblock(t.at(0, -1, 0), "minecraft:stone");
      await wear(t, bot, "armor.feet", enchanted("minecraft:leather_boots", { frost_walker: 2 }));
      let frozen = false;
      for (let i = 0; i < 6 && !frozen; i++) {
        await t.tp(bot, t.center.offset(i % 2 ? -0.5 : 0.5, 0, 0.5));
        frozen = await t.waitBlock(t.at(1, -1, 0), b => b?.name === "frosted_ice", 800);
      }
      t.check("the water next to them freezes", frozen);
    },
  },

  "enchant-soul-speed": {
    name: "Enchantment: Soul Speed",
    description: "Soul Speed boosts movement speed while on soul sand or soul soil, and only there.",
    weight: 0.15,
    async run(t) {
      const bot = await wearer(t);
      await wear(t, bot, "armor.feet", enchanted("minecraft:leather_boots", { soul_speed: 3 }));
      await t.fill(t.at(2, -1, -1), t.at(4, -1, 1), "minecraft:soul_soil");
      await t.tp(bot, t.at(3, 0, 0));
      await t.sleep(500);
      const on = await attr(t, bot, "movement_speed");
      t.check("on soul soil movement speed rises", on > 0.12, on);
      await t.tp(bot, t.at(-3, 0, 0));
      bot.setControlState("forward", true);
      await t.sleep(300);
      bot.setControlState("forward", false);
      await t.sleep(500);
      t.near("and drops back off it", await attr(t, bot, "movement_speed"), 0.1, 1e-4);
    },
  },

  "enchant-binding-curse": {
    name: "Enchantment: Curse of Binding",
    description: "Armour with Curse of Binding cannot be taken off by a survival player.",
    weight: 0.15,
    async run(t) {
      const bot = await wearer(t);
      await wear(t, bot, "armor.head", enchanted("minecraft:leather_helmet", { binding_curse: 1 }));
      await t.sleep(300);
      rawClick(bot, 5, 0, MODE.click, 0);
      await t.sleep(500);
      t.check("the helmet stays on", (await t.cmd("/execute if items entity @s armor.head minecraft:leather_helmet", { bot })).has("commands.execute.conditional.pass"));
    },
  },

  "enchant-vanishing-curse": {
    name: "Enchantment: Curse of Vanishing",
    description: "Items with Curse of Vanishing disappear on death instead of dropping.",
    weight: 0.15,
    async run(t) {
      const bot = await wearer(t);
      await wear(t, bot, "weapon.mainhand", enchanted("minecraft:diamond_sword", { vanishing_curse: 1 }));
      await wear(t, bot, "hotbar.1", "minecraft:stick");
      await t.cmd("/kill @s", { bot });
      await t.sleep(800);
      const c = t.center;
      const there = async item => (await t.cmd(`/execute positioned ${c.x} ${c.y} ${c.z} if entity @e[type=minecraft:item,distance=..6,nbt={Item:{id:"${item}"}}]`)).has("commands.execute.conditional.pass");
      t.check("ordinary items drop", await there("minecraft:stick"));
      t.check("the cursed sword does not", !(await there("minecraft:diamond_sword")));
      await t.cmd(`/kill @e[type=minecraft:item,distance=..8]`);
    },
  },
});
