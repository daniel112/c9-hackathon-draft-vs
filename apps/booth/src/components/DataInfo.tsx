import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { latestSeason } from "@draft-vs/shared";
import { SOLOQ_ENABLED, type DataSource, type LoadedStats } from "../lib/stats";

/** Riot's required notice for projects using League of Legends data or IP. */
export const RIOT_NOTICE =
  "Draft VS isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone " +
  "officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties " +
  "are trademarks or registered trademarks of Riot Games, Inc.";

/** The page footer: Riot's notice and, on the home page (`version`), the build's version under it. */
export function RiotNotice(props: { version?: boolean }) {
  return (
    <footer className="mx-auto mt-8 max-w-3xl px-24 pb-2 text-center text-[0.7rem] leading-snug text-muted-foreground/75">
      {RIOT_NOTICE}
      {props.version && <div className="mt-1 tabular-nums">Draft VS v{__APP_VERSION__}</div>}
    </footer>
  );
}

/** Small "ⓘ Data" button that opens a short explanation of the data sources. */
export function DataInfo(props: { stats: LoadedStats; source?: DataSource }) {
  const { pro, soloq } = props.stats;
  const span = (p: string[]) => `${p[0]}–${p[p.length - 1]}`;
  const season = latestSeason(props.source === "soloq" && soloq ? soloq : pro);
  const info = soloq?.sourceInfo ?? {};
  const region = String(info.platform ?? "").replace(/\d+$/, "").toUpperCase();
  const tag = (s: DataSource) =>
    props.source === s ? <Badge>This draft</Badge> : s === "soloq" && !soloq ? <Badge variant="secondary">Not set up</Badge> : null;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="fixed bottom-3 left-3 z-30 max-lg:bottom-24 rounded-full bg-background/90 text-sm text-muted-foreground"
          aria-label="Where the data comes from"
        >
          <Info data-icon="inline-start" /> Data
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl lg:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Where the numbers come from</DialogTitle>
          <DialogDescription>
            Every score in Draft VS is built from real League games.{SOLOQ_ENABLED && " Pick the data on the start screen."}{" "}
            <span className="whitespace-nowrap tabular-nums">Draft VS v{__APP_VERSION__}.</span>
          </DialogDescription>
        </DialogHeader>

        {/* The two data sources side by side, so the panel fits a booth screen without scrolling. */}
        <div className={cn("grid gap-4 sm:gap-6", SOLOQ_ENABLED && "sm:grid-cols-2")}>
        <section className="grid content-start gap-2 text-sm leading-relaxed">
          <h4 className="flex items-center gap-2 font-semibold">Pro draft {tag("pro")}</h4>
          <p>
            {pro.totalGames.toLocaleString()} pro games from LCK, LEC, LTA and LCS, {String(pro.sourceInfo?.seasons ?? "2025–2026")} seasons
            {pro.sourceInfo?.from ? ` (${pro.sourceInfo.from} to ${pro.sourceInfo.to})` : ""}, patches {span(pro.patches)}. Match data from{" "}
            <b>GRID</b> esports data.
          </p>
          <p className="text-muted-foreground">
            You draft as a pro team (Cloud9 Kia by default) against a random one, so each team's own games count too: how it does
            on each champion, against each champion, and on blue or red side. The simulated game's minimap shows where pro players
            really moved, fought and took objectives, pooled from every game (never one game or player).
          </p>
        </section>

        {SOLOQ_ENABLED && (
        <section className="grid content-start gap-2 text-sm leading-relaxed">
          <h4 className="flex items-center gap-2 font-semibold">Solo queue draft {tag("soloq")}</h4>
          {soloq ? (
            <p>
              {soloq.totalGames.toLocaleString()} Ranked Solo/Duo games played by <b>Diamond+</b> {region} players, patches{" "}
              {span(soloq.patches)}, collected through the <b>Riot Games API</b>.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Ranked Solo/Duo games from <b>Diamond+</b> players via the <b>Riot Games API</b>. Not collected on this machine yet.
            </p>
          )}
          <p className="text-muted-foreground">No pro teams here: no Team history, and both teams get the usual blue side edge.</p>
        </section>
        )}
        </div>

        <Separator />

        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <section className="grid content-start gap-2 text-sm leading-relaxed">
          <h4 className="font-semibold">What we take from the games, and where you see it</h4>
          <ul className="grid gap-1 list-disc pl-5 text-muted-foreground marker:text-primary">
            <li>
              <b className="text-foreground">Win, pick and ban rates</b> for each champion in each role: on every champion card and
              in the line above the cards when you select one.
            </li>
            <li>
              <b className="text-foreground">Lane matchups</b> (your top vs their top, and so on) and <b className="text-foreground">duo
              synergy</b> between teammates: in the hints and suggestions.
            </li>
            <li>
              <b className="text-foreground">Each pro team's most-played champions</b> and the ones it loses to most: in the
              scouting report and the panels beside the cards{SOLOQ_ENABLED && " (Solo queue: the strongest and most-banned champions)"}.
            </li>
          </ul>
          <p className="text-muted-foreground">
            Every draft is scored on the <b className="text-foreground">{season.label}</b>: all {season.games.toLocaleString()} games
            on patches {span(season.patches)}, counted equally. Earlier seasons only steady the numbers where this season has few
            games.
          </p>
        </section>

        <Separator className="lg:hidden" />

        <section className="grid content-start gap-2 text-sm leading-relaxed">
          <h4 className="font-semibold">Your draft score</h4>
          <p>Each team starts at 50 and gains or loses points for:</p>
          <ul className="grid gap-1 list-disc pl-5 text-muted-foreground marker:text-primary">
            <li>
              <b className="text-foreground">Champion strength:</b> each pick's win rate above or below 50% in its lane (with a pro
              team, its own record on that champion).
            </li>
            <li>
              <b className="text-foreground">Lane matchups</b> and <b className="text-foreground">Team synergy</b>.
            </li>
            <li>
              <b className="text-foreground">Side advantage:</b> how much better a pro team does on its side than overall
              {SOLOQ_ENABLED && " (in Solo queue, the usual blue side edge)"}.
            </li>
            <li>
              <b className="text-foreground">Team history</b> (Pro draft): how your team has done against the champions the other
              team picks.
            </li>
          </ul>
          <p>
            Champions and teams with few games are pulled toward 50%, so one lucky 5–0 can't carry a draft. The gap between the two
            scores sets each team's win chance, and the simulated game plays out that chance. On the result, click any number to see
            how it was worked out.{SOLOQ_ENABLED && " Pro and solo queue scores have separate leaderboards."}
          </p>
        </section>
        </div>

        <p className="text-center text-[0.7rem] leading-snug text-muted-foreground/75">{RIOT_NOTICE}</p>
      </DialogContent>
    </Dialog>
  );
}
