const { section } = require("../../lib/define");
const { waitState, coords, countEntities, rule } = require("../../lib/world");
const { placeRaw, FACE } = require("../../lib/play");

async function power(t, pos) {
  for (let p = 0; p <= 15; p++) if (await t.isBlock(pos, `minecraft:redstone_wire[power=${p}]`)) return p;
  return null;
}

async function comparatorOut(t, wirePos) {
  return power(t, wirePos);
}

const on = (t, pos, block = "minecraft:redstone_block") => t.setblock(pos, block);
const off = (t, pos) => t.setblock(pos, "minecraft:air");

const lit = (t, pos, timeout = 1500) => waitState(t, pos, "minecraft:redstone_lamp[lit=true]", timeout, 50);

// Before copper bulbs (1.21) a redstone lamp shows a pulse: count the times the client sees it light.
async function lampPulses(t, bot, pos) {
  await t.setblock(pos, "minecraft:redstone_lamp[lit=false]");
  await t.sleep(400);
  let lit = 0;
  const onUpdate = (before, after) => {
    if (after?.position?.equals(pos) && after.getProperties?.().lit === true && before?.getProperties?.().lit !== true) lit++;
  };
  bot.world.on("blockUpdate", onUpdate);
  return {
    count: () => lit,
    stop() {
      bot.world.removeListener("blockUpdate", onUpdate);
      return lit;
    },
  };
}

