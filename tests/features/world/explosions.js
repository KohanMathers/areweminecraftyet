const { section } = require("../../lib/define");
const { waitState, rule, countBlocks, countEntities } = require("../../lib/world");
const { hp } = require("../../lib/combat");

module.exports = section("world", "explosions", {
  "tnt-explosion": {
    name: "TNT",
    description: "Lit TNT becomes primed TNT, explodes after its 80 tick fuse (an Explosion packet), and blows a hole.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 0));
      const blasts = t.capture(bot, ["explosion"]);
      await t.fill(t.at(1, -1, -1), t.at(5, -1, 1), "minecraft:stone");
      await t.setblock(t.at(3, 0, 0), "minecraft:tnt");
      await t.setblock(t.at(3, 1, 0), "minecraft:redstone_block");
      const started = Date.now();
      t.check("powered TNT turns into primed TNT", await waitState(t, t.at(3, 0, 0), "minecraft:air", 1000));
      const blast = await t.until(() => blasts.first("explosion"), { timeout: 6000 });
      const fuse = (Date.now() - started) / 1000;
      t.check("it explodes after about 4 seconds", !!blast && fuse > 3 && fuse < 5.5, fuse);
      t.check("blowing a hole in the floor", !(await t.isBlock(t.at(3, -1, 0), "minecraft:stone")));
      blasts.stop();
      await t.setblock(t.at(3, 1, 0), "minecraft:air");
      await t.fill(t.at(-1, -2, -3), t.at(7, -1, 3), "minecraft:stone");
    },
  },

  "explosion-damage": {
    name: "Explosion damage",
    description: "Explosions hurt entities, more the closer and more exposed they are, and knock them away.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 6));
      const near = await t.summon("minecraft:husk", t.at(1, 0, 0), '{Tags:["exd1"],PersistenceRequired:1b,attributes:[{id:"minecraft:max_health",base:200.0},{id:"minecraft:movement_speed",base:0.0}],Health:200f}');
      await t.summon("minecraft:husk", t.at(4, 0, 0), '{NoAI:1b,Tags:["exd2"],PersistenceRequired:1b,attributes:[{id:"minecraft:max_health",base:200.0}],Health:200f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=exd1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=exd2]"));
      await t.cmd(`/summon minecraft:tnt ${t.center.x - 0.5} ${t.center.y} ${t.center.z + 0.5} {fuse:0}`);
      await t.sleep(800);
      const a = 200 - (await hp(t, "@e[tag=exd1,limit=1]"));
      const b = 200 - (await hp(t, "@e[tag=exd2,limit=1]"));
      t.check("the near husk is hurt", a > 5, a);
      t.check("the far one less", b < a, { near: a, far: b });
      t.check("and they are knocked away", near.position.x > t.at(1, 0, 0).x + 0.6, near.position.x);
      await t.fill(t.at(-4, -2, -4), t.at(4, -1, 4), "minecraft:stone");
    },
  },

  "explosion-resistance": {
    name: "Blast resistance",
    description: "Blocks resist explosions by their blast resistance: obsidian and bedrock survive TNT, stone and dirt do not.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 6));
      await t.setblock(t.at(2, 0, 0), "minecraft:obsidian");
      await t.setblock(t.at(-2, 0, 0), "minecraft:dirt");
      await t.setblock(t.at(0, 0, 2), "minecraft:bedrock");
      await t.cmd(`/summon minecraft:tnt ${t.center.x + 0.5} ${t.center.y} ${t.center.z + 0.5} {fuse:0}`);
      await t.sleep(600);
      t.check("obsidian survives", await t.isBlock(t.at(2, 0, 0), "minecraft:obsidian"));
      t.check("bedrock survives", await t.isBlock(t.at(0, 0, 2), "minecraft:bedrock"));
      t.check("dirt does not", await t.isBlock(t.at(-2, 0, 0), "minecraft:air"));
      await t.fill(t.at(-4, -2, -4), t.at(4, -1, 4), "minecraft:stone");
    },
  },

  "explosion-drops": {
    name: "Explosion drops",
    description: "Blocks destroyed by TNT drop as items (tnt_explosion_drop_decay is off: every block drops).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 6));
      await t.fill(t.at(1, 0, -1), t.at(3, 0, 1), "minecraft:dirt");
      await t.cmd(`/summon minecraft:tnt ${t.at(2, 1, 0).x + 0.5} ${t.at(2, 1, 0).y} ${t.center.z + 0.5} {fuse:0}`);
      await t.sleep(800);
      const left = await countBlocks(t, t.at(1, 0, -1), t.at(3, 0, 1), "minecraft:dirt");
      const drops = await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:dirt"}}', 15);
      t.check("the dirt drops as items", drops >= 1, { left, drops });
      await t.cmd("/kill @e[type=minecraft:item]");
      await t.fill(t.at(-4, -2, -4), t.at(6, -1, 4), "minecraft:stone");
    },
  },

  "creeper-explosion": {
    name: "Creeper explosions",
    description: "A creeper near a survival player swells (ignited state) and explodes after 30 ticks, hurting the player; the creeper is gone.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("V", { gamemode: "survival" });
      await t.bot("A");
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.tp(bot, t.center);
      await t.cmd("/gamerule natural_health_regeneration false");
      t.onCleanup(() => t.cmd("/gamerule natural_health_regeneration true"));
      await t.cmd("/item replace entity @s armor.chest with minecraft:diamond_chestplate", { bot });
      await t.summon("minecraft:creeper", t.at(2, 0, 0), '{Tags:["cr1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=cr1]"));
      const blasts = t.capture(bot, ["explosion"]);
      let lowest = 20;
      const seen = () => { lowest = Math.min(lowest, bot.health); };
      bot.on("health", seen);
      t.onCleanup(() => bot.off("health", seen));
      t.check("it explodes", await t.until(() => blasts.first("explosion"), { timeout: 8000 }));
      await t.sleep(300);
      t.check("hurting the player (or killing them)", lowest < 20, lowest);
      t.check("and the creeper is gone", !(await t.cmd("/execute if entity @e[tag=cr1]")).has("commands.execute.conditional.pass"));
      blasts.stop();
      await t.fill(t.at(-4, -2, -4), t.at(6, -1, 4), "minecraft:stone");
    },
  },

  "end-crystal-explosion": {
    name: "End crystal explosions",
    description: "Hitting an end crystal destroys it in a power 6 explosion.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(-4, 0, 0));
      const crystal = await t.summon("minecraft:end_crystal", t.at(1, 0, 0), '{ShowBottom:0b}');
      const blasts = t.capture(bot, ["explosion"]);
      await bot.lookAt(crystal.position.offset(0, 1, 0), true);
      bot.attack(crystal);
      const blast = await t.until(() => blasts.first("explosion"), { timeout: 3000 });
      t.check("it explodes", !!blast);
      t.near("with radius 6", blast?.radius, 6, 0.01);
      blasts.stop();
      await t.fill(t.at(-6, -3, -6), t.at(8, -1, 6), "minecraft:stone");
    },
  },

  "bed-respawn-anchor-explosion": {
    name: "Respawn anchors outside the Nether",
    description: "Using a charged respawn anchor outside the Nether blows it up (power 5, starting fires).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(-3, 0, 0).offset(0.5, 0, 0.5));
      await t.setblock(t.at(0, 0, 0), "minecraft:respawn_anchor[charges=1]");
      const blasts = t.capture(bot, ["explosion"]);
      await bot.lookAt(t.at(0, 0, 0).offset(0.5, 1, 0.5), true);
      require("../../lib/play").placeRaw(bot, t.at(0, 0, 0), 1);
      const blast = await t.until(() => blasts.first("explosion"), { timeout: 3000 });
      t.check("it explodes", !!blast);
      t.near("with radius 5", blast?.radius, 5, 0.01);
      t.check("and the anchor is gone", !(await t.isBlock(t.at(0, 0, 0), "minecraft:respawn_anchor")));
      blasts.stop();
      await t.fill(t.at(-6, -3, -6), t.at(6, 3, 6), "minecraft:air");
      await t.fill(t.at(-6, -1, -6), t.at(6, -1, 6), "minecraft:stone");
    },
  },
});
