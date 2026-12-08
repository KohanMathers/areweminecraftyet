const { section } = require("../../lib/define");
const { placeRaw, FACE } = require("../../lib/play");

function progress(t, bot) {
  const cap = t.capture(bot, ["advancements"]);
  const done = (id, criterion) => cap.of("advancements").some(d => (d.progressMapping || []).some(p =>
    p.key === id && p.value.some(c => (!criterion || c.criterionIdentifier === criterion) && c.criterionProgress !== undefined && c.criterionProgress !== null)));
  return {
    cap,
    done,
    wait: (id, criterion, timeout = 4000) => t.until(() => done(id, criterion), { timeout }),
    stop: () => cap.stop(),
  };
}

async function fresh(t, suffix = "A") {
  const bot = await t.bot(suffix, { gamemode: "survival" });
  await t.cmd("/advancement revoke @s everything", { bot });
  await t.cmd("/clear @s", { bot });
  await t.sleep(300);
  return { bot, adv: progress(t, bot) };
}

function trigger(id, name, trigger, advancement, criterion, weight, perform, timeout = 4000) {
  return {
    [`trigger-${id}`]: {
      name: `Advancement trigger: ${name}`,
      description: `The ${trigger} criteria trigger fires (checked with ${advancement}${criterion ? `, criterion ${criterion}` : ""}).`,
      weight,
      async run(t) {
        const { bot, adv } = await fresh(t);
        await perform(t, bot);
        t.check(`${advancement} progresses`, !!(await adv.wait(advancement, criterion, timeout)));
        adv.stop();
        await t.cmd("/advancement revoke @s everything", { bot });
      },
    },
  };
}

