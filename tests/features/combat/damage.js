const { section } = require("../../lib/define");
const { translateKeys, normalize } = require("../../lib/chat");

function uuidInts(uuid) {
  const hex = uuid.replace(/-/g, "");
  return [0, 8, 16, 24].map(i => {
    const n = parseInt(hex.slice(i, i + 8), 16);
    return n > 0x7fffffff ? n - 0x100000000 : n;
  });
}

async function setRule(t, name, value) {
  const reply = await t.cmd(`/gamerule ${name}`);
  const before = (/(-?\d+|true|false)\)?\s*$/.exec(reply.text.trim()) || [])[1];
  if (before !== undefined) t.onCleanup(() => t.cmd(`/gamerule ${name} ${before}`));
  await t.cmd(`/gamerule ${name} ${value}`);
}

async function victim(t, { health = 2 } = {}) {
  const op = await t.bot("A");
  await t.tp(op, t.at(-7, 0, 7));
  const bot = await t.bot("V", { gamemode: "survival" });
  await setRule(t, "natural_health_regeneration", "false");
  await setRule(t, "show_death_messages", "true");
  await t.tp(bot, t.center);
  if (health < 20) {
    await t.cmd(`/damage @s ${20 - health} minecraft:generic`, { bot });
    await t.until(() => bot.health <= health, { timeout: 2000 });
    await t.sleep(700);
  }
  return bot;
}

function source(id, title, damageType, keys, weight, setup, { timeout = 8000, health = 2 } = {}) {
  const expected = Array.isArray(keys) ? keys : [keys];
  return {
    [`damage-${id}`]: {
      name: `Damage: ${title}`,
      description: `${title} kills a player with the ${damageType} damage type, announced as ${expected[0]}.`,
      weight,
      timeout: timeout + 60000,
      async run(t) {
        const bot = await victim(t, { health });
        const deaths = t.capture(bot, ["death_combat_event"]);
        await setup(t, bot);
        const death = await deaths.wait("death_combat_event", null, timeout);
        deaths.stop();
        t.check("the player dies", !!death);
        const key = death ? translateKeys(normalize(death.message))[0] : null;
        t.check(`with the death message ${expected[0]}`, expected.includes(key), key);
      },
    },
  };
}

