function normalize(component) {
  if (component === null || component === undefined) return null;
  if (typeof component === "string") {
    const trimmed = component.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return normalize(JSON.parse(trimmed));
      } catch {
        return { text: component };
      }
    }
    return { text: component };
  }
  if (component.type && component.value !== undefined && typeof component.type === "string") {
    return normalize(simplifyNbt(component));
  }
  if (Array.isArray(component)) return { text: "", extra: component.map(normalize) };
  return component;
}

function simplifyNbt(tag) {
  switch (tag.type) {
    case "compound": {
      const out = {};
      for (const [key, value] of Object.entries(tag.value)) out[key] = simplifyNbt(value);
      return out;
    }
    case "list":
      return (tag.value.value || []).map(v => simplifyNbt({ type: tag.value.type, value: v }));
    default:
      return tag.value;
  }
}

function walk(component, visit) {
  const node = normalize(component);
  if (!node || typeof node !== "object") return;
  visit(node);
  for (const child of node.extra || []) walk(child, visit);
  for (const arg of node.with || node.args || []) walk(arg, visit);
}

function translateKeys(component) {
  const keys = [];
  walk(component, node => {
    if (typeof node.translate === "string") keys.push(node.translate);
  });
  return keys;
}

function plainText(component) {
  const node = normalize(component);
  if (!node) return "";
  if (typeof node !== "object") return String(node);
  let out = "";
  if (typeof node.text === "string") out += node.text;
  else if (node[""] !== undefined) out += node[""];
  if (typeof node.translate === "string") {
    const args = (node.with || []).map(plainText);
    out += args.length ? `${node.translate}(${args.join(",")})` : node.translate;
  }
  for (const child of node.extra || []) out += plainText(child);
  return out;
}

const ERROR_KEYS = /^(command\.(unknown|failed|expected|exception)|commands\.[\w.]+\.(failed|invalid|toobig|toohigh)|argument\.|parsing\.|permissions\.requires)/;

function looksLikeError(component) {
  const node = normalize(component);
  if (!node || typeof node !== "object") return false;
  if (node.color === "red") return true;
  let error = false;
  walk(node, n => {
    if (typeof n.translate === "string" && ERROR_KEYS.test(n.translate)) error = true;
  });
  return error;
}

module.exports = { normalize, simplifyNbt, translateKeys, plainText, looksLikeError };