module.exports = section("redstone", "components", {
  "redstone-wire": {
    name: "Redstone wire",
    description: "Wire carries a signal 15 blocks, losing one level per block, and connects (side=side) towards components.",
    weight: 0.5,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-8, 0, 0), t.at(4, 0, 0), "minecraft:redstone_wire");
      await on(t, t.at(-9, 0, 0));
      t.check("next to the source: 15", await t.until(async () => (await power(t, t.at(-8, 0, 0))) === 15, { timeout: 2000 }));
      t.equal("4 blocks on: 11", await power(t, t.at(-4, 0, 0)), 11);
      t.equal("12 blocks on: 3", await power(t, t.at(4, 0, 0)), 3);
      t.check("and the wire connects along its length", await t.isBlock(t.at(0, 0, 0), "minecraft:redstone_wire[east=side,west=side]"));
    },
  },

  "redstone-torch": {
    name: "Redstone torches",
    description: "A torch inverts: it turns off when its block is powered; toggled more than 8 times in 60 ticks it burns out.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:stone");
      await t.setblock(t.at(2, 1, 0), "minecraft:redstone_torch");
      t.check("unpowered it is lit", await t.isBlock(t.at(2, 1, 0), "minecraft:redstone_torch[lit=true]"));
      await t.setblock(t.at(1, 0, 0), "minecraft:lever[face=wall,facing=west]");
      await t.tp(bot, t.at(-1, 0, 0).offset(0.5, 0, 0.5));
      await bot.lookAt(t.at(1, 0, 0).offset(0.3, 0.5, 0.5), true);
      const flip = () => placeRaw(bot, t.at(1, 0, 0), FACE.west);
      const lever = async powered => {
        flip();
        await t.until(async () => t.isBlock(t.at(1, 0, 0), `minecraft:lever[powered=${powered}]`), { timeout: 1000, interval: 50 });
      };
      await lever(true);
      t.check("powering its block turns it off", await waitState(t, t.at(2, 1, 0), "minecraft:redstone_torch[lit=false]", 1000, 50));
      await lever(false);
      t.check("and on again", await waitState(t, t.at(2, 1, 0), "minecraft:redstone_torch[lit=true]", 1000, 50));
      for (let i = 0; i < 24; i++) {
        flip();
        await t.sleep(110);
      }
      await t.until(async () => t.isBlock(t.at(1, 0, 0), "minecraft:lever[powered=false]") || (flip(), false), { timeout: 1000, interval: 200 });
      await t.sleep(300);
      t.check("toggled fast it burns out (stays off with no input)", await t.isBlock(t.at(2, 1, 0), "minecraft:redstone_torch[lit=false]"));
    },
  },

  "repeater": {
    name: "Repeaters",
    description: "A repeater delays a signal by 1-4 redstone ticks and refreshes it to 15; powered from the side by another repeater it locks.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:repeater[facing=west,delay=4]");
      await t.setblock(t.at(1, 0, 0), "minecraft:redstone_lamp");
      await on(t, t.at(-1, 0, 0));
      const start = Date.now();
      await lit(t, t.at(1, 0, 0), 2000);
      const delay = (Date.now() - start) / 1000;
      t.check("delay 4 lights the lamp after about 0.4 s", delay > 0.25 && delay < 1.0, delay);
      await t.setblock(t.at(-3, 0, 3), "minecraft:repeater[facing=west]");
      await t.setblock(t.at(-3, 0, 2), "minecraft:repeater[facing=north]");
      await on(t, t.at(-3, 0, 1));
      t.check("a repeater powered from the side locks", await waitState(t, t.at(-3, 0, 3), "minecraft:repeater[locked=true]", 1000, 50));
      await on(t, t.at(-4, 0, 3));
      await t.sleep(400);
      t.check("and ignores its input while locked", await t.isBlock(t.at(-3, 0, 3), "minecraft:repeater[powered=false]"));
    },
  },

  "comparator": {
    name: "Comparators",
    description: "A comparator passes its rear signal unless the side is stronger (compare), or rear minus side (subtract), and reads how full a container is.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:comparator[facing=west,mode=compare]");
      await t.setblock(t.at(1, 0, 0), "minecraft:redstone_wire");
      await t.fill(t.at(0, 0, 1), t.at(0, 0, 2), "minecraft:redstone_wire");
      await on(t, t.at(0, 0, 3));
      await on(t, t.at(-1, 0, 0));
      t.check("compare: 15 out", await t.until(async () => (await power(t, t.at(1, 0, 0))) === 15, { timeout: 2000 }), await power(t, t.at(1, 0, 0)));
      await t.setblock(t.at(0, 0, 0), "minecraft:comparator[facing=west,mode=subtract]");
      t.check("subtract: 15 - 14 = 1", await t.until(async () => (await power(t, t.at(1, 0, 0))) === 1, { timeout: 2000 }), await power(t, t.at(1, 0, 0)));
      const c = t.at(-3, 0, -3);
      const stacks = Array.from({ length: 27 }, (_, i) => `{Slot:${i}b,id:"minecraft:cobblestone",count:64}`).join(",");
      await t.cmd(`/setblock ${coords(c)} minecraft:chest{Items:[${stacks}]}`);
      await t.setblock(t.at(-2, 0, -3), "minecraft:comparator[facing=west]");
      await t.setblock(t.at(-1, 0, -3), "minecraft:redstone_wire");
      t.check("a full chest reads 15", await t.until(async () => (await power(t, t.at(-1, 0, -3))) === 15, { timeout: 2000 }));
      await t.cmd(`/setblock ${coords(c)} minecraft:chest{Items:[{Slot:0b,id:"minecraft:cobblestone",count:64}]}`);
      await t.setblock(t.at(-2, 0, -3), "minecraft:comparator[facing=west]", { mode: "replace" });
      t.check("one stack in a chest reads 1", await t.until(async () => (await power(t, t.at(-1, 0, -3))) === 1, { timeout: 2000 }));
    },
  },

  "levers": {
    name: "Strong and weak power",
    description: "A lever powers the block it is on strongly, so wire on the far side of that block is powered; wire only powers a block weakly.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:stone");
      await t.setblock(t.at(-1, 0, 0), "minecraft:lever[face=wall,facing=west,powered=true]");
      await t.setblock(t.at(1, 0, 0), "minecraft:redstone_wire");
      t.check("wire beyond the lever's block is powered (strong power)", await t.until(async () => (await power(t, t.at(1, 0, 0))) === 15, { timeout: 2000 }));
      await t.setblock(t.at(0, 0, 3), "minecraft:stone");
      await t.fill(t.at(-3, 0, 3), t.at(-1, 0, 3), "minecraft:redstone_wire");
      await on(t, t.at(-4, 0, 3));
      await t.setblock(t.at(1, 0, 3), "minecraft:redstone_wire");
      await t.sleep(400);
      t.equal("wire into a block does not power wire beyond it (weak power)", await power(t, t.at(1, 0, 3)), 0);
    },
  },

  "buttons": {
    name: "Buttons and arrows",
    description: "An arrow stuck in a wooden button keeps it pressed; stone buttons ignore arrows.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(4, 0, -1), t.at(4, 2, 1), "minecraft:stone");
      await t.setblock(t.at(3, 1, 0), "minecraft:oak_button[face=wall,facing=west]");
      await t.cmd(`/summon minecraft:arrow ${t.at(0, 1, 0).x + 0.5} ${t.center.y + 1.2} ${t.center.z + 0.5} {Motion:[1.5,0.0,0.0]}`);
      t.check("an arrow presses the wooden button", await waitState(t, t.at(3, 1, 0), "minecraft:oak_button[powered=true]", 2000, 50));
      await t.sleep(2000);
      t.check("and keeps it pressed while it stays", await t.isBlock(t.at(3, 1, 0), "minecraft:oak_button[powered=true]"));
      await t.cmd("/kill @e[type=minecraft:arrow]");
    },
  },

  "pressure-plates": {
    name: "Pressure plates",
    description: "Plates are pressed by entities; weighted plates give a signal by how many (light: one level each; heavy: one per ten).",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_pressure_plate");
      await t.summon("minecraft:pig", t.at(2, 0, 0), '{NoAI:1b,Tags:["pp1"]}');
      t.onCleanup(() => t.cmd("/kill @e[tag=pp1]"));
      t.check("a mob presses a wooden plate", await waitState(t, t.at(2, 0, 0), "minecraft:oak_pressure_plate[powered=true]", 2000));
      const p = t.at(-2, 0, 0);
      await t.setblock(p, "minecraft:light_weighted_pressure_plate");
      for (let i = 0; i < 5; i++) await t.cmd(`/summon minecraft:item ${p.x + 0.5} ${p.y + 0.2} ${p.z + 0.5} {Item:{id:"minecraft:stone",count:1},PickupDelay:32767,Motion:[0.0,0.0,0.0]}`);
      t.check("five items on a light plate give power 5", await waitState(t, p, "minecraft:light_weighted_pressure_plate[power=5]", 2000));
      await t.cmd("/kill @e[type=minecraft:item]");
    },
  },

  "observer": {
    name: "Observers",
    description: "An observer sends a 2-tick pulse out of its back when the block it faces changes.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:observer[facing=west]");
      if (t.before("1.21")) {
        const lamp = await lampPulses(t, bot, t.at(1, 0, 0));
        await t.setblock(t.at(-1, 0, 0), "minecraft:stone");
        await t.sleep(1000);
        t.equal("a change in front pulses the lamp behind it once", lamp.stop(), 1);
        return;
      }
      await t.setblock(t.at(1, 0, 0), "minecraft:copper_bulb[lit=false]");
      await t.sleep(400);
      await t.setblock(t.at(-1, 0, 0), "minecraft:stone");
      t.check("a change in front pulses the bulb behind it", await waitState(t, t.at(1, 0, 0), "minecraft:copper_bulb[lit=true]", 2000, 50));
      await t.sleep(300);
      t.check("once (a single pulse toggles it once)", await t.isBlock(t.at(1, 0, 0), "minecraft:copper_bulb[lit=true]"));
    },
  },

  "piston": {
    name: "Pistons",
    description: "A powered piston extends (extended=true) and pushes the blocks in front of it one block.",
    weight: 0.4,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:piston[facing=east]");
      await t.setblock(t.at(1, 0, 0), "minecraft:oak_planks");
      await on(t, t.at(-1, 0, 0));
      t.check("it extends", await waitState(t, t.at(0, 0, 0), "minecraft:piston[extended=true]", 2000, 50));
      t.check("pushing the block along", await waitState(t, t.at(2, 0, 0), "minecraft:oak_planks", 2000, 50));
      t.check("its head in between", await t.isBlock(t.at(1, 0, 0), "minecraft:piston_head"));
    },
  },

  "sticky-piston": {
    name: "Sticky pistons",
    description: "A sticky piston pulls the block in front of it back when it retracts.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:sticky_piston[facing=east]");
      await t.setblock(t.at(1, 0, 0), "minecraft:oak_planks");
      await on(t, t.at(-1, 0, 0));
      await waitState(t, t.at(2, 0, 0), "minecraft:oak_planks", 2000, 50);
      await off(t, t.at(-1, 0, 0));
      t.check("the block comes back when it retracts", await waitState(t, t.at(1, 0, 0), "minecraft:oak_planks", 2000, 50));
      t.check("and the piston is retracted", await t.isBlock(t.at(0, 0, 0), "minecraft:sticky_piston[extended=false]"));
    },
  },

  "slime-honey-movement": {
    name: "Slime and honey with pistons",
    description: "Slime and honey blocks drag the blocks touching them along, but do not stick to each other.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 1, 0), "minecraft:sticky_piston[facing=east]");
      await t.setblock(t.at(1, 1, 0), "minecraft:slime_block");
      await t.setblock(t.at(1, 2, 0), "minecraft:oak_planks");
      await t.setblock(t.at(1, 1, 1), "minecraft:honey_block");
      await on(t, t.at(-1, 1, 0));
      t.check("the block on top of the slime moves with it", await waitState(t, t.at(2, 2, 0), "minecraft:oak_planks", 2000, 50));
      t.check("the honey beside it does not", await t.isBlock(t.at(1, 1, 1), "minecraft:honey_block"));
    },
  },

  "push-limits-immovables": {
    name: "Push limit and immovable blocks",
    description: "A piston pushes at most 12 blocks, and cannot push obsidian or block entities like chests.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-7, 0, 0), "minecraft:piston[facing=east]");
      await t.fill(t.at(-6, 0, 0), t.at(6, 0, 0), "minecraft:oak_planks");
      await on(t, t.at(-8, 0, 0));
      await t.sleep(500);
      t.check("13 blocks: it does not extend", await t.isBlock(t.at(-7, 0, 0), "minecraft:piston[extended=false]"));
      await t.setblock(t.at(-7, 0, 3), "minecraft:piston[facing=east]");
      await t.setblock(t.at(-6, 0, 3), "minecraft:obsidian");
      await on(t, t.at(-8, 0, 3));
      await t.sleep(500);
      t.check("obsidian: it does not extend", await t.isBlock(t.at(-7, 0, 3), "minecraft:piston[extended=false]"));
      await t.setblock(t.at(-7, 0, -3), "minecraft:piston[facing=east]");
      await t.setblock(t.at(-6, 0, -3), "minecraft:chest");
      await on(t, t.at(-8, 0, -3));
      await t.sleep(500);
      t.check("a chest: it does not extend", await t.isBlock(t.at(-7, 0, -3), "minecraft:piston[extended=false]"));
    },
  },

  "quasi-connectivity": {
    name: "Quasi-connectivity",
    description: "Pistons are also powered by whatever would power the block above them, once they get a block update.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:piston[facing=east]");
      await on(t, t.at(-1, 1, 0));
      await t.sleep(400);
      t.check("power next to the space above does nothing yet", await t.isBlock(t.at(0, 0, 0), "minecraft:piston[extended=false]"));
      await t.setblock(t.at(0, 0, -1), "minecraft:stone");
      t.check("a block update makes it extend", await waitState(t, t.at(0, 0, 0), "minecraft:piston[extended=true]", 2000, 50));
    },
  },

  "redstone-lamp": {
    name: "Redstone lamps",
    description: "A lamp lights as soon as it is powered and goes out 4 ticks after the power goes.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:redstone_lamp");
      await on(t, t.at(-1, 0, 0));
      t.check("powered, it lights", await lit(t, t.at(0, 0, 0)));
      await off(t, t.at(-1, 0, 0));
      t.check("unpowered, it goes out", await waitState(t, t.at(0, 0, 0), "minecraft:redstone_lamp[lit=false]", 1500, 50));
    },
  },

  "daylight-detector": {
    name: "Daylight detectors",
    description: "A daylight detector gives a signal by the sky light (strong at noon); inverted it gives the opposite.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.cmd("/time set noon");
      await t.setblock(t.at(0, 0, 0), "minecraft:daylight_detector");
      await t.setblock(t.at(-3, 0, 0), "minecraft:daylight_detector[inverted=true]");
      t.check("at noon it gives a strong signal", await t.until(async () => {
        for (let p = 12; p <= 15; p++) if (await t.isBlock(t.at(0, 0, 0), `minecraft:daylight_detector[power=${p}]`)) return true;
        return false;
      }, { timeout: 3000 }));
      t.check("inverted it gives none", await t.until(async () => t.isBlock(t.at(-3, 0, 0), "minecraft:daylight_detector[power=0]"), { timeout: 3000 }));
    },
  },

  "target-block": {
    name: "Target blocks",
    description: "A projectile hitting a target block gives a signal, stronger nearer the centre.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-6, 0, 6));
      await t.setblock(t.at(4, 1, 0), "minecraft:target");
      await t.setblock(t.at(4, 0, 0), "minecraft:redstone_lamp");
      await t.cmd(`/summon minecraft:arrow ${t.at(0, 1, 0).x + 0.5} ${t.center.y + 1.5} ${t.center.z + 0.5} {Motion:[1.5,0.0,0.0]}`);
      t.check("an arrow makes it give a signal", await t.until(async () => !(await t.isBlock(t.at(4, 1, 0), "minecraft:target[power=0]")), { timeout: 2000, interval: 50 }));
      t.check("lighting the lamp under it", await lit(t, t.at(4, 0, 0), 1000));
      await t.cmd("/kill @e[type=minecraft:arrow]");
    },
  },

  "tripwire": {
    name: "Tripwire",
    description: "An entity on string between two hooks trips them (powered=true).",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(-2, 0, 0), "minecraft:tripwire_hook[facing=east,attached=true]");
      await t.fill(t.at(-1, 0, 0), t.at(1, 0, 0), "minecraft:tripwire[attached=true,east=true,west=true]");
      await t.setblock(t.at(2, 0, 0), "minecraft:tripwire_hook[facing=west,attached=true]");
      await t.sleep(300);
      await t.cmd(`/summon minecraft:item ${t.center.x + 0.5} ${t.center.y + 0.3} ${t.center.z + 0.5} {Item:{id:"minecraft:stone",count:1},PickupDelay:32767}`);
      t.check("the hooks are tripped", await waitState(t, t.at(-2, 0, 0), "minecraft:tripwire_hook[powered=true]", 2000, 50));
      await t.cmd("/kill @e[type=minecraft:item]");
    },
  },

  "trapped-chest-signal": {
    name: "Trapped chests",
    description: "A trapped chest gives a signal while open, one level per viewer.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:trapped_chest[facing=west]");
      await t.setblock(t.at(3, 0, 0), "minecraft:redstone_wire");
      await bot.lookAt(t.at(2, 0, 0).offset(0.5, 1, 0.5), true);
      placeRaw(bot, t.at(2, 0, 0), FACE.up);
      t.check("opening it powers the wire beside it (1 viewer: 1)", await t.until(async () => (await power(t, t.at(3, 0, 0))) === 1, { timeout: 2000 }), await power(t, t.at(3, 0, 0)));
    },
  },

  "lectern-signal": {
    name: "Lectern comparator output",
    description: "A comparator reads a lectern's book: the further through the book, the stronger.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const l = t.at(-1, 0, 0);
      await t.cmd(`/setblock ${coords(l)} minecraft:lectern[facing=north,has_book=true]{Book:{id:"minecraft:written_book",count:1,components:{"minecraft:written_book_content":{title:"p",author:"t",pages:["a","b","c"]}}},Page:2}`);
      await t.setblock(t.at(0, 0, 0), "minecraft:comparator[facing=west]");
      await t.setblock(t.at(1, 0, 0), "minecraft:redstone_wire");
      t.check("the last page of three reads 15", await t.until(async () => (await power(t, t.at(1, 0, 0))) === 15, { timeout: 2000 }), await power(t, t.at(1, 0, 0)));
    },
  },

  "jukebox-signal": {
    name: "Jukebox comparator output",
    description: "A comparator reads the disc playing in a jukebox (each disc its own level: cat gives 2).",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      await t.cmd(`/setblock ${coords(t.at(-1, 0, 0))} minecraft:jukebox[has_record=true]{RecordItem:{id:"minecraft:music_disc_cat",count:1}}`);
      await t.setblock(t.at(0, 0, 0), "minecraft:comparator[facing=west]");
      await t.setblock(t.at(1, 0, 0), "minecraft:redstone_wire");
      t.check("cat reads 2", await t.until(async () => (await power(t, t.at(1, 0, 0))) === 2, { timeout: 2000 }), await power(t, t.at(1, 0, 0)));
    },
  },

  "powered-rails": {
    name: "Powered rails",
    description: "Powered rails pass power along up to 8 rails and push minecarts.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.fill(t.at(-4, 0, 0), t.at(6, 0, 0), "minecraft:powered_rail[shape=east_west]");
      await on(t, t.at(-4, -1, 0));
      t.check("8 rails along are powered", await waitState(t, t.at(4, 0, 0), "minecraft:powered_rail[powered=true]", 2000, 50));
      t.check("the 10th is not", await t.isBlock(t.at(6, 0, 0), "minecraft:powered_rail[powered=false]"));
      await t.tp(t.bots.get("A"), t.at(-8, 0, 8));
      await t.summon("minecraft:minecart", t.at(-2, 0, 0), '{Tags:["pr1"]}');
      const x = async () => Number((await t.cmd("/data get entity @e[tag=pr1,limit=1] Pos[0]")).text.match(/-?\d+\.\d+/)?.[0]);
      const x0 = await x();
      await t.cmd("/data merge entity @e[tag=pr1,limit=1] {Motion:[0.1,0.0,0.0]}");
      await t.sleep(1000);
      const moved = (await x()) - x0;
      t.check("and boost a minecart along (over 3 blocks in a second)", moved > 3, moved);
      await t.cmd("/kill @e[type=minecraft:minecart]");
    },
  },

  "detector-rails": {
    name: "Detector rails",
    description: "A detector rail gives a signal while a minecart is on it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:detector_rail");
      await t.summon("minecraft:minecart", t.at(0, 0, 0), "");
      t.check("a minecart on it powers it", await waitState(t, t.at(0, 0, 0), "minecraft:detector_rail[powered=true]", 2000, 50));
      await t.cmd("/kill @e[type=minecraft:minecart]");
    },
  },

  "activator-rails": {
    name: "Activator rails",
    description: "A powered activator rail sets off TNT minecarts passing over it.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.setblock(t.at(3, 0, 0), "minecraft:activator_rail[powered=true]");
      await on(t, t.at(3, -1, 0));
      const blasts = t.capture(bot, ["explosion"]);
      await t.summon("minecraft:tnt_minecart", t.at(3, 0, 0), "");
      t.check("the TNT minecart explodes", await t.until(() => blasts.first("explosion"), { timeout: 6000 }));
      blasts.stop();
    },
  },

  "tnt-ignition": {
    name: "TNT ignition by redstone",
    description: "Powering TNT (here with a lever placed already on) primes it.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      const spawns = t.capture(bot, ["spawn_entity"]);
      await t.setblock(t.at(4, 0, 0), "minecraft:tnt");
      await t.setblock(t.at(4, 0, 1), "minecraft:lever[face=floor,facing=north,powered=true]");
      t.check("the TNT is primed", await t.until(() => spawns.first("spawn_entity", d => d.type === t.data.entitiesByName.tnt.id), { timeout: 2000 }));
      spawns.stop();
    },
  },

  "dispenser-activation": {
    name: "Dispenser activation",
    description: "Dispensers and droppers fire once on each rising edge of power, not continuously.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-6, 0, 6));
      await t.cmd(`/setblock ${coords(t.at(0, 0, 0))} minecraft:dropper[facing=east]{Items:[{Slot:0b,id:"minecraft:stone",count:10}]}`);
      await on(t, t.at(0, 1, 0));
      await t.sleep(1500);
      t.equal("held power drops one item", await countEntities(t, "type=minecraft:item"), 1);
      await off(t, t.at(0, 1, 0));
      await on(t, t.at(0, 1, 0));
      await t.sleep(600);
      const left = Number((await t.cmd(`/data get block ${coords(t.at(0, 0, 0))} Items[0].count`)).text.match(/(\d+)\)?\s*$/)?.[1]);
      t.equal("a second pulse drops another", left, 8);
      await t.cmd("/kill @e[type=minecraft:item]");
    },
  },

  "note-block-trigger": {
    name: "Note blocks and redstone",
    description: "A note block plays once each time it is powered.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:note_block");
      const events = t.capture(bot, ["block_action"]);
      await on(t, t.at(3, 0, 0));
      t.check("powering it plays it", await t.until(() => events.first("block_action", d => d.location.x === t.at(2, 0, 0).x), { timeout: 2000 }));
      t.check("and it shows powered", await t.isBlock(t.at(2, 0, 0), "minecraft:note_block[powered=true]"));
      events.stop();
    },
  },

  "powered-doors": {
    name: "Powered doors",
    description: "Powering a door, trapdoor or gate opens it (iron ones included) and removing the power shuts it.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(2, 0, 0), "minecraft:iron_door[half=lower,facing=west]");
      await t.setblock(t.at(2, 1, 0), "minecraft:iron_door[half=upper,facing=west]");
      await on(t, t.at(2, 0, 1));
      t.check("power opens an iron door", await waitState(t, t.at(2, 0, 0), "minecraft:iron_door[open=true]", 2000, 50));
      await off(t, t.at(2, 0, 1));
      t.check("and shuts it again", await waitState(t, t.at(2, 0, 0), "minecraft:iron_door[open=false]", 2000, 50));
      await t.setblock(t.at(-2, 0, 0), "minecraft:iron_trapdoor");
      await on(t, t.at(-2, 0, 1));
      t.check("power opens an iron trapdoor", await waitState(t, t.at(-2, 0, 0), "minecraft:iron_trapdoor[open=true]", 2000, 50));
    },
  },

  "copper-bulb": {
    name: "Copper bulbs",
    description: "A copper bulb toggles on each rising edge of power and holds its state.",
    weight: 0.2,
    since: "1.21",
    async run(t) {
      await t.bot("A");
      await t.setblock(t.at(0, 0, 0), "minecraft:copper_bulb[lit=false]");
      await on(t, t.at(1, 0, 0));
      t.check("the first pulse turns it on", await waitState(t, t.at(0, 0, 0), "minecraft:copper_bulb[lit=true]", 1500, 50));
      await off(t, t.at(1, 0, 0));
      await t.sleep(300);
      t.check("it stays on without power", await t.isBlock(t.at(0, 0, 0), "minecraft:copper_bulb[lit=true]"));
      await on(t, t.at(1, 0, 0));
      t.check("the next pulse turns it off", await waitState(t, t.at(0, 0, 0), "minecraft:copper_bulb[lit=false]", 1500, 50));
    },
  },

  "crafter-redstone": {
    name: "Crafters and redstone",
    description: "A pulse makes a crafter craft its grid's recipe and eject the result.",
    weight: 0.2,
    since: "1.21",
    async run(t) {
      const bot = await t.bot("A");
      await t.tp(bot, t.at(-8, 0, 8));
      await t.cmd(`/setblock ${coords(t.at(0, 0, 0))} minecraft:crafter[orientation=east_up]{Items:[{Slot:0b,id:"minecraft:oak_log",count:1}]}`);
      await on(t, t.at(-1, 0, 0));
      t.check("it crafts planks and ejects them", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:oak_planks"}}')) >= 1, { timeout: 3000 }));
      await t.cmd("/kill @e[type=minecraft:item]");
    },
  },

  "sculk-sensor-signal": {
    name: "Sculk sensor frequencies",
    description: "A comparator behind a sculk sensor reads the frequency of the last vibration (a block placed: 13).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(4, 0, 0), "minecraft:sculk_sensor");
      await t.setblock(t.at(5, 0, 0), "minecraft:comparator[facing=west]");
      await t.setblock(t.at(6, 0, 0), "minecraft:redstone_wire");
      await t.sleep(2500);
      await t.cmd("/item replace entity @s weapon.mainhand with minecraft:stone 4", { bot });
      await t.tp(bot, t.at(0, 0, 1).offset(0.5, 0, 0.5));
      await t.sleep(3000);
      await bot.lookAt(t.at(1, -1, 0).offset(0.5, 1, 0.5), true);
      placeRaw(bot, t.at(1, -1, 0), FACE.up);
      t.check("the comparator reads 13", await t.until(async () => t.isBlock(t.at(6, 0, 0), "minecraft:redstone_wire[power=13]"), { timeout: 3000, interval: 50 }), await power(t, t.at(6, 0, 0)));
    },
  },

  "lightning-rod": {
    name: "Lightning rods",
    description: "A lightning rod struck by lightning gives a full signal for a moment.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A");
      await t.setblock(t.at(3, 0, 0), "minecraft:lightning_rod");
      if (t.before("1.21")) {
        const lamp = await lampPulses(t, bot, t.at(4, 0, 0));
        await t.cmd(`/summon minecraft:lightning_bolt ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5}`);
        t.check("the rod's pulse lights the lamp beside it", await t.until(() => lamp.count() > 0, { timeout: 2000 }));
        lamp.stop();
        await t.fill(t.at(1, 0, -2), t.at(5, 2, 2), "minecraft:air");
        return;
      }
      await t.setblock(t.at(4, 0, 0), "minecraft:copper_bulb[lit=false]");
      await t.cmd(`/summon minecraft:lightning_bolt ${t.at(3, 0, 0).x + 0.5} ${t.center.y + 1} ${t.center.z + 0.5}`);
      t.check("the rod's pulse toggles the bulb beside it", await waitState(t, t.at(4, 0, 0), "minecraft:copper_bulb[lit=true]", 2000, 50));
      await t.fill(t.at(1, 0, -2), t.at(5, 2, 2), "minecraft:air");
    },
  },
});