module.exports = section("combat", "damage", {
  ...source("fall", "Falling", "minecraft:fall", "death.fell.killer", 0.3, async (t, bot) => {
    await t.cmd(`/tp @s ${t.center.x + 0.5} ${t.center.y + 10} ${t.center.z + 0.5}`, { bot });
  }),

  ...source("in-fire", "Standing in fire", "minecraft:in_fire", "death.attack.inFire", 0.2, async (t, bot) => {
    await t.setblock(t.center, "minecraft:fire");
  }),

  ...source("lava", "Lava", "minecraft:lava", "death.attack.lava", 0.2, async (t, bot) => {
    await t.setblock(t.center, "minecraft:lava");
  }),

  ...source("drown", "Drowning", "minecraft:drown", "death.attack.drown", 0.2, async (t, bot) => {
    await t.fill(t.at(0, 0, 0), t.at(0, 2, 0), "minecraft:water");
    await t.setblock(t.at(0, 3, 0), "minecraft:glass");
  }, { timeout: 25000 }),

  ...source("in-wall", "Suffocating in a block", "minecraft:in_wall", "death.attack.inWall", 0.2, async (t, bot) => {
    await t.fill(t.at(-1, 0, -1), t.at(1, 2, 1), "minecraft:stone");
  }),

  ...source("cactus", "Cactus", "minecraft:cactus", "death.attack.cactus", 0.2, async (t, bot) => {
    await t.setblock(t.at(1, -2, 0), "minecraft:stone");
    await t.setblock(t.at(1, -1, 0), "minecraft:sand");
    await t.setblock(t.at(1, 0, 0), "minecraft:cactus");
    const write = bot._client.write.bind(bot._client);
    const MOVES = new Set(["position", "position_look", "look", "flying"]);
    bot._client.write = (name, data) => (MOVES.has(name) ? undefined : write(name, data));
    bot.physicsEnabled = false;
    const x = t.at(1, 0, 0).x - 0.29, y = t.center.y, z = t.center.z + 0.5;
    const timer = setInterval(() => {
      if (bot._client.ended) return;
      write("position", { x, y, z, flags: { onGround: true, hasHorizontalCollision: true } });
      write("tick_end", {});
    }, 60);
    t.onCleanup(() => {
      clearInterval(timer);
      bot._client.write = write;
      bot.physicsEnabled = true;
    });
  }),

  ...source("hot-floor", "Magma block", "minecraft:hot_floor", "death.attack.hotFloor", 0.2, async (t, bot) => {
    await t.setblock(t.at(0, -1, 0), "minecraft:magma_block");
  }),

  ...source("freeze", "Freezing in powder snow", "minecraft:freeze", "death.attack.freeze", 0.2, async (t, bot) => {
    await t.fill(t.at(0, 0, 0), t.at(0, 1, 0), "minecraft:powder_snow");
  }, { timeout: 20000 }),

  ...source("sweet-berry-bush", "Sweet berry bush", "minecraft:sweet_berry_bush", "death.attack.sweetBerryBush", 0.1, async (t, bot) => {
    await t.fill(t.at(0, -1, -3), t.at(0, -1, 3), "minecraft:grass_block");
    await t.fill(t.at(0, 0, -3), t.at(0, 0, 3), "minecraft:sweet_berry_bush[age=3]");
    await t.tp(bot, t.at(0, 0, -3));
    await bot.look(Math.PI, 0, true);
    bot.setControlState("forward", true);
    t.onCleanup(() => bot.clearControlStates());
  }),

  ...source("out-of-world", "Falling into the void", "minecraft:out_of_world", "death.attack.outOfWorld", 0.2, async (t, bot) => {
    await t.cmd(`/tp @s ${t.center.x + 0.5} -200 ${t.center.z + 0.5}`, { bot });
  }),

  ...source("outside-border", "Outside the world border", "minecraft:outside_border", "death.attack.outsideBorder", 0.2, async (t, bot) => {
    t.onCleanup(async () => {
      await t.cmd("/worldborder center 0 0");
      await t.cmd("/worldborder set 59999968");
    });
    await t.cmd(`/worldborder center ${t.center.x + 400} ${t.center.z}`);
    await t.cmd("/worldborder set 10");
  }),

  ...source("lightning", "Lightning", "minecraft:lightning_bolt", "death.attack.lightningBolt", 0.2, async (t, bot) => {
    await t.cmd(`/summon minecraft:lightning_bolt ${t.center.x + 0.5} ${t.center.y} ${t.center.z + 0.5}`);
  }),

  ...source("falling-anvil", "Falling anvil", "minecraft:falling_anvil", "death.attack.anvil", 0.2, async (t, bot) => {
    await t.cmd(`/summon minecraft:falling_block ${t.center.x + 0.5} ${t.center.y + 10} ${t.center.z + 0.5} {BlockState:"minecraft:anvil",Time:1,HurtEntities:1b,FallHurtAmount:2.0f,FallHurtMax:40}`);
  }),

  ...source("falling-stalactite", "Falling stalactite", "minecraft:falling_stalactite", "death.attack.fallingStalactite", 0.1, async (t, bot) => {
    await t.cmd(`/summon minecraft:falling_block ${t.center.x + 0.5} ${t.center.y + 10} ${t.center.z + 0.5} {BlockState:"minecraft:pointed_dripstone",Time:1,HurtEntities:1b,FallHurtAmount:6.0f,FallHurtMax:40}`);
  }),

  ...source("stalagmite", "Landing on a stalagmite", "minecraft:stalagmite", "death.attack.stalagmite", 0.1, async (t, bot) => {
    await t.setblock(t.at(2, 0, 0), "minecraft:pointed_dripstone[vertical_direction=up,thickness=tip]");
    await t.cmd(`/tp @s ${t.at(2, 0, 0).x + 0.5} ${t.center.y + 4} ${t.center.z + 0.5}`, { bot });
  }),

  ...source("cramming", "Entity cramming", "minecraft:cramming", "death.attack.cramming", 0.1, async (t, bot) => {
    await setRule(t, "max_entity_cramming", "2");
    for (let i = 0; i < 5; i++) await t.summon("minecraft:pig", t.center, "{NoAI:1b}");
  }),

  ...source("campfire", "Campfire", "minecraft:campfire", "death.attack.inFire", 0.1, async (t, bot) => {
    await t.setblock(t.center, "minecraft:campfire[lit=true]");
  }),

  ...source("sting", "Bee sting", "minecraft:sting", "death.attack.sting", 0.1, async (t, bot) => {
    const ints = uuidInts(bot.player.uuid).join(",");
    await t.summon("minecraft:bee", t.at(2, 1, 0), `{anger_end_time:999999999L,angry_at:[I;${ints}]}`);
  }, { timeout: 15000 }),

  ...source("mob-attack", "Mob attack", "minecraft:mob_attack", "death.attack.mob", 0.2, async (t, bot) => {
    await t.summon("minecraft:husk", t.at(1, 0, 0));
  }, { timeout: 15000 }),

  ...source("arrow", "Arrow", "minecraft:arrow", "death.attack.arrow", 0.2, async (t, bot) => {
    await t.cmd(`/summon minecraft:arrow ${t.center.x + 0.5} ${t.center.y + 1.3} ${t.center.z - 5.5} {Motion:[0.0,0.0,2.0],damage:4.0d}`);
  }),

  ...source("thorns", "Thorns", "minecraft:thorns", "death.attack.thorns", 0.1, async (t, bot) => {
    const husk = await t.summon("minecraft:husk", t.at(2, 0, 0), '{NoAI:1b,Tags:["th1"]}');
    t.onCleanup(() => t.cmd("/kill @e[tag=th1]"));
    await t.cmd('/item replace entity @e[tag=th1,limit=1] armor.chest with minecraft:diamond_chestplate[enchantments={"minecraft:thorns":15}]');
    await t.sleep(300);
    await bot.lookAt(husk.position.offset(0, 1.5, 0), true);
    bot.attack(husk);
  }, { health: 1 }),

  ...source("wither", "Wither effect", "minecraft:wither", "death.attack.wither", 0.1, async (t, bot) => {
    await t.cmd("/effect give @s minecraft:wither 20 3", { bot });
  }, { timeout: 12000 }),

  ...source("magic", "Instant damage", "minecraft:magic", "death.attack.magic", 0.1, async (t, bot) => {
    await t.cmd("/effect give @s minecraft:instant_damage 1 0", { bot });
  }),

  ...source("explosion", "Explosion", "minecraft:explosion", "death.attack.explosion", 0.2, async (t, bot) => {
    await t.summon("minecraft:tnt", t.at(1, 0, 0), "{fuse:0s}");
  }),

  ...source("generic-kill", "/kill", "minecraft:generic_kill", "death.attack.genericKill", 0.1, async (t, bot) => {
    await t.cmd("/kill @s", { bot });
  }, { health: 20 }),

  ...source("bad-respawn-point", "Sleeping in the Nether", "minecraft:bad_respawn_point", "death.attack.badRespawnPoint.message", 0.1, async (t, bot) => {
    const x = Math.floor(t.center.x / 8), z = Math.floor(t.center.z / 8);
    await t.cmd(`/execute in minecraft:the_nether run forceload add ${x} ${z}`);
    t.onCleanup(() => t.cmd(`/execute in minecraft:the_nether run forceload remove ${x} ${z}`));
    await t.until(async () => (await t.cmd(`/execute in minecraft:the_nether if loaded ${x} 100 ${z}`)).has("commands.execute.conditional.pass"), { timeout: 20000 });
    await t.cmd(`/execute in minecraft:the_nether run fill ${x - 3} 99 ${z - 3} ${x + 3} 105 ${z + 3} minecraft:obsidian hollow`);
    await t.cmd(`/execute in minecraft:the_nether run setblock ${x + 1} 100 ${z} minecraft:red_bed[facing=east,part=foot]`);
    await t.cmd(`/execute in minecraft:the_nether run setblock ${x + 2} 100 ${z} minecraft:red_bed[facing=east,part=head]`);
    await t.cmd(`/execute in minecraft:the_nether run tp @s ${x + 0.5} 100 ${z + 0.5}`, { bot });
    await t.until(() => bot.game.dimension === "the_nether", { timeout: 5000 });
    await t.sleep(500);
    await bot.activateBlock(bot.blockAt(new (require("vec3").Vec3)(x + 1, 100, z))).catch(() => {});
  }),
});
