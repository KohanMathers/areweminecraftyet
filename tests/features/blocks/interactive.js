const { section } = require("../../lib/define");
const { placeRaw, FACE } = require("../../lib/play");
const { open } = require("../../lib/blocks");
const { waitState, coords, countEntities } = require("../../lib/world");

async function use(t, bot, pos, face = FACE.up) {
  await bot.lookAt(pos.offset(0.5, face === FACE.up ? 1 : 0.5, 0.5), true);
  placeRaw(bot, pos, face);
  await t.sleep(250);
}

async function holding(t, bot, item) {
  await t.cmd(`/item replace entity @s weapon.mainhand with ${item}`, { bot });
  await t.sleep(250);
}

module.exports = section("blocks", "interactive", {
  "doors-trapdoors-gates": {
    name: "Doors, trapdoors and gates",
    description: "Using a wooden door opens both halves, trapdoors and fence gates toggle, and iron doors do not open by hand.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_door[half=lower,facing=west]");
      await t.setblock(t.at(2, 1, 0), "minecraft:oak_door[half=upper,facing=west]");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("the door opens", await waitState(t, t.at(2, 0, 0), "minecraft:oak_door[open=true]", 2000));
      t.check("both halves", await t.isBlock(t.at(2, 1, 0), "minecraft:oak_door[open=true]"));
      await t.setblock(t.at(-2, 0, 0), "minecraft:iron_door[half=lower,facing=east]");
      await t.setblock(t.at(-2, 1, 0), "minecraft:iron_door[half=upper,facing=east]");
      await use(t, bot, t.at(-2, 0, 0), FACE.east);
      await t.sleep(300);
      t.check("an iron door stays shut", await t.isBlock(t.at(-2, 0, 0), "minecraft:iron_door[open=false]"));
      await t.setblock(t.at(0, 0, 2), "minecraft:oak_trapdoor[facing=north]");
      await use(t, bot, t.at(0, 0, 2));
      t.check("a trapdoor opens", await waitState(t, t.at(0, 0, 2), "minecraft:oak_trapdoor[open=true]", 2000));
      await t.setblock(t.at(0, 0, -2), "minecraft:oak_fence_gate[facing=south]");
      await use(t, bot, t.at(0, 0, -2));
      t.check("a fence gate opens", await waitState(t, t.at(0, 0, -2), "minecraft:oak_fence_gate[open=true]", 2000));
    },
  },

  "buttons-levers": {
    name: "Buttons and levers",
    description: "A lever toggles powered; a stone button powers for 20 ticks and a wooden one for 30, then pops back.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:lever[face=floor,facing=west]");
      await use(t, bot, t.at(2, 0, 0));
      t.check("the lever turns on", await waitState(t, t.at(2, 0, 0), "minecraft:lever[powered=true]", 2000));
      await use(t, bot, t.at(2, 0, 0));
      t.check("and off again", await waitState(t, t.at(2, 0, 0), "minecraft:lever[powered=false]", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:stone_button[face=floor,facing=east]");
      await use(t, bot, t.at(-2, 0, 0));
      const pressed = Date.now();
      t.check("a stone button presses", await waitState(t, t.at(-2, 0, 0), "minecraft:stone_button[powered=true]", 1000, 50));
      await waitState(t, t.at(-2, 0, 0), "minecraft:stone_button[powered=false]", 3000, 50);
      const held = (Date.now() - pressed) / 1000;
      t.check("and pops back after about a second (20 ticks)", held > 0.7 && held < 1.6, held);
      await t.setblock(t.at(0, 0, 2), "minecraft:oak_button[face=floor,facing=north]");
      await use(t, bot, t.at(0, 0, 2));
      const w = Date.now();
      await waitState(t, t.at(0, 0, 2), "minecraft:oak_button[powered=true]", 1000, 50);
      await waitState(t, t.at(0, 0, 2), "minecraft:oak_button[powered=false]", 3000, 50);
      const wood = (Date.now() - w) / 1000;
      t.check("a wooden button stays down for about 1.5 s (30 ticks)", wood > 1.2 && wood < 2.1, wood);
    },
  },

  "signs": {
    name: "Signs",
    description: "Placing a sign opens its editor (Open Sign Editor); the text sent back is stored and shown to others; dye colours it, glow ink makes it glow, and honeycomb waxes it against editing.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const editor = t.capture(bot, ["open_sign_entity"]);
      await holding(t, bot, "minecraft:oak_sign");
      await use(t, bot, t.at(2, -1, 0));
      const opened = await t.until(() => editor.first("open_sign_entity"), { timeout: 2000 });
      t.check("the sign editor opens", !!opened);
      const s = t.at(2, 0, 0);
      bot._client.write("update_sign", { location: { x: s.x, y: s.y, z: s.z }, isFrontText: true, text1: "parity", text2: "sign", text3: "", text4: "" });
      t.check("the text is stored", await t.until(async () => (await t.cmd(`/data get block ${coords(s)} front_text.messages[0]`)).text.includes("parity"), { timeout: 2000 }));
      await holding(t, bot, "minecraft:red_dye");
      await use(t, bot, s, FACE.west);
      t.check("dye colours it", await t.until(async () => (await t.cmd(`/data get block ${coords(s)} front_text.color`)).text.includes("red"), { timeout: 2000 }));
      await holding(t, bot, "minecraft:glow_ink_sac");
      await use(t, bot, s, FACE.west);
      t.check("glow ink makes it glow", await t.until(async () => (await t.cmd(`/data get block ${coords(s)} front_text.has_glowing_text`)).text.includes("1b"), { timeout: 2000 }));
      await holding(t, bot, "minecraft:honeycomb");
      await use(t, bot, s, FACE.west);
      t.check("honeycomb waxes it", await t.until(async () => (await t.cmd(`/data get block ${coords(s)} is_waxed`)).text.includes("1b"), { timeout: 2000 }));
      bot._client.write("update_sign", { location: { x: s.x, y: s.y, z: s.z }, isFrontText: true, text1: "changed", text2: "", text3: "", text4: "" });
      await t.sleep(500);
      t.check("and then edits are refused", (await t.cmd(`/data get block ${coords(s)} front_text.messages[0]`)).text.includes("parity"));
      editor.stop();
    },
  },

  "beds": {
    name: "Beds",
    description: "Placing a bed item places both halves (foot and head); breaking one half removes the other.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await holding(t, bot, "minecraft:red_bed");
      await bot.look(-Math.PI / 2, 0.5, true);
      await use(t, bot, t.at(2, -1, 0));
      t.check("the foot is placed", await waitState(t, t.at(2, 0, 0), "minecraft:red_bed[part=foot]", 2000));
      t.check("with the head beyond it", await t.isBlock(t.at(3, 0, 0), "minecraft:red_bed[part=head]"));
      await t.cmd(`/setblock ${coords(t.at(3, 0, 0))} minecraft:air`);
      t.check("breaking the head removes the foot", await waitState(t, t.at(2, 0, 0), "minecraft:air", 2000));
    },
  },

  "note-blocks": {
    name: "Note blocks",
    description: "Using a note block raises its note and plays it (Block Event to clients); its instrument comes from the block below.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, -1, 0), "minecraft:gold_block");
      await t.setblock(t.at(2, 0, 0), "minecraft:note_block");
      t.check("on gold it is a bell", await waitState(t, t.at(2, 0, 0), "minecraft:note_block[instrument=bell]", 2000));
      const events = t.capture(bot, ["block_action"]);
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("using it raises the note to 1", await waitState(t, t.at(2, 0, 0), "minecraft:note_block[note=1]", 2000));
      t.check("and plays it (Block Event)", await t.until(() => events.first("block_action", d => d.location.x === t.at(2, 0, 0).x), { timeout: 2000 }));
      events.stop();
    },
  },

  "bell": {
    name: "Bells",
    description: "Ringing a bell (using it or hitting it) sends a Block Event and makes nearby raiders glow.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:bell[attachment=floor,facing=west]");
      const events = t.capture(bot, ["block_action"]);
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("it rings (Block Event)", await t.until(() => events.first("block_action", d => d.location.x === t.at(2, 0, 0).x), { timeout: 2000 }));
      events.stop();
    },
  },

  "jukebox": {
    name: "Jukeboxes",
    description: "A music disc put in a jukebox plays (has_record=true) and is ejected again when it is used.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:jukebox");
      await holding(t, bot, "minecraft:music_disc_cat");
      await use(t, bot, t.at(2, 0, 0));
      t.check("the disc goes in", await waitState(t, t.at(2, 0, 0), "minecraft:jukebox[has_record=true]", 2000));
      await holding(t, bot, "minecraft:air");
      await use(t, bot, t.at(2, 0, 0));
      t.check("and is ejected", await waitState(t, t.at(2, 0, 0), "minecraft:jukebox[has_record=false]", 2000));
      t.check("as an item", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:music_disc_cat"}}')) >= 1, { timeout: 2000 }));
    },
  },

  "lectern": {
    name: "Lecterns",
    description: "A book placed on a lectern stays there (has_book=true), and using it opens the lectern menu for reading.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:lectern[facing=west]");
      await holding(t, bot, 'minecraft:written_book[written_book_content={title:"Parity",author:"tests",pages:["one","two"]}]');
      await use(t, bot, t.at(2, 0, 0));
      t.check("the book is placed", await waitState(t, t.at(2, 0, 0), "minecraft:lectern[has_book=true]", 2000));
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("using it opens the lectern menu", win?.menu, "lectern");
      win?.close();
    },
  },

  "flower-pots": {
    name: "Flower pots",
    description: "Using a flower on an empty pot pots it; using an empty hand takes it back.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:flower_pot");
      await holding(t, bot, "minecraft:poppy");
      await use(t, bot, t.at(2, 0, 0));
      t.check("the poppy is potted", await waitState(t, t.at(2, 0, 0), "minecraft:potted_poppy", 2000));
      await holding(t, bot, "minecraft:air");
      await use(t, bot, t.at(2, 0, 0));
      t.check("and taken back", await waitState(t, t.at(2, 0, 0), "minecraft:flower_pot", 2000));
    },
  },

  "cake": {
    name: "Cake",
    description: "A hungry player using a cake eats a slice (bites goes up, 2 food); the seventh slice removes it.",
    weight: 0.2,
    timeout: 60000,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/effect clear @s", { bot });
      await t.cmd("/effect give @s minecraft:hunger 20 255 true", { bot });
      await t.until(() => bot.food <= 14, { timeout: 15000 });
      await t.cmd("/effect clear @s minecraft:hunger", { bot });
      await t.setblock(t.at(2, 0, 0), "minecraft:cake[bites=5]");
      const food = bot.food;
      await use(t, bot, t.at(2, 0, 0));
      t.check("a slice is eaten", await waitState(t, t.at(2, 0, 0), "minecraft:cake[bites=6]", 2000));
      t.check("for 2 food", await t.until(() => bot.food === food + 2, { timeout: 2000 }), { before: food, after: bot.food });
      await use(t, bot, t.at(2, 0, 0));
      t.check("the last slice removes the cake", await waitState(t, t.at(2, 0, 0), "minecraft:air", 2000));
    },
  },

  "composter": {
    name: "Composters",
    description: "Compostable items raise a composter's level (a pie always does); a full composter becomes ready and gives bone meal.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:composter[level=0]");
      await holding(t, bot, "minecraft:pumpkin_pie 3");
      await use(t, bot, t.at(2, 0, 0));
      t.check("a pumpkin pie raises the level", await waitState(t, t.at(2, 0, 0), "minecraft:composter[level=1]", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:composter[level=7]");
      t.check("a full composter becomes ready (level 8)", await waitState(t, t.at(-2, 0, 0), "minecraft:composter[level=8]", 3000));
      await use(t, bot, t.at(-2, 0, 0));
      t.check("and gives bone meal", await t.until(async () => (await countEntities(t, 'type=minecraft:item,nbt={Item:{id:"minecraft:bone_meal"}}')) >= 1, { timeout: 2000 }));
    },
  },

  "cauldrons": {
    name: "Cauldrons",
    description: "Buckets fill cauldrons (water level 3, lava, powder snow) and empty them; bottles take a level of water at a time.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:cauldron");
      await holding(t, bot, "minecraft:water_bucket");
      await use(t, bot, t.at(2, 0, 0));
      t.check("a water bucket fills it to level 3", await waitState(t, t.at(2, 0, 0), "minecraft:water_cauldron[level=3]", 2000));
      await holding(t, bot, "minecraft:glass_bottle");
      await use(t, bot, t.at(2, 0, 0));
      t.check("a bottle takes one level", await waitState(t, t.at(2, 0, 0), "minecraft:water_cauldron[level=2]", 2000));
      await t.setblock(t.at(-2, 0, 0), "minecraft:cauldron");
      await holding(t, bot, "minecraft:lava_bucket");
      await use(t, bot, t.at(-2, 0, 0));
      t.check("a lava bucket makes a lava cauldron", await waitState(t, t.at(-2, 0, 0), "minecraft:lava_cauldron", 2000));
      await holding(t, bot, "minecraft:bucket");
      await use(t, bot, t.at(-2, 0, 0));
      t.check("and an empty bucket takes it back", await waitState(t, t.at(-2, 0, 0), "minecraft:cauldron", 2000));
    },
  },

  "respawn-anchor": {
    name: "Respawn anchors",
    description: "Glowstone charges a respawn anchor (up to 4); in the Nether a charged anchor sets the spawn point.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:respawn_anchor[charges=0]");
      await holding(t, bot, "minecraft:glowstone 4");
      await use(t, bot, t.at(2, 0, 0));
      t.check("glowstone adds a charge", await waitState(t, t.at(2, 0, 0), "minecraft:respawn_anchor[charges=1]", 2000));
    },
  },

  "lodestone": {
    name: "Lodestones",
    description: "Using a compass on a lodestone ties it to the lodestone (lodestone_tracker).",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:lodestone");
      await holding(t, bot, "minecraft:compass");
      await use(t, bot, t.at(2, 0, 0));
      t.check("the compass tracks the lodestone", await t.until(async () => (await t.cmd("/execute if items entity @s weapon.mainhand minecraft:compass[lodestone_tracker]", { bot })).has("commands.execute.conditional.pass"), { timeout: 2000 }));
    },
  },

  "chiseled-bookshelf": {
    name: "Chiseled bookshelves",
    description: "Books go into the slot of a chiseled bookshelf that is clicked (slot_N_occupied), and come back out.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:chiseled_bookshelf[facing=west]");
      await holding(t, bot, "minecraft:book");
      await bot.lookAt(t.at(2, 0, 0).offset(0, 0.75, 0.2), true);
      bot._client.write("block_place", { hand: "main_hand", location: { x: t.at(2, 0, 0).x, y: t.at(2, 0, 0).y, z: t.at(2, 0, 0).z }, direction: FACE.west, cursorX: 0, cursorY: 0.75, cursorZ: 0.15, insideBlock: false, worldBorderHit: false, sequence: 77001 });
      t.check("the book goes into the top-left slot", await waitState(t, t.at(2, 0, 0), "minecraft:chiseled_bookshelf[slot_0_occupied=true]", 2000));
    },
  },

  "decorated-pot": {
    name: "Decorated pots",
    description: "A decorated pot takes items put into it (a stack of one kind) and wobbles.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:decorated_pot");
      await holding(t, bot, "minecraft:emerald 5");
      await use(t, bot, t.at(2, 0, 0));
      t.check("an emerald goes in", await t.until(async () => (await t.cmd(`/data get block ${coords(t.at(2, 0, 0))} item`)).text.includes("emerald"), { timeout: 2000 }));
    },
  },

  "shelf": {
    name: "Shelves",
    description: "Shelves (26.x) hold up to three items and swap them with the player's hand.",
    weight: 0.1,
    since: "1.21.9",
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:oak_shelf[facing=west]");
      await holding(t, bot, "minecraft:emerald");
      await use(t, bot, t.at(2, 0, 0), FACE.west);
      t.check("the item goes onto the shelf", await t.until(async () => (await t.cmd(`/data get block ${coords(t.at(2, 0, 0))} Items`)).text.includes("emerald"), { timeout: 2000 }));
    },
  },

  "crafter": {
    name: "Crafters",
    description: "A crafter opens its 3x3 menu; slots can be disabled (Change Container Slot State), stored in the block's data.",
    weight: 0.2,
    since: "1.21",
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:crafter[orientation=west_up]");
      const win = await open(t, bot, t.at(2, 0, 0));
      t.equal("a crafter menu", win?.menu, "crafter_3x3");
      if (!win) return;
      bot._client.write("set_slot_state", { slot_id: 4, window_id: win.id, state: false });
      t.check("disabling a slot is stored on the block", await t.until(async () => (await t.cmd(`/data get block ${coords(t.at(2, 0, 0))} disabled_slots`)).text.includes("4"), { timeout: 2000 }));
    },
  },

  "copper-golem-statue": {
    name: "Copper golem statues",
    description: "Using a copper golem statue (26.x) changes its pose.",
    weight: 0.1,
    since: "1.21.9",
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.setblock(t.at(2, 0, 0), "minecraft:copper_golem_statue[copper_golem_pose=standing,facing=west]");
      await use(t, bot, t.at(2, 0, 0));
      t.check("its pose changes", await t.until(async () => !(await t.isBlock(t.at(2, 0, 0), "minecraft:copper_golem_statue[copper_golem_pose=standing]")), { timeout: 2000 }));
    },
  },
});
