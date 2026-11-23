/**
 * TEMPORARY (Clash mode): advice during a live Clash draft that you enter pick by pick.
 * Combines each player's own pool (mastery and recent ranked games from the Riot API) with
 * meta stats, duo synergy with your picks so far, and lane matchups against their picks.
 */
import {
  LANES,
  openLanes,
  openRoleShare,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  type StatsIndex,
} from "@draft-vs/shared";

export interface PoolChamp {
  champ: ChampId;
  name: string;
  games: number;
  wins: number;
  mastery: number;
}
export interface PoolPlayer {
  riotId: string;
  role?: Lane;
  champs: PoolChamp[];
}
export interface Advice {
  champ: ChampId;
  /** who it's for (pick) or whose champion it is (ban, enemy prediction) */
  player?: string;
  role?: Lane;
  score: number;
  reasons: string[];
}

const other = (s: Side): Side => (s === "blue" ? "red" : "blue");
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** 0..~1.4: mastery plus recent ranked games and results. */
export function comfort(c: PoolChamp | undefined, maxMastery: number): number {
  if (!c) return 0;
  const m = maxMastery ? Math.sqrt(c.mastery / maxMastery) : 0;
  const recent = Math.min(1, c.games / 5);
  const wr = (c.wins + 1) / (c.games + 2);
  return (0.45 * m + 0.55 * recent) * (0.6 + 0.8 * wr);
}

const poolReason = (c: PoolChamp) =>
  [c.games ? `${c.wins}–${c.games - c.wins} recently` : "", c.mastery ? `${Math.round(c.mastery / 1000)}k mastery` : ""].filter(Boolean).join(", ");

/** Players whose (predicted) role is still open for that side. */
export function playersToPick(d: DraftState, side: Side, players: PoolPlayer[]): PoolPlayer[] {
  const open = openLanes(d, side);
  return players.filter((p) => !p.role || open.includes(p.role));
}

/**
 * Pick advice for `side`'s remaining players: their own champions plus the strongest meta champions
 * in their role, scored by comfort, meta strength, synergy with picks so far, and the matchup
 * against the enemy champion already in that lane.
 */
export function pickAdvice(idx: StatsIndex, d: DraftState, side: Side, players: PoolPlayer[], perPlayer = 3) {
  const taken = new Set(d.taken);
  const mine = d.teams[side].order;
  const enemyPicks = d.teams[other(side)].picks;
  return playersToPick(d, side, players).map((p) => {
    const role = p.role;
    const maxM = Math.max(1, ...p.champs.map((c) => c.mastery));
    const poolIds = new Set(p.champs.map((c) => c.champ));
    const meta = role
      ? idx
          .pool()
          .filter((c) => idx.roleGames(c, role) >= 10)
          .sort((a, b) => idx.winRate(b, role) - idx.winRate(a, role))
          .slice(0, 6)
      : [];
    const candidates = [...new Set([...p.champs.map((c) => c.champ), ...meta])].filter((c) => !taken.has(c));
    const advice: Advice[] = candidates.map((champ) => {
      const pc = p.champs.find((c) => c.champ === champ);
      const reasons: string[] = [];
      const comf = comfort(pc, maxM);
      if (pc) reasons.push(poolReason(pc));
      else reasons.push("not in their pool");
      const wr = idx.winRate(champ, role);
      const offRole = role ? idx.roleGames(champ, role) < 5 : false;
      reasons.push(offRole ? `rarely played ${role}` : `${pct(wr)} in ${role ?? "meta"}`);
      let syn = 0;
      if (mine.length) {
        const pairs = mine.map((m) => idx.synergyOf(champ, m)).filter((x) => x.games >= 2);
        if (pairs.length) {
          syn = pairs.reduce((s, x) => s + x.wr, 0) / pairs.length - 0.5;
          reasons.push(`${syn >= 0 ? "+" : ""}${Math.round(syn * 100)}% with your picks`);
        }
      }
      let vs = 0;
      const foe = role ? enemyPicks[role] : undefined;
      if (foe && role) {
        const m = idx.laneMatchup(role, champ, foe);
        if (m.games >= 2) {
          vs = m.wr - 0.5;
          reasons.push(`${pct(m.wr)} vs ${idx.name(foe)}`);
        }
      }
      const score =
        comf * 1.6 + (wr - 0.5) * 6 + syn * 4 + vs * 4 - (offRole ? 1 : 0) - (poolIds.has(champ) ? 0 : 0.35);
      return { champ, player: p.riotId, role, score, reasons };
    });
    return { player: p, options: advice.sort((a, b) => b.score - a.score).slice(0, perPlayer) };
  });
}

/**
 * Ban advice for `side`: the enemy players still to pick, their best champions (comfort × meta),
 * weighted by whether that role is still open for them.
 */
export function banAdvice(idx: StatsIndex, d: DraftState, side: Side, enemyPlayers: PoolPlayer[], count = 5): Advice[] {
  const enemy = other(side);
  const taken = new Set(d.taken);
  const open = openLanes(d, enemy);
  const out: Advice[] = [];
  for (const p of playersToPick(d, enemy, enemyPlayers)) {
    const maxM = Math.max(1, ...p.champs.map((c) => c.mastery));
    for (const c of p.champs) {
      if (taken.has(c.champ)) continue;
      const share = openRoleShare(idx, c.champ, open);
      if (share < 0.15) continue;
      const wr = idx.winRate(c.champ, p.role);
      const score = comfort(c, maxM) * (1 + (wr - 0.5) * 6) * share;
      out.push({
        champ: c.champ,
        player: p.riotId,
        role: p.role,
        score,
        reasons: [`${p.riotId}${p.role ? ` (${p.role})` : ""}`, poolReason(c), `${pct(wr)} meta`],
      });
    }
  }
  const seen = new Set<string>();
  return out
    .sort((a, b) => b.score - a.score)
    .filter((a) => !seen.has(a.champ) && (seen.add(a.champ), true))
    .slice(0, count);
}

/** What the other team is most likely to do on its turn: pick from its pools, or ban from yours. */
export function predictEnemy(
  idx: StatsIndex,
  d: DraftState,
  side: Side,
  type: "ban" | "pick",
  mine: PoolPlayer[],
  enemy: PoolPlayer[],
): Advice[] {
  const enemySide = other(side);
  if (type === "ban") return banAdvice(idx, d, enemySide, mine, 4);
  return pickAdvice(idx, d, enemySide, enemy, 2)
    .flatMap((g) => g.options)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

/** Lane of each picked champion (provisional fit), for labels. */
export function laneOf(d: DraftState, side: Side, champ: ChampId): Lane | undefined {
  return LANES.find((l) => d.teams[side].picks[l] === champ);
}
