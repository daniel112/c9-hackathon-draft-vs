/**
 * TEMPORARY (Clash mode, to be removed): paste your team's and the enemy team's OP.GG multisearch
 * links; the local /api/clash endpoint looks the players up on the Riot API and suggests bans and picks.
 */
import { useMemo, useState } from "react";
import { StatsIndex } from "@draft-vs/shared";
import type { LoadedStats } from "../lib/stats";
import { ClashDraft } from "./ClashDraft";
import { ArrowLeft, Ban, Loader2, Search, Sparkles, UserRound } from "lucide-react";
import type { Lane } from "@draft-vs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { LaneIcon } from "../components/LaneIcon";
import { parseOpggLink, riotIdText, type ParsedTeam } from "../lib/opgg";
import type { ClashPlayer, ClashReport } from "../../clash-api";

const EXAMPLE = "https://op.gg/lol/multisearch/na?summoners=dannyel%23zona%2Cwardbox%23666";

function useParsed(link: string): { team?: ParsedTeam; error?: string } {
  return useMemo(() => {
    if (!link.trim()) return {};
    try {
      return { team: parseOpggLink(link) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [link]);
}

function LinkField(props: { label: string; side: "blue" | "red"; value: string; onChange: (v: string) => void }) {
  const { team, error } = useParsed(props.value);
  return (
    <div className="grid gap-2">
      <label className={cn("text-xs font-semibold tracking-wider uppercase", props.side === "blue" ? "text-blue-side" : "text-red-side")}>
        {props.label}
      </label>
      <Input className="h-11" placeholder={EXAMPLE} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      <div className="flex min-h-7 flex-wrap items-center gap-1.5 text-sm">
        {error && <span className="text-bad">{error}</span>}
        {team && (
          <>
            <Badge variant="outline">{team.region.toUpperCase()}</Badge>
            {team.players.map((p) => (
              <Badge key={riotIdText(p)} variant="secondary">
                {riotIdText(p)}
              </Badge>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function PlayerCard(props: { p: ClashPlayer; side: "blue" | "red" }) {
  const { p } = props;
  return (
    <div className={cn("grid gap-2 rounded-lg border p-3", !p.found && "opacity-60")}>
      <div className="flex items-center gap-2">
        {p.role ? <LaneIcon lane={p.role} className="size-5" /> : <UserRound className="size-5 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate font-semibold">{p.riotId}</span>
        {p.role && (
          <span className="text-xs text-muted-foreground">
            <span className="capitalize">{p.role}</span>
            {p.roleShare === undefined
              ? " · guessed from mastery"
              : p.roleShare === 0
                ? " · other roles taken"
                : ` · ${Math.round(p.roleShare * 100)}% of recent games`}
          </span>
        )}
      </div>
      {!p.found ? (
        <p className="text-sm text-bad">{p.error ?? "Not found"}</p>
      ) : p.champs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No recent ranked games or mastery.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {p.champs.slice(0, 6).map((c) => (
            <div
              key={c.champ}
              title={`${c.name}: ${c.games} recent ranked games${c.games ? `, ${Math.round((c.wins / c.games) * 100)}% wins` : ""}, ${c.mastery.toLocaleString()} mastery`}
              className="grid w-14 justify-items-center gap-0.5 text-center"
            >
              <ChampionIcon id={c.champ} name={c.name} className="size-10" />
              <span className="text-[0.6rem] text-muted-foreground tabular-nums">
                {c.games ? `${c.wins}–${c.games - c.wins}` : `${Math.round(c.mastery / 1000)}k`}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Clash(props: { onBack: () => void; stats: LoadedStats }) {
  // Meta numbers for the live draft: solo queue (Diamond+) if built, else pro play; latest patch.
  const idx = useMemo(() => {
    const s = props.stats.soloq ?? props.stats.pro;
    return new StatsIndex(s, s.patches.at(-1)!);
  }, [props.stats]);
  const [mine, setMine] = useState("");
  const [enemy, setEnemy] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [report, setReport] = useState<ClashReport>();
  const a = useParsed(mine);
  const b = useParsed(enemy);
  const ready = !!a.team && !!b.team && !loading;

  const scout = async () => {
    if (!ready) return;
    setLoading(true);
    setError(undefined);
    setReport(undefined);
    try {
      const r = await fetch(`/api/clash?${new URLSearchParams({ mine, enemy })}`);
      if (!r.headers.get("content-type")?.includes("json"))
        throw new Error(
          "The Clash API isn't running on this server. Restart `npm run dev` (or `npm run preview`) so it loads, then try again.",
        );
      const body = (await r.json()) as ClashReport & { error?: string };
      if (!r.ok || body.error) throw new Error(body.error ?? `Request failed (${r.status})`);
      setReport(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const roleOrder = (ps: ClashPlayer[]) =>
    [...ps].sort((x, y) => (x.role ? ["top", "jungle", "mid", "bot", "support"].indexOf(x.role) : 9) - (y.role ? ["top", "jungle", "mid", "bot", "support"].indexOf(y.role) : 9));

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 pt-[2vh]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-4xl font-black">
          Clash <span className="text-primary">scouting</span>{" "}
          <Badge variant="outline" className="align-middle">
            beta
          </Badge>
        </h1>
        <Button variant="ghost" onClick={props.onBack}>
          <ArrowLeft data-icon="inline-start" /> Back
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <LinkField label="Your team · OP.GG multisearch link" side="blue" value={mine} onChange={setMine} />
            <LinkField label="Enemy team · OP.GG multisearch link" side="red" value={enemy} onChange={setEnemy} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" className="h-11 px-6 font-bold" disabled={!ready} onClick={scout}>
              {loading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Search data-icon="inline-start" />}
              {loading ? "Scouting…" : "Scout teams"}
            </Button>
            <span className="text-xs text-muted-foreground">
              {loading
                ? "Looking up each player's mastery and last 8 ranked games on the Riot API. With a development key this can take up to 2 minutes."
                : "1–5 players per team. Uses the Riot API with the key in .env; OP.GG links only name the players."}
            </span>
          </div>
          {error && <p className="text-sm text-bad">{error}</p>}
        </CardContent>
      </Card>

      {report && (
        <>
          {report.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{report.warnings.join(" · ")}</div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {(["mine", "enemy"] as const).map((k) => (
              <Card key={k} className={cn("border-t-4", k === "mine" ? "border-t-blue-side" : "border-t-red-side")}>
                <CardHeader>
                  <CardTitle className={k === "mine" ? "text-blue-side" : "text-red-side"}>{k === "mine" ? "Your team" : "Enemy team"}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2">
                  {roleOrder(report.teams[k]).map((p) => (
                    <PlayerCard key={p.riotId} p={p} side={k === "mine" ? "blue" : "red"} />
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="border-bad/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Ban className="size-5 text-bad" /> Recommended bans
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {report.bans.length === 0 && <p className="text-sm text-muted-foreground">Not enough data on the enemy team.</p>}
              {report.bans.map((s, i) => (
                <div key={s.champ} className="grid justify-items-center gap-1.5 rounded-lg border p-3 text-center">
                  <span className="text-xs font-bold text-bad">#{i + 1}</span>
                  <ChampionIcon id={s.champ} name={s.name} className="size-14" />
                  <b>{s.name}</b>
                  <span className="text-xs text-muted-foreground">{s.reason}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-5 text-primary" /> Recommended picks
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {report.picks.map((p) => (
                <div key={p.player} className="grid content-start gap-2 rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    {p.role && <LaneIcon lane={p.role as Lane} className="size-5" />}
                    <b className="truncate">{p.player}</b>
                  </div>
                  {p.options.length === 0 && <p className="text-sm text-muted-foreground">No safe options: their champions are likely banned.</p>}
                  {p.options.map((o, i) => (
                    <div key={o.champ} className="flex items-start gap-2">
                      <ChampionIcon id={o.champ} name={o.name} className={cn(i === 0 ? "size-11" : "size-9")} />
                      <div className="min-w-0">
                        <div className="font-semibold">
                          {o.name} {i === 0 && <Badge className="ml-1 h-5">Best</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground">{o.reason}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">Meta numbers: {report.statsLabel}. Roles are predicted from recent ranked games and mastery.</p>

          <ClashDraft
            idx={idx}
            mine={report.teams.mine.filter((p) => p.found)}
            enemy={report.teams.enemy.filter((p) => p.found)}
          />
        </>
      )}
    </div>
  );
}
