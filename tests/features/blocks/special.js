const { section } = require("../../lib/define");
const { placeRaw, FACE } = require("../../lib/play");
const { waitState, coords, countEntities, rule } = require("../../lib/world");
const { lastNumber, hp } = require("../../lib/combat");
const { meta } = require("../../lib/entity");

async function use(t, bot, pos, face = FACE.up) {
  await bot.lookAt(pos.offset(0.5, face === FACE.up ? 1 : 0.5, 0.5), true);
  placeRaw(bot, pos, face);
  await t.sleep(250);
}

async function posY(t, sel) {
  return lastNumber((await t.cmd(`/data get entity ${sel} Pos[1]`)).text);
}

async function spawning(t) {
  await rule(t, "spawn_mobs", "true", "false");
  await rule(t, "spawn_monsters", "true", "false");
}

module.exports = section("blocks", "special", {
  "scaffolding": {
    name: "Scaffolding",
    description: "Scaffolding records its distance from support (up to 7); placed further out it falls.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      for (let dy = 0; dy <= 3; dy++) await t.setblock(t.at(-4, dy, 0), "minecraft:scaffolding");
      for (let dx = -3; dx <= 3; dx++) {
        await t.setblock(t.at(dx, 3, 0), "minecraft:scaffolding");
        await t.sleep(100);
      }
      await t.sleep(500);
      t.check("each block out records its distance", await t.isBlock(t.at(-2, 3, 0), "minecraft:scaffolding[distance=2]"));
      await t.setblock(t.at(4, 3, 0), "minecraft:scaffolding");
      t.check("the eighth one out (distance 8) falls", await t.until(async () => !(await t.isBlock(t.at(4, 3, 0), "minecraft:scaffolding")), { timeout: 3000 }));
    },
  },

  "powder-snow": {
    name: "Powder snow",
    description: "Entities in powder snow sink into it and start freezing (ticks_frozen rises); leather boots let players stand on it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.fill(t.at(1, 0, -1), t.at(3, 1, 1), "minecraft:powder_snow");
      await t.tp(v, t.at(2, 0, 0).offset(0.5, 0, 0.5));
      t.check("a player inside starts to freeze", await t.until(() => (meta(t.bots.get("A").players[v.username]?.entity, "ticks_frozen") ?? 0) > 20, { timeout: 4000 }));
    },
  },

  "cobweb": {
    name: "Cobwebs",
    description: "Cobwebs slow entities moving through them to a crawl.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(2, 0, 0), t.at(2, 5, 0), "minecraft:cobweb");
      await t.summon("minecraft:pig", t.at(2, 5, 0), '{Tags:["web1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=web1]"));
      await t.sleep(1500);
      const y = await posY(t, "@e[tag=web1,limit=1]");
      t.check("a pig dropped into webs is still near the top after 1.5 s", y > t.center.y + 3, y);
    },
  },

  "honey-slime": {
    name: "Slime and honey blocks",
    description: "Slime blocks bounce falling entities and cancel fall damage; honey blocks cut fall damage by 80%.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-3, -1, 0), "minecraft:slime_block");
      await t.summon("minecraft:pig", t.at(-3, 8, 0), '{Tags:["slm1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=slm1]"));
      let lowest = 1e9, bounced = false;
      for (let i = 0; i < 40 && !bounced; i++) {
        const y = await posY(t, "@e[tag=slm1,limit=1]");
        if (y < lowest) lowest = y;
        else if (y > lowest + 0.5) bounced = true;
        await t.sleep(50);
      }
      t.check("a pig landing on slime bounces", bounced);
      t.near("unhurt", await hp(t, "@e[tag=slm1,limit=1]"), 10, 0.01);
      await t.setblock(t.at(3, -1, 0), "minecraft:honey_block");
      await t.summon("minecraft:pig", t.at(3, 8, 0), '{Tags:["hny1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=hny1]"));
      await t.sleep(2500);
      const left = await hp(t, "@e[tag=hny1,limit=1]");
      t.check("a pig falling 8 blocks onto honey takes a fifth of the 5 damage", left !== null && left >= 8.9, left);
    },
  },

  "sculk-sensor": {
    name: "Sculk sensors",
    description: "A sculk sensor picks up vibrations (a block placed nearby), goes active and gives off a redstone signal.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(4, 0, 0), "minecraft:sculk_sensor");
      await t.sleep(2500);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:stone 8", { bot });
      await use(t, bot, t.at(1, -1, 0));
      t.check("it activates", await waitState(t, t.at(4, 0, 0), "minecraft:sculk_sensor[sculk_sensor_phase=active]", 3000, 50));
      t.check("with a signal", !(await t.isBlock(t.at(4, 0, 0), "minecraft:sculk_sensor[power=0]")));
    },
  },

  "sculk-shrieker": {
    name: "Sculk shriekers",
    description: "A sculk sensor next to a shrieker, set off by a player, makes the shrieker shriek.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(4, 0, 0), "minecraft:sculk_shrieker[can_summon=false]");
      await t.setblock(t.at(4, 0, 1), "minecraft:sculk_sensor");
      await t.sleep(2500);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:stone 8", { bot });
      await use(t, bot, t.at(2, -1, 1));
      t.check("the shrieker shrieks", await waitState(t, t.at(4, 0, 0), "minecraft:sculk_shrieker[shrieking=true]", 4000, 50));
    },
  },

  "sculk-catalyst": {
    name: "Sculk catalysts",
    description: "A mob killed by a player near a sculk catalyst blooms the catalyst and spreads sculk where it died.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(4, -1, 0), "minecraft:sculk_catalyst");
      await t.summon("minecraft:husk", t.at(2, 0, 0), '{NoAI:1b,Tags:["cat1"]}');
      await t.cmd(`/damage @e[tag=cat1,limit=1] 100 minecraft:player_attack by ${bot.username}`);
      t.check("the catalyst blooms", await waitState(t, t.at(4, -1, 0), "minecraft:sculk_catalyst[bloom=true]", 4000, 100));
      t.check("and sculk spreads", await t.until(async () => {
        for (let dx = -1; dx <= 5; dx++) for (let dz = -3; dz <= 3; dz++) if (await t.isBlock(t.at(dx, -1, dz), "minecraft:sculk")) return true;
        return false;
      }, { timeout: 8000, interval: 500 }));
    },
  },

  "conduit": {
    name: "Conduits",
    description: "A conduit in water with a 16-block prismarine frame activates and gives Conduit Power to players in the water nearby.",
    weight: 0.3,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const c = t.at(0, 3, 6);
      await t.fill(c.offset(-3, -3, -3), c.offset(3, 3, 3), "minecraft:water");
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
        const [a, b, d] = [Math.abs(i), Math.abs(j), Math.abs(k)];
        const ring = (i === 0 && (b === 2 || d === 2)) || (j === 0 && (a === 2 || d === 2)) || (k === 0 && (a === 2 || b === 2));
        if ((a > 1 || b > 1 || d > 1) && ring && [a, b, d].filter(x => x === 2).length >= 1 && [a, b, d].filter(x => x === 0).length >= 1) {
          await t.cmd(`/setblock ${coords(c.offset(i, j, k))} minecraft:prismarine`);
        }
      }
      await t.setblock(c, "minecraft:conduit");
      await t.tp(bot, c.offset(0.5, -1.5, -1).offset(0, 0, 0.5));
      t.check("the player gets Conduit Power", await t.until(async () => (await t.cmd("/execute if entity @s[nbt={active_effects:[{id:\"minecraft:conduit_power\"}]}]", { bot })).has("commands.execute.conditional.pass"), { timeout: 15000, interval: 500 }));
      await t.tp(bot, t.center);
    },
  },

  "spawner": {
    name: "Mob spawners",
    description: "A mob spawner spawns its mob around itself while a player is within 16 blocks.",
    weight: 0.3,
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      await spawning(t);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:pig]"));
      const s = t.at(4, 0, 0);
      await t.cmd(`/setblock ${coords(s)} minecraft:spawner{SpawnData:{entity:{id:"minecraft:pig"},custom_spawn_rules:{block_light_limit:[0,15],sky_light_limit:[0,15]}},MinSpawnDelay:20s,MaxSpawnDelay:40s,Delay:5s}`);
      t.check("pigs appear", await t.until(async () => (await countEntities(t, "type=minecraft:pig")) >= 1, { timeout: 15000, interval: 500 }));
    },
  },

  "trial-spawner": {
    name: "Trial spawners",
    description: "A trial spawner detects survival players (with mob spawning on), goes active and spawns its mobs.",
    weight: 0.3,
    since: "1.21",
    timeout: 60000,
    async run(t) {
      await t.bot("A");
      const v = await t.bot("V", { gamemode: "survival" });
      await t.tp(v, t.center);
      await spawning(t);
      t.onCleanup(() => t.cmd("/kill @e[type=minecraft:zombie]"));
      const s = t.at(3, 0, 0);
      await t.cmd(`/setblock ${coords(s)} minecraft:trial_spawner{normal_config:"minecraft:trial_chamber/melee/zombie/normal"}`);
      t.check("it goes active", await waitState(t, s, "minecraft:trial_spawner[trial_spawner_state=active]", 5000));
      t.check("and spawns zombies", await t.until(async () => (await countEntities(t, "type=minecraft:zombie")) >= 1, { timeout: 8000, interval: 500 }));
    },
  },

  "vault": {
    name: "Vaults",
    description: "A vault unlocks with a trial key from a nearby player and ejects its loot, once per player.",
    weight: 0.3,
    since: "1.21",
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const v = t.at(2, 0, 0);
      await t.setblock(v, "minecraft:vault[facing=west]");
      t.check("it becomes active with a player near", await waitState(t, v, "minecraft:vault[vault_state=active]", 5000));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:trial_key", { bot });
      await t.sleep(300);
      await use(t, bot, v, FACE.west);
      t.check("the key unlocks it", await t.until(async () => !(await t.isBlock(v, "minecraft:vault[vault_state=active]")), { timeout: 3000 }));
      t.check("and loot comes out", await t.until(async () => (await countEntities(t, "type=minecraft:item")) >= 1, { timeout: 10000, interval: 500 }));
      await t.until(async () => await t.isBlock(v, "minecraft:vault[vault_state=inactive]"), { timeout: 15000, interval: 500 });
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:trial_key", { bot });
      await use(t, bot, v, FACE.west);
      await t.sleep(800);
      t.check("the same player cannot unlock it twice", await t.isBlock(v, "minecraft:vault[vault_state=inactive]"));
    },
  },

  "beehives": {
    name: "Beehives",
    description: "Shears on a full beehive (honey_level=5) drop honeycomb and empty it; a bottle takes honey instead.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:beehive[honey_level=5,facing=west]");
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:shears", { bot });
      await t.sleep(200);
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("shearing empties it", await waitState(t, t.at(2, 0, 0), "minecraft:beehive[honey_level=0]", 2000));
      t.check("and drops honeycomb", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:honeycomb"}}')) >= 1 || (await t.cmd("/clear @s minecraft:honeycomb 0", { bot })).text.match(/[1-9]/) !== null, { timeout: 2000 }));
      await t.setblock(t.at(-2, 0, 0), "minecraft:beehive[honey_level=5,facing=east]");
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:glass_bottle", { bot });
      await t.sleep(200);
      await use(t, bot, t.at(-2, 0, 0), FACE.east);
      t.check("a bottle takes honey", await t.until(async () => (await t.cmd("/clear @s minecraft:honey_bottle 0", { bot })).text.match(/[1-9]/) !== null, { timeout: 2000 }));
    },
  },

  "suspicious-blocks": {
    name: "Brushing suspicious blocks",
    description: "Brushing suspicious sand dusts it (dusted 0 to 3), then it gives up its item and becomes sand.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const s = t.at(2, 0, 0);
      await t.setblock(t.at(2, -1, 0), "minecraft:stone");
      await t.cmd(`/setblock ${coords(s)} minecraft:suspicious_sand{item:{id:"minecraft:emerald",count:1}}`);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:brush", { bot });
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      await t.sleep(300);
      let dusted = false;
      for (let i = 0; i < 3 && !dusted; i++) {
        if (i) { bot.deactivateItem(); await t.sleep(500); }
        await bot.lookAt(s.offset(0.5, 0.9, 0.5), true);
        await t.sleep(200);
        placeRaw(bot, s, FACE.up);
        bot.activateItem();
        dusted = await t.until(async () => !(await t.isBlock(s, "minecraft:suspicious_sand[dusted=0]")), { timeout: 3000, interval: 100 });
      }
      t.check("it dusts", dusted);
      t.check("and turns to sand", await waitState(t, s, "minecraft:sand", 12000, 200));
      bot.deactivateItem();
      t.check("giving up the emerald", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:emerald"}}')) >= 1, { timeout: 2000 }));
    },
  },
});
