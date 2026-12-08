const { section } = require("../../lib/define");
const { translateKeys, normalize } = require("../../lib/chat");

const kickText = bot => JSON.stringify(bot.recorder.kicked || "");

function heard(t, bot, word) {
  const cap = t.capture(bot, ["player_chat", "system_chat", "profileless_chat"]);
  return {
    cap,
    wait: (timeout = 2500) => t.until(() => cap.events.find(e => JSON.stringify(e.data).includes(word)), { timeout }),
    any: () => cap.events.some(e => JSON.stringify(e.data).includes(word)),
  };
}

module.exports = section("player", "chat", {
  "chat-broadcast": {
    name: "Chat broadcast",
    description: "Chat messages reach every player as Player Chat with the sender's identity and the minecraft:chat type (chat.type.text).",
    weight: 0.4,
    async run(t) {
      const sender = await t.bot("A");
      const other = await t.bot("B");
      const box = heard(t, other, "parity hello");
      const echo = heard(t, sender, "parity hello");
      sender.chat("parity hello");
      const msg = await box.wait();
      t.check("other players receive it", !!msg);
      t.check("as Player Chat from the sender", msg?.name === "player_chat" && msg.data.senderUuid === sender.player.uuid, msg?.name);
      t.check("with the sender's name", JSON.stringify(msg?.data.networkName || "").includes(sender.username));
      t.check("the sender sees it too", !!(await echo.wait()));
      box.cap.stop();
      echo.cap.stop();
    },
  },

  "join-leave-messages": {
    name: "Join and leave messages",
    description: "Joining and leaving are announced in yellow (multiplayer.player.joined / multiplayer.player.left).",
    weight: 0.2,
    async run(t) {
      const watcher = await t.bot("A");
      const chat = t.capture(watcher, ["system_chat"]);
      const keys = () => chat.of("system_chat").flatMap(d => translateKeys(normalize(d.content)));
      await t.bot("Joiner", { arena: false });
      t.check("joining is announced", await t.until(() => keys().includes("multiplayer.player.joined"), { timeout: 3000 }), keys());
      const joined = chat.of("system_chat").find(d => translateKeys(normalize(d.content)).includes("multiplayer.player.joined"));
      t.check("in yellow", JSON.stringify(joined || "").includes("yellow"));
      await t.disconnect("Joiner");
      t.check("leaving is announced", await t.until(() => keys().includes("multiplayer.player.left"), { timeout: 3000 }), keys());
      chat.stop();
    },
  },

  "illegal-characters": {
    name: "Illegal chat characters",
    description: "Messages containing section signs or control characters disconnect the sender (multiplayer.disconnect.illegal_characters).",
    weight: 0.2,
    async run(t) {
      const bot = await t.bot("Bad", { arena: false });
      bot.chat("hello §cred");
      await t.until(() => bot.recorder.kicked, { timeout: 3000 });
      t.check("disconnected for illegal characters", kickText(bot).includes("multiplayer.disconnect.illegal_characters"), bot.recorder.kicked);
      t.bots.delete("Bad");
    },
  },

  "chat-spam": {
    name: "Chat spam limit",
    description: "Players sending messages faster than the spam limit (20 per message, 200 allowed, decaying each tick) are kicked with disconnect.spam; operators running commands are not.",
    weight: 0.2,
    async run(t) {
      const op = await t.bot("A");
      for (let i = 0; i < 15; i++) op.chat(`/time query gametime`);
      await t.sleep(800);
      t.check("an operator's commands are exempt", !op.recorder.kicked && !op._client.ended);
      const bot = await t.bot("Spam", { op: false, arena: false });
      for (let i = 0; i < 15; i++) bot.chat(`spam ${i}`);
      await t.until(() => bot.recorder.kicked, { timeout: 3000 });
      t.check("a spammer is kicked", kickText(bot).includes("disconnect.spam"), bot.recorder.kicked);
      t.bots.delete("Spam");
    },
  },

  "chat-length": {
    name: "Chat message length",
    description: "Chat messages are limited to 256 characters; longer ones are rejected by disconnecting.",
    weight: 0.1,
    async run(t) {
      const bot = await t.bot("Long", { arena: false });
      const watcher = await t.bot("A");
      const box = heard(t, watcher, "x".repeat(200));
      bot._client.write("chat_message", { message: "x".repeat(257), timestamp: BigInt(Date.now()), salt: 0n, signature: undefined, offset: 0, acknowledged: Buffer.alloc(3), checksum: 0 });
      await t.until(() => bot.recorder.kicked || bot._client.ended, { timeout: 3000 });
      t.check("a 257 character message disconnects", !!(bot.recorder.kicked || bot._client.ended));
      t.check("and is not broadcast", !box.any());
      box.cap.stop();
      t.bots.delete("Long");
    },
  },

  "chat-visibility": {
    name: "Chat visibility setting",
    description: "Players' chat setting is honoured: Hidden receives no player chat, Commands Only receives command feedback but not chat, and hidden players cannot send.",
    weight: 0.2,
    async run(t) {
      const sender = await t.bot("A");
      const listener = await t.bot("B");
      listener.setSettings({ chat: "commandsOnly" });
      await t.sleep(400);
      const box = heard(t, listener, "visible test");
      sender.chat("visible test");
      await t.sleep(800);
      t.check("Commands Only: no player chat", !box.any());
      const feedback = await t.cmd("/time query gametime", { bot: listener });
      t.check("Commands Only: command feedback still arrives", feedback.has("commands.time.query"), feedback.keys);
      listener.setSettings({ chat: "disabled" });
      await t.sleep(400);
      const refused = t.capture(listener, ["system_chat"]);
      listener.chat("from hidden");
      await t.sleep(600);
      t.check("Hidden: sending is refused with chat.disabled.options", refused.of("system_chat").some(d => translateKeys(normalize(d.content)).includes("chat.disabled.options")));
      listener.setSettings({ chat: "enabled" });
      await t.sleep(300);
      const back = heard(t, listener, "visible again");
      sender.chat("visible again");
      t.check("Shown: chat arrives again", !!(await back.wait()));
      box.cap.stop();
      refused.stop();
      back.cap.stop();
    },
  },
});
