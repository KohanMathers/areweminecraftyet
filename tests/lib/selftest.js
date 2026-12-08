#!/usr/bin/env node
// Offline checks of the version layer: no server needed. `npm run selftest`

const assert = require("assert");
const versions = require("./version");
const gamerules = require("./gamerules");
const compat = require("./compat");

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      ${e.message.split("\n").join("\n      ")}`);
  }
}

test("versions compare numerically", () => {
  assert(versions.compare("1.21.11", "1.21.8") > 0);
  assert(versions.compare("26.1", "1.21.11") > 0);
  assert(versions.compare("1.21", "1.21.0") === 0);
  assert(versions.compare("1.21.x", "1.21.11") > 0);
  assert.strictEqual(versions.resolve("1.21.x"), "1.21.11");
  assert.strictEqual(versions.resolve("26.x"), "26.3");
});

test("protocol numbers name each target", () => {
  for (const v of versions.TARGETS) assert.strictEqual(versions.fromProtocol(versions.mcData(v).version.version), v);
});

test("features newer than the server are unavailable", () => {
  assert(versions.available({ since: "1.21" }, "1.21.8"));
  assert(!versions.available({ since: "1.21.9" }, "1.21.8"));
  assert(versions.available({}, "1.20.1"));
});

test("game rules keep their names from 1.21.11", () => {
  assert.strictEqual(gamerules.translate("/gamerule spawn_mobs false", "1.21.11"), "/gamerule spawn_mobs false");
});

test("game rules take their camelCase names before 1.21.11", () => {
  assert.strictEqual(gamerules.translate("/gamerule spawn_mobs false", "1.21.8"), "/gamerule doMobSpawning false");
  assert.strictEqual(gamerules.translate("/gamerule minecraft:max_entity_cramming", "1.20.1"), "/gamerule maxEntityCramming");
  assert.strictEqual(gamerules.translate("/gamerule raids false", "1.21.8"), "/gamerule disableRaids true");
  assert.strictEqual(gamerules.translate("/gamerule spawn_monsters false", "1.21.8"), null);
  assert.strictEqual(gamerules.translate("/gamerule locator_bar true", "1.20.1"), null);
  assert(gamerules.inverted("player_movement_check", "1.21.8"));
});

test("attribute ids are prefixed before 1.21.2", () => {
  assert.strictEqual(compat.translate("/attribute @s minecraft:max_health base get", "1.20.1"), "/attribute @s minecraft:generic.max_health base get");
  assert.strictEqual(compat.translate("/attribute @s minecraft:block_interaction_range base get", "1.21.1"), "/attribute @s minecraft:player.block_interaction_range base get");
  assert.strictEqual(compat.translate("/attribute @s minecraft:scale base get", "1.20.1"), null);
  assert.strictEqual(compat.translate("/attribute @s minecraft:max_health base get", "1.21.8"), "/attribute @s minecraft:max_health base get");
});

test("renamed ids take their old names", () => {
  assert.strictEqual(compat.translate("/setblock 0 0 0 minecraft:short_grass", "1.20.1"), "/setblock 0 0 0 minecraft:grass");
  assert.strictEqual(compat.translate("/give @s minecraft:iron_chain", "1.21.8"), "/give @s minecraft:chain");
  assert.strictEqual(compat.translate("/give @s minecraft:iron_chain", "1.21.11"), "/give @s minecraft:iron_chain");
  assert.strictEqual(compat.nameFor("splash_potion", "1.21.4", { entity: true }), "potion");
  assert.strictEqual(compat.nameFor("splash_potion", "1.21.4"), "splash_potion");
});

test("item components become NBT before 1.20.5", () => {
  assert.strictEqual(compat.translate('/give @s minecraft:iron_sword[damage=3,enchantments={"minecraft:sharpness":2}]', "1.20.1"),
    '/give @s minecraft:iron_sword{Damage:3,Enchantments:[{id:"minecraft:sharpness",lvl:2s}]}');
  assert.strictEqual(compat.translate('/give @s minecraft:diamond_sword[enchantments={"minecraft:sharpness":3}]', "1.21.1"),
    '/give @s minecraft:diamond_sword[enchantments={levels:{"minecraft:sharpness":3}}]');
  assert.strictEqual(compat.translate("/setblock 0 0 0 minecraft:repeater[facing=north]", "1.20.1"), "/setblock 0 0 0 minecraft:repeater[facing=north]");
  assert.strictEqual(compat.translate("/kill @e[tag=x]", "1.20.1"), "/kill @e[tag=x]");
});

test("entity equipment becomes hand and armour lists before 1.21.5", () => {
  assert.strictEqual(compat.translate('/summon minecraft:zombie 0 0 0 {equipment:{mainhand:{id:"minecraft:stick",count:1}}}', "1.20.1"),
    '/summon minecraft:zombie 0 0 0 {HandItems:[{id:"minecraft:stick",Count:1b},{}]}');
  assert.strictEqual(compat.translate('/summon minecraft:zombie 0 0 0 {equipment:{mainhand:{id:"minecraft:stick",count:1}}}', "1.21.8"),
    '/summon minecraft:zombie 0 0 0 {equipment:{mainhand:{id:"minecraft:stick",count:1}}}');
});

test("version-aware raw packets serialize on every target", () => {
  const mc = require("minecraft-protocol");
  const packets = require("./packets");
  const before = versions.version();
  try {
    for (const v of versions.TARGETS) {
      versions.setVersion(v);
      const serializer = mc.createSerializer({ state: "play", isServer: false, version: v });
      const bot = { entity: { id: 5 }, _client: { write: (name, params) => serializer.createPacketBuffer({ name, params }) } };
      packets.attack(bot, 7);
      packets.interactAt(bot, 7, { x: 0, y: 0.3, z: 0 }, { sneaking: true });
      packets.input(bot, { shift: true });
      packets.ridingJump(bot, true, 100);
      packets.position(bot, { x: 1, y: 2, z: 3 });
    }
  } finally {
    versions.setVersion(before);
  }
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
