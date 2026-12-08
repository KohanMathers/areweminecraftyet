// Tests are written in 26.3's command syntax. For an older server the harness rewrites each command line
// it sends, where the older spelling of the same thing is known for certain from that version's data:
// game rule names, attribute ids, renamed registry ids, item components, entity equipment and the item
// stack count key. Anything else
// that differs is up to the test (t.atLeast / t.before).

const { compare, mcData } = require("./version");
const gamerules = require("./gamerules");

// Attributes lost their generic./player./zombie./horse. prefixes in 1.21.2, which also added "base reset".
const UNPREFIXED_IN = "1.21.2";
const PLAYER_ATTRIBUTES = new Set(["block_break_speed", "block_interaction_range", "entity_interaction_range", "mining_efficiency",
  "sneaking_speed", "submerged_mining_speed", "sweeping_damage_ratio"]);

function oldAttribute(name, version) {
  if (name === "spawn_reinforcements") return "zombie.spawn_reinforcements";
  if (name === "jump_strength" && compare(version, "1.20.5") < 0) return "horse.jump_strength";
  return `${PLAYER_ATTRIBUTES.has(name) ? "player" : "generic"}.${name}`;
}

function attributeDefault(id, version) {
  // minecraft-data lists 1.20.1's attributes by bare name and later ones with the namespace.
  const entry = (mcData(version).attributesArray || []).find(a => (a.resource || a.name).replace(/^minecraft:/, "") === id);
  return entry?.default;
}

function attributes(line, version) {
  if (compare(version, UNPREFIXED_IN) >= 0) return line;
  const match = /^(\/?attribute\s+\S+\s+)(?:minecraft:)?([a-z_]+)(\s.*)?$/.exec(line);
  if (!match) return line;
  const [, head, name, rest = ""] = match;
  const id = oldAttribute(name, version);
  if (attributeDefault(id, version) === undefined) return null;
  // "base reset" (1.21.2) restores the entity type's own base, which the registry default is not
  // (a player's movement speed is 0.1, the registry's 0.7), so it is left for the caller to replace.
  return `${head}minecraft:${id}${rest}`;
}

// new id -> [old id, version the new id arrived]. Entity renames that clash with an item id that never
// changed (the splash and lingering potion entities were both "potion") are left to the tests.
const RENAMED = [
  ["short_grass", "grass", "1.20.3"],
  ["turtle_scute", "scute", "1.20.5"],
  ["sweeping_edge", "sweeping", "1.20.5"],
  ["oak_boat", "boat", "1.21.2"],
  ["oak_chest_boat", "chest_boat", "1.21.2"],
  ["iron_chain", "chain", "1.21.9"],
];

function ids(line, version) {
  let out = line;
  for (const [now, old, since] of RENAMED) {
    if (compare(version, since) < 0) out = out.replace(new RegExp(`(minecraft:|\\b)${now}\\b`, "g"), `$1${old}`);
  }
  return out;
}

// Item stacks in NBT used Count:<byte> until components arrived in 1.20.5.
function counts(line, version) {
  if (compare(version, "1.20.5") >= 0) return line;
  return line.replace(/([{,]\s*)count:(\d+)(?![bBsSlLfFdD\d])/g, "$1Count:$2b");
}

// The index just past the bracket that closes the one at `open`.
function closing(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ("{[".includes(c)) depth++;
    else if ("}]".includes(c) && --depth === 0) return i + 1;
  }
  return -1;
}

// Entity NBT gained equipment:{mainhand:..,head:..,saddle:..} in 1.21.5. Before it, hands and armour were
// lists, the body slot its own tag, and a saddle SaddleItem (horses) or Saddle:1b (pigs, striders):
// both are written, since the entity type is not known here and the game ignores the other.
function equipment(line, version) {
  if (compare(version, "1.21.5") >= 0) return line;
  let out = line;
  for (let at = out.indexOf("equipment:{"); at >= 0; at = out.indexOf("equipment:{", at + 1)) {
    const open = at + "equipment:".length;
    const end = closing(out, open);
    if (end < 0) break;
    const slots = Object.fromEntries(entries(out.slice(open + 1, end - 1)).map(e => {
      const colon = e.indexOf(":");
      return [e.slice(0, colon).trim(), e.slice(colon + 1).trim()];
    }));
    const tags = [];
    if (slots.mainhand || slots.offhand) tags.push(`HandItems:[${slots.mainhand || "{}"},${slots.offhand || "{}"}]`);
    if (["feet", "legs", "chest", "head"].some(s => slots[s])) tags.push(`ArmorItems:[${["feet", "legs", "chest", "head"].map(s => slots[s] || "{}").join(",")}]`);
    if (slots.body) tags.push(compare(version, "1.20.5") >= 0 ? `body_armor_item:${slots.body}` : `ArmorItem:${slots.body}`);
    if (slots.saddle) tags.push(`SaddleItem:${slots.saddle}`, "Saddle:1b");
    out = out.slice(0, at) + tags.join(",") + out.slice(end);
  }
  return out;
}

