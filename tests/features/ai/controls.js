const { section } = require("../../lib/define");

const dist = (a, b) => a.position.distanceTo(b.position);

async function lure(t, bot) {
  await t.cmd("/item replace entity @s weapon.mainhand with minecraft:wheat", { bot });
  await t.sleep(250);
}

module.exports = section("ai", "controls", {
  "pathfinding-walls": {
    name: "Pathfinding around walls",
    description: "A mob heading for a target goes round a wall in the way rather than walking into it.",
    weight: 0.4,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(0, 0, -2), t.at(0, 2, 2), "minecraft:stone");
      await t.tp(bot, t.at(-3, 0, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(3, 0, 0), '{Tags:["pw1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pw1]"));
      await lure(t, bot);
      t.check("the cow gets round the wall to the player", await t.until(() => cow.position.x < t.at(0, 0, 0).x && dist(cow, bot.entity) < 4, { timeout: 30000, interval: 250 }), cow.position.minus(t.center));
    },
  },

  "pathfinding-doors": {
    name: "Pathfinding through doors",
    description: "Villagers open wooden doors on their path (here, heading for their bed at night) and walk into the doorway.",
    weight: 0.3,
    timeout: 180000,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(0, 0, -9), t.at(0, 3, 9), "minecraft:stone");
      await t.setblock(t.at(0, 0, 0), "minecraft:oak_door[half=lower,facing=east]");
      await t.setblock(t.at(0, 1, 0), "minecraft:oak_door[half=upper,facing=east]");
      await t.setblock(t.at(-4, 0, 0), "minecraft:white_bed[part=foot,facing=west]");
      await t.setblock(t.at(-5, 0, 0), "minecraft:white_bed[part=head,facing=west]");
      const v = await t.summon("minecraft:villager", t.at(-3, 0, 2), '{Tags:["pd1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pd1]"));
      t.onCleanup(() => t.cmd("/time set noon"));
      await t.cmd("/time set noon");
      await t.sleep(30000);
      await t.cmd(`/tp @e[tag=pd1] ${t.at(5, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5}`);
      await t.cmd("/time set 13000");
      t.check("the door is closed to begin with", await t.isBlock(t.at(0, 0, 0), "minecraft:oak_door[open=false]"));
      t.check("at night, heading for its bed, it opens the door", await t.until(async () => t.isBlock(t.at(0, 0, 0), "minecraft:oak_door[open=true]"), { timeout: 100000, interval: 500 }));
      t.check("and walks into the doorway", await t.until(() => v.position.x < t.at(1, 0, 0).x, { timeout: 20000, interval: 250 }), v.position.minus(t.center));
    },
  },

  "jumping": {
    name: "Jumping up blocks",
    description: "A mob following a path jumps up one-block steps.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-6, 0, -3), t.at(-1, 0, 3), "minecraft:stone");
      await t.tp(bot, t.at(-4, 1, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(4, 0, 0), '{Tags:["jp1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=jp1]"));
      await lure(t, bot);
      t.check("the cow climbs onto the step", await t.until(() => cow.position.y > t.center.y + 0.9, { timeout: 15000 }), cow.position.minus(t.center));
    },
  },

  "hazard-avoidance": {
    name: "Avoiding hazards",
    description: "Pathfinding steers mobs round lava, fire and cactus rather than through them.",
    weight: 0.3,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-1, -2, -2), t.at(1, -2, 2), "minecraft:stone");
      await t.fill(t.at(-1, -1, -2), t.at(1, -1, 2), "minecraft:lava");
      await t.fill(t.at(-1, 0, -3), t.at(1, 0, -3), "minecraft:glass");
      await t.tp(bot, t.at(-4, 0, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(4, 0, 0), '{Tags:["hz1"],attributes:[{id:"minecraft:max_health",base:100.0}],Health:100f}');
      t.onCleanup(() => t.cmd("/kill @e[tag=hz1]"));
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:wheat", { bot });
      t.check("the cow goes round the lava", await t.until(() => cow.position.x < t.at(-1, 0, 0).x, { timeout: 40000, interval: 250 }), cow.position.minus(t.center));
      t.check("without burning", !(await t.cmd("/execute if entity @e[tag=hz1,nbt=!{Fire:-1s}] unless entity @e[tag=hz1,nbt={Fire:0s}]")).has("commands.execute.conditional.pass"));
      await t.fill(t.at(-1, -1, -2), t.at(1, -1, 2), "minecraft:stone");
    },
  },

  "swimming-movement": {
    name: "Swimming",
    description: "Fish and other water mobs swim about in water.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-4, -4, -4), t.at(4, -4, 4), "minecraft:stone");
      await t.fill(t.at(-4, -3, -4), t.at(4, 1, 4), "minecraft:glass");
      await t.fill(t.at(-3, -3, -3), t.at(3, 0, 3), "minecraft:water");
      const fish = await t.summon("minecraft:cod", t.at(0, -2, 0), '{Tags:["sm1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=sm1]"));
      const from = fish.position.clone();
      t.check("the cod swims off", await t.until(() => fish.position.distanceTo(from) > 1, { timeout: 15000 }));
    },
  },

  "flying-movement": {
    name: "Flying",
    description: "Flying mobs (bees, parrots, allays) move through the air without falling.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      const bee = await t.summon("minecraft:bee", t.at(0, 4, 3), '{Tags:["fy1"],PersistenceRequired:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=fy1]"));
      const from = bee.position.clone();
      await t.sleep(5000);
      t.check("the bee is still airborne", bee.position.y > t.center.y + 0.5, bee.position.y - t.center.y);
      t.check("and has moved", bee.position.distanceTo(from) > 0.5, bee.position.distanceTo(from));
    },
  },

  "movement-sync": {
    name: "Mob movement on clients",
    description: "A moving mob's position reaches clients (Move Entity, or a full position sync) and matches the server's.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.tp(bot, t.at(-6, 0, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(4, 0, 0), '{Tags:["ms1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ms1]"));
      await lure(t, bot);
      await t.until(() => dist(cow, bot.entity) < 4, { timeout: 15000 });
      const serverX = async () => Number((await t.cmd("/data get entity @e[tag=ms1,limit=1] Pos[0]")).text.match(/-?\d+\.\d+/)?.[0]);
      let x = await serverX();
      await t.until(async () => { const before = x; await t.sleep(400); x = await serverX(); return Math.abs(x - before) < 0.02; }, { timeout: 15000, interval: 50 });
      await t.sleep(300);
      t.check("the client's position is within half a block of the server's", Math.abs(cow.position.x - x) < 0.5, { client: cow.position.x, server: x });
    },
  },

  "pathfinding-water": {
    name: "Pathfinding through water",
    description: "A land mob whose way lies across water swims over to its target.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.fill(t.at(-1, -3, -9), t.at(1, -3, 9), "minecraft:stone");
      await t.fill(t.at(-1, -2, -9), t.at(1, -1, 9), "minecraft:water");
      await t.tp(bot, t.at(-5, 0, 0).offset(0.5, 0, 0.5));
      const cow = await t.summon("minecraft:cow", t.at(5, 0, 0), '{Tags:["pwt"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pwt]"));
      await lure(t, bot);
      t.check("the cow swims across to the player", await t.until(() => cow.position.x < t.at(-1, 0, 0).x && cow.position.y >= t.center.y - 0.1, { timeout: 40000, interval: 250 }), cow.position.minus(t.center));
      await t.fill(t.at(-1, -2, -9), t.at(1, -1, 9), "minecraft:stone");
    },
  },
});
