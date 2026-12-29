// Accent swatches from the commons-motion demo. The face has its own color.
const colors = {
  Pink: "#ff2e88", Red: "#ef3e4a", Orange: "#ff7a1a", Yellow: "#ffc21a", Green: "#1fae62",
  Blue: "#2b7bff", Violet: "#8b5cf6", Ink: "#0d0b10", White: "#ffffff",
};
const accents = Object.values(colors).slice(0, 7);
// Light tints keep the original ink legible in either theme. White is
// available in the picker and remains the default for Commons Copilot.
const faceColors = {
  White: colors.White, Rose: "#ff96c4", Coral: "#ff998f", Peach: "#ffbd8d", Honey: "#ffdf81",
  Mint: "#8fd7b1", Aqua: "#82dce2", Sky: "#95bdff", Iris: "#c5aeff",
};

// The fragment carries the editable settings. Image-only clients request a
// still of the base character exported by commons-motion, without the fragment.
function still(preset, face) {
  return "/agent-face/" + (preset === "plain" ? face : preset) + ".png";
}
function faceUrl(c) {
  return still(c.preset, c.face) + "#v1-" + [c.preset, c.face, c.paper.slice(1), c.accent.slice(1), c.glasses,
    c.decoration, +c.bolts, c.finish, c.tempo].join("-");
}

/** Studio, Desktop and API clients can all start a new character. Compare
 * creation dates because the lists can be in activity or insertion order.
 * Canceled drafts and static images have no effect on the next suggestion. */
function newAgentLook(agents = []) {
  let latest = -Infinity;
  let previous;
  for (const agent of agents) {
    if (agent.isSystemManaged || agent.isDefault || typeof agent.avatar !== "string") continue;
    const created = new Date(agent.createdAt ?? 0).getTime() || 0;
    if (created <= latest) continue;
    const match = /^\/agent-face\/[a-z]+\.png#v1-[a-z]+-[a-z]+-([a-f0-9]{6})-/i.exec(agent.avatar);
    if (!match) continue;
    latest = created;
    previous = "#" + match[1].toLowerCase();
  }
  const choices = Object.values(faceColors).filter((color) => color !== colors.White && color !== previous);
  return {
    preset: "plain", face: "sweet",
    paper: choices[Math.floor(Math.random() * choices.length)],
    accent: accents[Math.floor(Math.random() * accents.length)],
    glasses: "none", decoration: "none", bolts: false, finish: "clay", tempo: "steady",
  };
}

function suitAvatar({ paper = colors.White, accent = colors.Pink } = {}) {
  return faceUrl({
    preset: "suit", face: "square", paper, accent,
    glasses: "none", decoration: "none", bolts: false, finish: "clay", tempo: "steady",
  });
}

// Match the old built-in Business copilot asset without taking over a user upload.
function isBusinessIcon(url) {
  return typeof url === "string" && /^(?:https?:\/\/(?:(?:[a-z0-9-]+\.)?business\.agentcommons\.io|common-business(?:-[a-z0-9-]+)?\.vercel\.app)\/|\/?)business-copilot\.png(?:[?#]|$)/i.test(url);
}

function newAgentAvatar(agents, preset = "plain") {
  const look = newAgentLook(agents);
  return preset === "suit" ? suitAvatar(look) : faceUrl(look);
}

module.exports = { colors, faceColors, accents, still, faceUrl, newAgentLook, newAgentAvatar, suitAvatar, isBusinessIcon };