module.exports = section("player", "progression", {
  "advancements-on-join": {
    name: "Advancements on join",
    description: "Joining sends the advancements the player can see (reset, with display data and requirements) and their progress; with everything done that is the whole vanilla tree.",
    weight: 0.3,
    async run(t) {
      await t.bot("A");
      const name = t.env.username("Adv");
      await t.bot("Adv", { arena: false, op: false });
      await t.cmd(`/advancement revoke ${name} everything`);
      await t.disconnect("Adv");
      let bot = await t.bot("Adv", { arena: false, op: false });
      let data = await t.until(() => bot.recorder.first.advancements, { timeout: 3000 });
      t.check("a reset tree is sent", data && data.reset === true, data && data.reset);
      const fresh = (data?.advancementMapping || []).map(a => a.key);
      t.check("a fresh player sees only what they have revealed (a few recipe advancements)", fresh.length > 0 && fresh.length < 20, fresh);
      await t.cmd(`/advancement grant ${name} everything`);
      await t.disconnect("Adv");
      bot = await t.bot("Adv", { arena: false, op: false });
      data = await t.until(() => bot.recorder.first.advancements, { timeout: 3000 });
      const all = (data?.advancementMapping || []).map(a => a.key);
      t.check("with everything done, every vanilla advancement (over 120)", all.length > 120, all.length);
      t.check("including the end tab", all.includes("minecraft:end/root") && all.includes("minecraft:end/levitate"));
      const root = data?.advancementMapping.find(a => a.key === "minecraft:story/root");
      t.check("roots carry a background texture", !!root?.value.displayData?.backgroundTexture);
      const done = (data?.progressMapping || []).filter(p => p.value.some(c => c.criterionProgress !== undefined && c.criterionProgress !== null)).length;
      t.check("and their progress", done > 120, done);
      await t.cmd(`/advancement revoke ${name} everything`);
      await t.disconnect("Adv");
    },
  },

  "advancement-toasts": {
    name: "Advancement completion",
    description: "Completing an advancement sends its progress (with show_toast display data), announces it in chat with its frame type, and unlocks its children's visibility.",
    weight: 0.3,
    async run(t) {
      const { bot, adv } = await fresh(t);
      const watcher = await t.bot("B");
      const chat = t.capture(watcher, ["system_chat"]);
      await t.give(bot, "minecraft:crafting_table");
      t.check("progress is sent", !!(await adv.wait("minecraft:story/root")));
      const tree = adv.cap.of("advancements").flatMap(d => d.advancementMapping || []);
      t.check("children are revealed", tree.some(a => a.value.parentId === "minecraft:story/root"));
      await t.cmd("/advancement grant @s only minecraft:story/mine_stone", { bot });
      t.check("tasks are announced (chat.type.advancement.task)", !!(await chat.wait("system_chat", d => JSON.stringify(d.content).includes("chat.type.advancement.task"), 2000)));
      await t.cmd("/advancement grant @s only minecraft:story/follow_ender_eye", { bot });
      await t.cmd("/advancement grant @s only minecraft:nether/all_potions", { bot });
      t.check("challenges are announced (chat.type.advancement.challenge)", !!(await chat.wait("system_chat", d => JSON.stringify(d.content).includes("chat.type.advancement.challenge"), 2000)));
      chat.stop();
      adv.stop();
      await t.cmd("/advancement revoke @s everything", { bot });
    },
  },

  ...trigger("inventory-changed", "inventory changed", "minecraft:inventory_changed", "minecraft:story/root", null, 0.2, async (t, bot) => {
    await t.give(bot, "minecraft:crafting_table");
  }),

  ...trigger("placed-block", "placed block", "minecraft:placed_block", "minecraft:husbandry/plant_seed", "wheat", 0.2, async (t, bot) => {
    const soil = t.at(2, -1, 0);
    await t.setblock(soil, "minecraft:farmland");
    await t.hold(bot, "minecraft:wheat_seeds", 4);
    await t.tp(bot, t.at(0, 0, 0));
    await bot.lookAt(soil.offset(0.5, 1, 0.5), true);
    placeRaw(bot, soil, FACE.up);
  }),

  ...trigger("killed-entity", "player killed entity", "minecraft:player_killed_entity", "minecraft:adventure/kill_a_mob", "minecraft:husk", 0.2, async (t, bot) => {
    const husk = await t.summon("minecraft:husk", t.at(2, 0, 0), "{NoAI:1b,Health:1f}");
    await t.hold(bot, "minecraft:iron_sword");
    await t.sleep(700);
    await bot.lookAt(husk.position.offset(0, 1.5, 0), true);
    bot.attack(husk);
  }),

  ...trigger("hurt-entity", "player hurt entity", "minecraft:player_hurt_entity", "minecraft:adventure/shoot_arrow", null, 0.1, async (t, bot) => {
    const cow = await t.summon("minecraft:cow", t.at(4, 0, 0), "{NoAI:1b}");
    await t.cmd('/item replace entity @s weapon.mainhand with minecraft:crossbow[charged_projectiles=[{id:"minecraft:arrow"}]]', { bot });
    await t.sleep(300);
    await bot.lookAt(cow.position.offset(0, 0.8, 0), true);
    bot.activateItem();
  }),

  ...trigger("item-used-on-block", "item used on block", "minecraft:item_used_on_block", "minecraft:nether/charge_respawn_anchor", null, 0.1, async (t, bot) => {
    const anchor = t.at(2, 0, 0);
    await t.setblock(anchor, "minecraft:respawn_anchor[charges=3]");
    await t.hold(bot, "minecraft:glowstone");
    await bot.lookAt(anchor.offset(0.5, 1, 0.5), true);
    placeRaw(bot, anchor, FACE.up);
  }),

  ...trigger("bred-animals", "bred animals", "minecraft:bred_animals", "minecraft:husbandry/breed_an_animal", null, 0.2, async (t, bot) => {
    const cows = [await t.summon("minecraft:cow", t.at(2, 0, 0)), await t.summon("minecraft:cow", t.at(2, 0, 1))];
    for (const cow of cows) {
      await t.hold(bot, "minecraft:wheat");
      await bot.lookAt(cow.position.offset(0, 1, 0), true);
      bot.activateEntity(cow);
      await t.sleep(300);
    }
  }, 15000),

  ...trigger("changed-dimension", "changed dimension", "minecraft:changed_dimension", "minecraft:story/enter_the_nether", null, 0.2, async (t, bot) => {
    await t.cmd("/execute in minecraft:the_nether run tp @s 0 120 0", { bot });
    await t.until(() => bot.game.dimension === "the_nether", { timeout: 5000 });
    t.onCleanup(async () => {
      await t.cmd(`/execute in minecraft:overworld run tp @s ${t.center.x} ${t.center.y} ${t.center.z}`, { bot });
      await t.until(() => bot.game.dimension === "overworld", { timeout: 5000 });
    });
  }),

  ...trigger("filled-bucket", "filled bucket", "minecraft:filled_bucket", "minecraft:story/lava_bucket", null, 0.2, async (t, bot) => {
    const lava = t.at(2, 0, 0);
    await t.setblock(lava, "minecraft:lava");
    await t.hold(bot, "minecraft:bucket");
    await bot.lookAt(lava.offset(0.5, 0.5, 0.5), true);
    bot.activateItem();
  }),

  ...trigger("consume-item", "consume item", "minecraft:consume_item", "minecraft:husbandry/balanced_diet", "apple", 0.2, async (t, bot) => {
    await t.cmd("/effect give @s minecraft:hunger 20 255 true", { bot });
    await t.until(() => bot.food < 18, { timeout: 15000 });
    await t.cmd("/effect clear @s minecraft:hunger", { bot });
    await t.hold(bot, "minecraft:apple", 2);
    await bot.consume().catch(() => {});
  }),

  ...trigger("shot-crossbow", "shot crossbow", "minecraft:shot_crossbow", "minecraft:adventure/ol_betsy", null, 0.2, async (t, bot) => {
    await t.cmd('/item replace entity @s weapon.mainhand with minecraft:crossbow[charged_projectiles=[{id:"minecraft:arrow"}]]', { bot });
    await t.sleep(300);
    bot.activateItem();
  }),

  ...trigger("used-totem", "used totem", "minecraft:used_totem", "minecraft:adventure/totem_of_undying", null, 0.2, async (t, bot) => {
    await t.cmd("/item replace entity @s weapon.offhand with minecraft:totem_of_undying", { bot });
    await t.sleep(300);
    await t.cmd("/damage @s 100 minecraft:generic", { bot });
  }),

  ...trigger("construct-beacon", "construct beacon", "minecraft:construct_beacon", "minecraft:nether/create_beacon", null, 0.2, async (t, bot) => {
    await t.fill(t.at(2, -1, 2), t.at(4, -1, 4), "minecraft:iron_block");
    await t.setblock(t.at(3, 0, 3), "minecraft:beacon");
    await t.fill(t.at(-10, 1, -10), t.at(10, 30, 10), "minecraft:air");
  }),

  ...trigger("location", "location", "minecraft:location", "minecraft:nether/explore_nether", null, 0.2, async (t, bot) => {
    await t.cmd("/execute in minecraft:the_nether run tp @s 0 120 0", { bot });
    await t.until(() => bot.game.dimension === "the_nether", { timeout: 5000 });
    t.onCleanup(async () => {
      await t.cmd(`/execute in minecraft:overworld run tp @s ${t.center.x} ${t.center.y} ${t.center.z}`, { bot });
      await t.until(() => bot.game.dimension === "overworld", { timeout: 5000 });
    });
  }),

  ...trigger("recipe-unlocked", "recipe unlocked", "minecraft:recipe_unlocked", "minecraft:recipes/decorations/crafting_table", null, 0.1, async (t, bot) => {
    await t.cmd("/recipe take @s *", { bot });
    await t.cmd("/advancement revoke @s everything", { bot });
    await t.give(bot, "minecraft:oak_planks");
  }),

  ...trigger("summoned-entity", "summoned entity", "minecraft:summoned_entity", "minecraft:adventure/summon_iron_golem", null, 0.1, async (t, bot) => {
    await t.setblock(t.at(3, 0, 0), "minecraft:iron_block");
    await t.fill(t.at(3, 1, -1), t.at(3, 1, 1), "minecraft:iron_block");
    await t.hold(bot, "minecraft:carved_pumpkin");
    await t.tp(bot, t.at(0, 0, 0));
    const top = t.at(3, 1, 0);
    await bot.lookAt(top.offset(0.5, 1, 0.5), true);
    placeRaw(bot, top, FACE.up);
  }),

  ...trigger("effects-changed", "effects changed", "minecraft:effects_changed", "minecraft:nether/all_potions", null, 0.1, async (t, bot) => {
    const effects = ["fire_resistance", "infested", "invisibility", "jump_boost", "night_vision", "oozing", "poison", "regeneration",
      "resistance", "slow_falling", "slowness", "speed", "strength", "water_breathing", "weakness", "weaving", "wind_charged"];
    for (const effect of effects) await t.cmd(`/effect give @s minecraft:${effect} 30 0 true`, { bot });
  }),

  ...trigger("slide-down-block", "slide down block", "minecraft:slide_down_block", "minecraft:adventure/honey_block_slide", null, 0.1, async (t, bot) => {
    await t.fill(t.at(3, 0, 0), t.at(3, 12, 0), "minecraft:honey_block");
    const x = t.at(3, 0, 0).x - 0.25, z = t.center.z + 0.5;
    let y = t.center.y + 11;
    await t.cmd(`/tp @s ${x} ${y} ${z}`, { bot });
    await t.sleep(400);
    const write = bot._client.write.bind(bot._client);
    const MOVES = new Set(["position", "position_look", "look", "flying"]);
    bot._client.write = (name, data) => (MOVES.has(name) ? undefined : write(name, data));
    bot.physicsEnabled = false;
    try {
      await t.sleep(120);
      for (let i = 0; i < 40 && y > t.center.y + 0.5; i++) {
        y -= 0.13;
        write("position", { x, y, z, flags: { onGround: false, hasHorizontalCollision: true } });
        write("tick_end", {});
        await t.sleep(55);
      }
    } finally {
      bot._client.write = write;
      bot.physicsEnabled = true;
    }
  }),

  "statistics": {
    name: "Statistics",
    description: "Requesting statistics (Client Command request_stats) answers with every counter the first time, then only those that changed, and they go up as the player plays.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      const ask = async () => {
        const seen = t.capture(bot, ["statistics"]);
        bot._client.write("client_command", { actionId: "request_stats" });
        const data = await seen.wait("statistics", null, 3000);
        seen.stop();
        return data;
      };
      const before = await ask();
      t.check("statistics are sent", !!before && before.entries.length > 0, before?.entries?.length);
      await t.sleep(1500);
      const after = await ask();
      t.check("the next answer only has what changed", after && after.entries.length > 0 && after.entries.length < before.entries.length, [before?.entries.length, after?.entries.length]);
      const key = e => `${e.categoryId}:${e.statisticId}`;
      const old = new Map((before?.entries || []).map(e => [key(e), e.value]));
      t.check("counters go up (play time)", (after?.entries || []).some(e => old.has(key(e)) && e.value > old.get(key(e))));
    },
  },

  "recipe-book": {
    name: "Recipe book",
    description: "Joining sends the recipe book settings and every unlocked recipe, and unlocked recipes are saved with the player.",
    weight: 0.2,
    async run(t) {
      await t.bot("A");
      await t.bot("Book", { arena: false });
      await t.cmd(`/recipe give ${t.env.username("Book")} *`);
      await t.disconnect("Book");
      const book = await t.bot("Book", { arena: false });
      await t.until(() => book.recorder.first.recipe_book_add, { timeout: 3000 });
      t.check("the settings are sent", !!book.recorder.first.recipe_book_settings);
      const added = book.recorder.first.recipe_book_add;
      t.check("every unlocked recipe is sent on join (over 1000)", !!added && added.entries.length > 1000, added?.entries?.length);
      await t.disconnect("Book");
    },
  },

  "recipe-unlocking": {
    name: "Recipe unlocking",
    description: "Picking up an ingredient unlocks its recipes through the recipe advancements, adding them to the recipe book with a notification.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("A", { gamemode: "survival" });
      await t.cmd("/recipe take @s *");
      await t.cmd("/advancement revoke @s everything");
      const seen = t.capture(bot, ["recipe_book_add"]);
      await t.give(bot, "minecraft:cobblestone");
      const added = await seen.wait("recipe_book_add", d => d.entries.length > 0, 3000);
      t.check("new recipes are added", !!added);
      t.check("with the notification flag", added && added.entries.some(e => e.flags?.notification ?? e.notification ?? (e.flags & 1)), added?.entries?.[0]);
      seen.stop();
    },
  },
});