// Splits "a=1,b={x:1,y:[2,3]}" at top-level commas.
function entries(text) {
  const out = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ("{[".includes(c)) depth++;
    else if ("}]".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map(e => e.trim()).filter(Boolean);
}

const COMPONENTS = new Set(["damage", "enchantments", "charged_projectiles", "can_break", "custom_name", "written_book_content"]);

// item[damage=3,enchantments={"minecraft:sharpness":1}] -> item{Damage:3,Enchantments:[{id:"minecraft:sharpness",lvl:1s}]}
// for servers before item components (1.20.5). Components with no simple NBT form are left as they are.
function legacyNbt(components) {
  const tags = [];
  for (const entry of components) {
    const [, key, value] = /^(?:minecraft:)?([a-z_]+)=(.*)$/s.exec(entry) || [];
    if (key === "damage") tags.push(`Damage:${value}`);
    else if (key === "enchantments") {
      const list = entries(value.replace(/^\{|\}$/g, "")).map(e => {
        const [, id, lvl] = /^"?([a-z0-9_:]+)"?\s*:\s*(\d+)$/.exec(e) || [];
        return id ? `{id:"${id.includes(":") ? id : `minecraft:${id}`}",lvl:${lvl}s}` : null;
      });
      if (list.includes(null)) return null;
      tags.push(`Enchantments:[${list.join(",")}]`);
    } else if (key === "charged_projectiles") {
      const items = entries(value.replace(/^\[|\]$/g, "")).map(e => (/count:/.test(e) ? e : e.replace(/\}$/, ",count:1}")));
      tags.push(`Charged:${items.length ? 1 : 0}b`, `ChargedProjectiles:[${items.join(",")}]`);
    } else if (key === "can_break") {
      const blocks = /blocks:\s*("[^"]+"|\[[^\]]*\])/.exec(value)?.[1];
      if (!blocks) return null;
      tags.push(`CanDestroy:${blocks.startsWith("[") ? blocks : `[${blocks}]`}`);
    } else return null;
  }
  return `{${tags.join(",")}}`;
}

function components(line, version) {
  if (compare(version, "1.21.5") >= 0) return line;
  return line.replace(/(?<![@\w:])((?:minecraft:)?[a-z0-9_]+)\[([^\]\[]*(?:\[[^\]]*\][^\]\[]*)*)\]/g, (whole, item, inside) => {
    const list = entries(inside);
    if (!list.length || !list.every(e => COMPONENTS.has(/^(?:minecraft:)?([a-z_]+)=/.exec(e)?.[1]))) return whole;
    if (compare(version, "1.20.5") < 0) {
      const nbt = legacyNbt(list);
      return nbt ? `${item}${nbt}` : whole;
    }
    // 1.20.5 to 1.21.4 wrapped enchantment levels: enchantments={levels:{...}}.
    return `${item}[${list.map(e => e.replace(/^((?:minecraft:)?enchantments=)(\{(?!levels:).*\})$/s, "$1{levels:$2}")).join(",")}]`;
  });
}

// The line to send for this version, or null when the command has no equivalent there.
function translate(line, version) {
  let out = gamerules.translate(line, version);
  if (out === null) return null;
  out = attributes(out, version);
  if (out === null) return null;
  return counts(equipment(components(ids(out, version), version), version), version);
}

// What a client on this version calls an entity, block or item that 26.3 calls `name`.
function nameFor(name, version, { entity = false } = {}) {
  for (const [now, old, since] of RENAMED) if (name === now && compare(version, since) < 0) return old;
  if (entity && (name === "splash_potion" || name === "lingering_potion") && compare(version, "1.21.5") < 0) return "potion";
  return name;
}

module.exports = { translate, nameFor, RENAMED, UNPREFIXED_IN };
