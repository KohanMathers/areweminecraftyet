const { section } = require("../../lib/define");
const { translateKeys, plainText, normalize } = require("../../lib/chat");

const lastNum = text => {
  const all = String(text).match(/-?\d+(?:\.\d+)?/g);
  return all ? Number(all[all.length - 1]) : null;
};

function inbox(t, bot) {
  const cap = t.capture(bot, ["system_chat", "player_chat", "profileless_chat"]);
  const messages = () => cap.events.map(e => {
    const content = normalize(e.data.content || e.data.message || e.data.unsignedChatContent || e.data.plainMessage);
    const type = e.data.type;
    return { name: e.name, text: `${plainText(content)} ${e.data.plainMessage || ""}`, keys: translateKeys(content), data: e.data, type, actionBar: e.data.isActionBar };
  });
  return {
    messages,
    wait: (test, timeout = 2500) => t.until(() => messages().find(test), { timeout }),
    stop: () => cap.stop(),
  };
}

module.exports = section("commands", "chat", {
  "cmd-say": {
    name: "/say",
    description: "Broadcasts a message as the sender (the say_command chat type), with selectors resolved.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const other = await t.bot("B");
      const box = inbox(t, other);
      await t.cmd("/say hello @s");
      const msg = await box.wait(m => m.text.includes("hello"));
      t.check("everyone receives it", !!msg);
      t.check("selectors are resolved to names", msg && msg.text.includes(t.env.username("A")), msg?.text);
      box.stop();
    },
  },

  "cmd-me": {
    name: "/me",
    description: "Broadcasts an action message (the emote_command chat type).",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const other = await t.bot("B");
      const box = inbox(t, other);
      await t.cmd("/me waves", { expect: 0 });
      const msg = await box.wait(m => m.text.includes("waves"));
      t.check("everyone receives it", !!msg);
      box.stop();
    },
  },

  "cmd-msg": {
    name: "/msg, /tell and /w",
    description: "Private messages reach only their target (incoming and outgoing whisper chat types), through all three names.",
    weight: 0.2,
    async run(t) {
      const sender = await t.bot("A");
      const target = await t.bot("B");
      const bystander = await t.bot("C");
      const to = inbox(t, target);
      const from = inbox(t, sender);
      const third = inbox(t, bystander);
      for (const [name, word] of [["msg", "alpha"], ["tell", "bravo"], ["w", "charlie"]]) {
        await t.cmd(`/${name} ${target.username} ${word}`, { expect: 0 });
        t.check(`/${name} reaches the target`, !!(await to.wait(m => m.text.includes(word))));
      }
      t.check("the sender sees what they sent", !!(await from.wait(m => m.text.includes("alpha"))));
      await t.sleep(300);
      t.check("nobody else sees it", !third.messages().some(m => /alpha|bravo|charlie/.test(m.text)), third.messages().map(m => m.text));
      const nobody = await t.cmd("/msg NoSuchPlayer hi");
      t.check("unknown targets are an error", nobody.error, nobody.keys);
      to.stop();
      from.stop();
      third.stop();
    },
  },

  "cmd-teammsg": {
    name: "/teammsg and /tm",
    description: "Messages reach only the sender's team, and players without a team are refused.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const mate = await t.bot("B");
      const outsider = await t.bot("C");
      const solo = await t.cmd("/teammsg hello");
      t.check("no team is an error", solo.has("commands.teammsg.failed.noteam"), solo.keys);
      await t.run(["/team add paritytm", "/team join paritytm @s", `/team join paritytm ${mate.username}`]);
      const mateBox = inbox(t, mate);
      const outBox = inbox(t, outsider);
      await t.cmd("/tm squad up", { expect: 0 });
      t.check("teammates receive it", !!(await mateBox.wait(m => m.text.includes("squad up"))));
      await t.sleep(300);
      t.check("others do not", !outBox.messages().some(m => m.text.includes("squad up")));
      mateBox.stop();
      outBox.stop();
      await t.cmd("/team remove paritytm");
    },
  },

  "cmd-tellraw": {
    name: "/tellraw",
    description: "Sends text components (translations, scores, selectors, styles, click events) to the targets.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const box = inbox(t, bot);
      await t.cmd('/tellraw @s [{"text":"plain ","color":"gold"},{"translate":"block.minecraft.stone"},{"selector":"@s"}]', { expect: 0 });
      const msg = await box.wait(m => m.text.includes("plain"));
      t.check("arrives", !!msg);
      t.check("keeps translations", msg?.keys.includes("block.minecraft.stone"), msg?.keys);
      t.check("resolves selectors", msg?.text.includes(bot.username), msg?.text);
      t.check("keeps styles", JSON.stringify(msg?.data || "").includes("gold"));
      const bad = await t.cmd("/tellraw @s {not json");
      t.check("malformed text is an error", bad.error, bad.keys);
      box.stop();
    },
  },

  "cmd-title": {
    name: "/title",
    description: "Shows titles, subtitles and action bar text with fade times, and clears and resets them.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["set_title_text", "set_title_subtitle", "action_bar", "set_title_time", "clear_titles"]);
      await t.cmd('/title @s times 5 40 10');
      await t.cmd('/title @s subtitle "small"');
      await t.cmd('/title @s title "BIG"');
      await t.cmd('/title @s actionbar "bar"');
      t.check("title text", !!(await seen.wait("set_title_text", d => JSON.stringify(d).includes("BIG"))));
      t.check("subtitle", !!seen.first("set_title_subtitle", d => JSON.stringify(d).includes("small")));
      t.check("action bar", !!seen.first("action_bar", d => JSON.stringify(d).includes("bar")));
      const times = seen.first("set_title_time");
      t.equal("fade times", times ? [times.fadeIn, times.stay, times.fadeOut] : null, [5, 40, 10]);
      await t.cmd("/title @s reset");
      t.check("reset clears with reset flag", !!(await seen.wait("clear_titles", d => d.reset === true)));
      seen.stop();
    },
  },

  "cmd-list": {
    name: "/list",
    description: "Lists online players with counts, and with uuids.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const list = await t.cmd("/list");
      t.check("lists players", list.has("commands.list.players") && list.text.includes(bot.username), list.text);
      const uuids = await t.cmd("/list uuids");
      t.check("with uuids", uuids.text.includes(bot.player.uuid), uuids.text);
    },
  },

  "cmd-help": {
    name: "/help",
    description: "Lists the commands the sender may use, and a command's usage.",
    weight: 0.1,
    async run(t) {
      await t.bot();
      const all = await t.cmd("/help", { quiet: 500 });
      t.check("lists many commands", all.messages.length > 40, all.messages.length);
      const one = await t.cmd("/help gamemode");
      t.check("shows one command's usage", one.text.includes("/gamemode <gamemode>"), one.text);
      const none = await t.cmd("/help nonexistent");
      t.check("unknown commands fail", none.has("commands.help.failed"), none.keys);
    },
  },

  "cmd-trigger": {
    name: "/trigger",
    description: "Lets non-operators add to or set enabled trigger objectives, then disables them again.",
    weight: 0.1,
    async run(t) {
      await t.bot("A");
      const guest = await t.bot("Guest", { op: false, arena: false });
      await t.run(["/scoreboard objectives add paritytrig trigger", `/scoreboard players enable ${guest.username} paritytrig`]);
      const used = await t.cmd("/trigger paritytrig add 5", { bot: guest });
      t.check("an enabled trigger works for non-operators", used.has("commands.trigger.add.success"), used.keys);
      const score = await t.cmd(`/scoreboard players get ${guest.username} paritytrig`);
      t.equal("the score changed", lastNum(score.text), 5);
      const again = await t.cmd("/trigger paritytrig", { bot: guest });
      t.check("then it is disabled", again.has("commands.trigger.failed.behavior") || again.has("commands.trigger.failed"), again.keys);
      await t.cmd("/scoreboard objectives remove paritytrig");
    },
  },

  "cmd-dialog": {
    name: "/dialog",
    description: "Shows a dialog (from the registry or inline) to players with Show Dialog, and clears it.",
    weight: 0.1,
    since: "1.21.6",
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["show_dialog", "clear_dialog"]);
      const show = await t.cmd("/dialog show @s minecraft:server_links");
      t.check("show reports", show.ok && show.messages.length > 0, show.keys);
      t.check("the client is shown it", !!(await seen.wait("show_dialog", null, 2000)));
      await t.cmd('/dialog show @s {type:"minecraft:notice",title:"Hi"}');
      t.check("inline dialogs too", seen.of("show_dialog").length >= 2 || !!(await seen.wait("show_dialog", () => seen.of("show_dialog").length >= 2, 2000)));
      await t.cmd("/dialog clear @s");
      t.check("clear closes it", !!(await seen.wait("clear_dialog", null, 2000)));
      seen.stop();
    },
  },

  "cmd-waypoint": {
    name: "/waypoint",
    description: "Lists tracked waypoints (players, for the locator bar) and changes their colour and style.",
    weight: 0.1,
    since: "1.21.6",
    async run(t) {
      await t.bot("A");
      const other = await t.bot("B");
      const seen = t.capture(other, ["tracked_waypoint"]);
      const list = await t.cmd("/waypoint list");
      t.check("lists waypoints", list.ok && list.messages.length > 0, list.keys);
      const color = await t.cmd("/waypoint modify @s color red");
      t.check("modify colour reports", color.ok, color.keys);
      t.check("other players get the waypoint update", !!(await seen.wait("tracked_waypoint", null, 3000)));
      seen.stop();
      await t.cmd("/waypoint modify @s color reset");
    },
  },

  "cmd-bossbar": {
    name: "/bossbar",
    description: "Creates boss bars and sets their players, value, max, colour, style, name and visibility, synced with Boss Event.",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["boss_bar"]);
      await t.cmd('/bossbar add parity:bar "Parity"');
      await t.cmd("/bossbar set parity:bar players @s");
      t.check("added players see it", !!(await seen.wait("boss_bar", d => d.action === 0 || d.action === "add", 2000)));
      await t.cmd("/bossbar set parity:bar max 200");
      await t.cmd("/bossbar set parity:bar value 50");
      t.check("health is synced (50/200)", !!(await seen.wait("boss_bar", d => Math.abs((d.health ?? -1) - 0.25) < 0.001, 2000)));
      await t.cmd("/bossbar set parity:bar color red");
      t.check("colour is synced", !!(await seen.wait("boss_bar", d => d.color !== undefined && d.action !== 0, 2000)));
      const get = await t.cmd("/bossbar get parity:bar value");
      t.equal("get value", lastNum(get.text), 50);
      await t.cmd("/bossbar set parity:bar visible false");
      t.check("hiding removes it", !!(await seen.wait("boss_bar", d => d.action === 1 || d.action === "remove", 2000)));
      seen.stop();
      await t.cmd("/bossbar remove parity:bar");
    },
  },

  "cmd-scoreboard": {
    name: "/scoreboard",
    description: "Objectives (criteria, display slots, render types, number formats) and player scores (set, add, operations, reset), synced to clients.",
    weight: 0.4,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["scoreboard_objective", "scoreboard_display_objective", "scoreboard_score", "reset_score"]);
      await t.cmd('/scoreboard objectives add parityobj dummy "Points"');
      await t.cmd("/scoreboard objectives setdisplay sidebar parityobj");
      t.check("displaying sends the objective", !!(await seen.wait("scoreboard_objective", d => d.name === "parityobj" && d.action === 0, 2000)));
      t.check("display slot is sent", !!(await seen.wait("scoreboard_display_objective", d => d.name === "parityobj", 2000)));
      await t.cmd(`/scoreboard players set ${bot.username} parityobj 7`);
      await t.cmd(`/scoreboard players add ${bot.username} parityobj 3`);
      t.check("scores are sent", !!(await seen.wait("scoreboard_score", d => d.value === 10, 2000)));
      await t.run([`/scoreboard players set #two parityobj 2`, `/scoreboard players operation ${bot.username} parityobj *= #two parityobj`]);
      const get = await t.cmd(`/scoreboard players get ${bot.username} parityobj`);
      t.equal("operations (10 * 2)", lastNum(get.text), 20);
      await t.cmd(`/scoreboard players reset ${bot.username} parityobj`);
      t.check("reset is sent", !!(await seen.wait("reset_score", null, 2000)));
      const health = await t.cmd("/scoreboard objectives add parityhp health");
      t.check("criteria objectives", health.has("commands.scoreboard.objectives.add.success"), health.keys);
      const dup = await t.cmd("/scoreboard objectives add parityobj dummy");
      t.check("duplicates are refused", dup.has("commands.scoreboard.objectives.add.duplicate"), dup.keys);
      seen.stop();
      await t.run(["/scoreboard objectives remove parityobj", "/scoreboard objectives remove parityhp"]);
    },
  },

  "cmd-team": {
    name: "/team",
    description: "Creates teams, joins and leaves players, and sets options (colour, prefix, friendly fire, nametag visibility), synced with Update Teams.",
    weight: 0.3,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["teams"]);
      const add = await t.cmd('/team add parityteam "Parity Team"');
      t.check("add reports", add.has("commands.team.add.success"), add.keys);
      t.check("team is sent", !!(await seen.wait("teams", d => d.team === "parityteam", 2000)));
      await t.cmd(`/team join parityteam ${bot.username}`);
      t.check("joining is sent", !!(await seen.wait("teams", d => d.team === "parityteam" && (d.players || []).includes(bot.username), 2000)));
      await t.cmd("/team modify parityteam color gold");
      await t.cmd('/team modify parityteam prefix "[P] "');
      await t.cmd("/team modify parityteam friendlyFire false");
      t.check("options are sent", seen.of("teams", d => d.team === "parityteam").length >= 4 || !!(await seen.wait("teams", () => seen.of("teams").length >= 5, 2000)));
      const list = await t.cmd("/team list parityteam");
      t.check("list shows members", list.text.includes(bot.username), list.text);
      await t.cmd("/team leave @s");
      const remove = await t.cmd("/team remove parityteam");
      t.check("remove reports", remove.has("commands.team.remove.success"), remove.keys);
      seen.stop();
    },
  },

  "cmd-particle": {
    name: "/particle",
    description: "Spawns particles (with options, delta, speed, count, force) that nearby players receive.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["world_particles"]);
      const reply = await t.cmd(`/particle minecraft:flame ${t.center.x} ${t.center.y + 1} ${t.center.z} 0.5 0.5 0.5 0.01 20 force`);
      t.check("reports", reply.has("commands.particle.success"), reply.keys);
      const p = await seen.wait("world_particles", null, 2000);
      t.check("players receive it", !!p);
      t.equal("with the count", p?.amount, 20);
      await t.cmd(`/particle minecraft:dust{color:[1.0,0.0,0.0],scale:1.0} ${t.center.x} ${t.center.y + 1} ${t.center.z}`);
      t.check("particles with options", seen.of("world_particles").length >= 2 || !!(await seen.wait("world_particles", () => seen.of("world_particles").length >= 2, 2000)));
      seen.stop();
    },
  },

  "cmd-playsound": {
    name: "/playsound and /stopsound",
    description: "Plays sounds in a category at a position with volume and pitch, and stops them by category or name.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["sound_effect", "stop_sound"]);
      const play = await t.cmd(`/playsound minecraft:block.note_block.harp master @s ${t.center.x} ${t.center.y} ${t.center.z} 1 2`);
      t.check("play reports", play.has("commands.playsound.success"), play.keys);
      const sound = await seen.wait("sound_effect", null, 2000);
      t.check("the client is told to play it", !!sound);
      t.near("at the pitch", sound?.pitch, 2, 0.01);
      const stop = await t.cmd("/stopsound @s master minecraft:block.note_block.harp");
      t.check("stop reports", stop.ok && stop.messages.length > 0, stop.keys);
      t.check("the client is told to stop", !!(await seen.wait("stop_sound", null, 2000)));
      seen.stop();
    },
  },

  "cmd-posteffect": {
    name: "/posteffect",
    description: "The 26.x /posteffect command adds, lists, removes and clears post-processing effects on players' screens.",
    weight: 0.1,
    since: "26.3",
    async run(t) {
      const bot = await t.bot();
      const seen = t.capture(bot, ["post_effects"]);
      const add = await t.cmd("/posteffect add @s minecraft:creeper");
      t.check("add reports", add.ok && add.messages.length > 0, add.keys);
      t.check("the client is sent the effects", !!(await seen.wait("post_effects", null, 2000)));
      const list = await t.cmd("/posteffect list @s");
      t.check("list shows it", list.text.includes("creeper"), list.text);
      const clear = await t.cmd("/posteffect clear @s");
      t.check("clear reports", clear.ok, clear.keys);
      seen.stop();
    },
  },
});
