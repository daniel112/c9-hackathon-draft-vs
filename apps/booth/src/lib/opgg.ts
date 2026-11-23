/**
 * TEMPORARY (Clash mode): parse an OP.GG multisearch link into Riot IDs.
 * We only read the link; nothing is fetched from OP.GG. Player data comes from the Riot API.
 *
 *   https://op.gg/lol/multisearch/na?summoners=dannyel%23zona%2Cwardbox%23666
 *   → { region: "na", players: [{ gameName: "dannyel", tagLine: "zona" }, …] }
 */
export interface RiotId {
  gameName: string;
  tagLine: string;
}

export interface ParsedTeam {
  region: string;
  players: RiotId[];
}

export const riotIdText = (p: RiotId) => `${p.gameName}#${p.tagLine}`;

/** Parse one link. Throws a readable error for anything that isn't a 1–5 player multisearch link. */
export function parseOpggLink(input: string): ParsedTeam {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("That isn't a link. Paste an OP.GG multisearch link.");
  }
  if (!/(^|\.)op\.gg$/i.test(url.hostname)) throw new Error("Use an op.gg link.");
  const m = /\/multisearch\/([a-z]+)/i.exec(url.pathname);
  if (!m) throw new Error("Use an OP.GG multisearch link (…/lol/multisearch/na?summoners=…).");
  // Read summoners= from the raw text: a pasted, unencoded "#" would otherwise start the URL fragment.
  const after = /[?&]summoners=([^&]*)/i.exec(input)?.[1] ?? "";
  let raw: string;
  try {
    raw = decodeURIComponent(after.replace(/\+/g, " "));
  } catch {
    raw = after;
  }
  const players: RiotId[] = [];
  for (const part of raw.split(",")) {
    const s = part.trim();
    if (!s) continue;
    const hash = s.lastIndexOf("#");
    if (hash <= 0 || hash === s.length - 1) throw new Error(`"${s}" needs a tag, like Name#NA1.`);
    players.push({ gameName: s.slice(0, hash).trim(), tagLine: s.slice(hash + 1).trim() });
  }
  const unique = players.filter((p, i) => players.findIndex((q) => riotIdText(q).toLowerCase() === riotIdText(p).toLowerCase()) === i);
  if (unique.length < 1) throw new Error("The link has no summoners.");
  if (unique.length > 5) throw new Error(`A team has at most 5 players; this link has ${unique.length}.`);
  return { region: m[1]!.toLowerCase(), players: unique };
}
