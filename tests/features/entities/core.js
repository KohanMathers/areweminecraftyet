const { section } = require("../../lib/define");
const { coords } = require("../../lib/world");
const { meta, flag } = require("../../lib/entity");
const { lastNumber } = require("../../lib/combat");

async function serverPos(t, tag) {
  const text = (await t.cmd(`/data get entity @e[tag=${tag},limit=1] Pos`)).text;
  const n = (text.match(/-?\d+(?:\.\d+)?(?=d)/g) || []).map(Number);
  return n.length >= 3 ? { x: n[n.length - 3], y: n[n.length - 2], z: n[n.length - 1] } : null;
}

module.exports = section("entities", "core", {
  "entity-data-sync": {
    name: "Entity data sync",
    description: "Changes to an entity's synced data (custom name, glowing, on fire, ...) reach clients as Set Entity Data.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      const pig = await t.summon("minecraft:pig", t.at(2, 0, 0), '{Tags:["ed1"],NoAI:1b}');
      t.onCleanup(() => t.cmd("/kill @e[tag=ed1]"));
      await t.cmd('/data merge entity @e[tag=ed1,limit=1] {CustomName:"Porky",CustomNameVisible:1b}');
      t.check("a custom name is synced", await t.until(() => JSON.stringify(meta(pig, "custom_name") ?? "").includes("Porky"), { timeout: 2000 }), meta(pig, "custom_name"));
      t.check("and shown", await t.until(() => meta(pig, "custom_name_visible") === true, { timeout: 2000 }), meta(pig, "custom_name_visible"));
      await t.cmd("/effect give @e[tag=ed1] minecraft:glowing 30 0");
      t.check("glowing sets the shared flag", await t.until(() => flag(pig, "glowing"), { timeout: 2000 }));
      await t.cmd("/data merge entity @e[tag=ed1,limit=1] {NoGravity:1b}");
      t.check("no-gravity is synced", await t.until(() => meta(pig, "no_gravity") === true, { timeout: 2000 }), meta(pig, "no_gravity"));
      void bot;
    },
  },

  "entity-movement-sync": {
    name: "Entity movement sync",
    description: "An entity moved on the server (teleported, or pushed along by its motion) is moved on clients to the same place.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      const stand = await t.summon("minecraft:armor_stand", t.at(2, 0, 0), '{Tags:["em1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=em1]"));
      const to = t.at(5, 0, 3).offset(0.5, 0, 0.5);
      await t.cmd(`/tp @e[tag=em1] ${to.x} ${to.y} ${to.z}`);
      t.check("a teleport reaches the client", await t.until(() => stand.position.distanceTo(to) < 0.05, { timeout: 2000 }), stand.position.minus(t.center));
      await t.cmd("/data merge entity @e[tag=em1,limit=1] {Motion:[-0.6d,0.0d,0.0d]}");
      await t.sleep(1500);
      const server = await serverPos(t, "em1");
      t.check("its own motion moves it on the server", server && server.x < to.x - 0.5, server);
      t.check("and the client follows to within a tenth of a block", server && Math.abs(stand.position.x - server.x) < 0.1, { client: stand.position.x, server: server?.x });
      void bot;
    },
  },

  "entity-tracking-range": {
    name: "Entity tracking range",
    description: "Entities are only sent to players within their type's tracking range (capped at the view distance): an item 110 blocks away is not sent (range 6 chunks), a pig there is (10 chunks, capped at 8).",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(0, 0, 0).offset(0.5, 0, 0.5));
      const far = t.at(110, 0, 0);
      await t.cmd(`/forceload add ${far.x} ${far.z}`);
      t.onCleanup(() => t.cmd(`/forceload remove ${far.x} ${far.z}`));
      t.onCleanup(() => t.cmd("/kill @e[tag=tr1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=tr2]"));
      await t.cmd(`/summon minecraft:pig ${far.x + 0.5} ${far.y + 3} ${far.z + 0.5} {Tags:["tr1"],NoAI:1b,NoGravity:1b,Silent:1b}`);
      await t.cmd(`/summon minecraft:item ${far.x + 0.5} ${far.y + 3} ${far.z + 2.5} {Tags:["tr2"],NoGravity:1b,PickupDelay:32767,Age:-32768,Item:{id:"minecraft:diamond",count:1}}`);
      const seen = type => Object.values(bot.entities).find(e => e.name === type && e.position.x > far.x - 2);
      t.check("the pig 110 blocks away is sent", !!(await t.until(() => seen("pig"), { timeout: 4000 })));
      await t.sleep(1000);
      t.check("the item 110 blocks away is not", !seen("item"));
      const near = t.at(60, 0, 0);
      await t.cmd(`/tp @e[tag=tr2] ${near.x + 0.5} ${near.y + 3} ${near.z + 0.5}`);
      t.check("brought within 96 blocks, the item is sent", !!(await t.until(() => Object.values(bot.entities).find(e => e.name === "item" && Math.abs(e.position.x - (near.x + 0.5)) < 1), { timeout: 4000 })));
    },
  },

  "gravity-drag": {
    name: "Gravity and drag",
    description: "Entities fall under gravity (unless NoGravity), and friction slows a sliding entity to a stop.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      t.onCleanup(() => t.cmd("/kill @e[tag=gd1]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=gd2]"));
      t.onCleanup(() => t.cmd("/kill @e[tag=gd3]"));
      const top = t.at(2, 6, 0);
      await t.cmd(`/summon minecraft:armor_stand ${top.x + 0.5} ${top.y} ${top.z + 0.5} {Tags:["gd1"]}`);
      await t.cmd(`/summon minecraft:armor_stand ${top.x + 0.5} ${top.y} ${top.z + 2.5} {Tags:["gd2"],NoGravity:1b}`);
      t.check("an entity falls to the floor", await t.until(async () => Math.abs((await serverPos(t, "gd1"))?.y - t.center.y) < 0.01, { timeout: 4000 }), await serverPos(t, "gd1"));
      t.check("one without gravity stays up", Math.abs((await serverPos(t, "gd2"))?.y - top.y) < 0.01, await serverPos(t, "gd2"));
      const from = t.at(-4, 0, -3).offset(0.5, 0, 0.5);
      await t.cmd(`/summon minecraft:armor_stand ${from.x} ${from.y} ${from.z} {Tags:["gd3"],Motion:[0.8d,0.0d,0.0d]}`);
      await t.sleep(2500);
      const a = await serverPos(t, "gd3");
      await t.sleep(500);
      const b = await serverPos(t, "gd3");
      t.check("a sliding entity is slowed by friction to a stop", a && b && b.x - a.x < 0.01 && a.x - from.x < 5, { slid: a && a.x - from.x, after: b && b.x - a.x });
      void bot;
    },
  },

  "collisions-pushing": {
    name: "Entity pushing",
    description: "Living entities in each other's space push apart.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      t.onCleanup(() => t.cmd("/kill @e[tag=cp1]"));
      for (const dz of [0.4, 0.6]) await t.cmd(`/summon minecraft:cow ${t.at(2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + dz} {Tags:["cp1"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}`);
      const positions = async () => {
        const out = [];
        for (const sel of ["@e[tag=cp1,limit=1,sort=nearest]", "@e[tag=cp1,limit=1,sort=furthest]"]) {
          const n = ((await t.cmd(`/execute positioned ${t.at(2, 0, 0).x + 0.5} ${t.center.y} ${t.center.z + 0.5} run data get entity ${sel} Pos`)).text.match(/-?\d+(?:\.\d+)?(?=d)/g) || []).map(Number);
          out.push(n);
        }
        return out;
      };
      t.check("two cows in one spot push apart", await t.until(async () => {
        const [a, b] = await positions();
        return a.length >= 3 && b.length >= 3 && Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.6;
      }, { timeout: 6000, interval: 300 }), await positions());
      void bot;
    },
  },

  "burning": {
    name: "Burning",
    description: "An entity set alight burns (the on-fire flag reaches clients, it takes fire damage) and water puts it out.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      const pig = await t.summon("minecraft:pig", t.at(2, 0, 0), '{Tags:["bn1"],attributes:[{id:"minecraft:movement_speed",base:0.0}],Fire:200s}');
      t.onCleanup(() => t.cmd("/kill @e[tag=bn1]"));
      t.check("the client sees it on fire", await t.until(() => flag(pig, "onFire"), { timeout: 2000 }));
      t.check("it takes fire damage", await t.until(async () => lastNumber((await t.cmd("/data get entity @e[tag=bn1,limit=1] Health")).text) < 10, { timeout: 4000 }));
      await t.setblock(t.at(2, 0, 0), "minecraft:water");
      t.check("water puts it out", await t.until(() => !flag(pig, "onFire"), { timeout: 3000 }));
      await t.setblock(t.at(2, 0, 0), "minecraft:air");
      void bot;
    },
  },

  "entity-sounds": {
    name: "Entity sounds",
    description: "Entities make their sounds on the server for clients to hear: a hurt pig sends its hurt sound, an idle one its ambient sounds.",
    weight: 0.2,
    timeout: 40000,
    async run(t) {
      const bot = await t.bot("A");
      const sounds = t.capture(bot, ["sound_effect", "entity_sound_effect"]);
      await t.summon("minecraft:pig", t.at(2, 0, 0), '{Tags:["es1"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=es1]"));
      t.check("an idle pig is heard (ambient sound)", !!(await sounds.wait("sound_effect", null, 20000) || sounds.first("entity_sound_effect")));
      const before = sounds.events.length;
      await t.cmd("/damage @e[tag=es1,limit=1] 1 minecraft:generic");
      t.check("hurting it sends a sound", await t.until(() => sounds.events.length > before, { timeout: 2000 }));
      sounds.stop();
      void coords;
    },
  },
});
