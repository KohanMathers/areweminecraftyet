const { isVersion, compare, REFERENCE } = require("./version");

const CATEGORIES = ["networking", "world", "blocks", "redstone", "player", "combat", "entities", "ai", "commands", "server"];

function section(category, subCategory, features) {
  if (!CATEGORIES.includes(category)) throw new Error(`unknown category "${category}"`);
  const out = {};
  for (const [id, spec] of Object.entries(features)) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`feature id "${id}" must be kebab-case`);
    for (const field of ["name", "description", "run"]) {
      if (!spec[field]) throw new Error(`feature "${id}" has no ${field}`);
    }
    if (spec.since !== undefined && (!isVersion(spec.since) || compare(spec.since, REFERENCE) > 0)) {
      throw new Error(`feature "${id}" has since "${spec.since}"; it must be a release no newer than ${REFERENCE}`);
    }
    out[id] = {
      ...spec,
      category,
      subCategory,
      weight: spec.weight ?? 0.3,
      compliance: spec.compliance || "required",
    };
  }
  return out;
}

module.exports = { section, CATEGORIES };
