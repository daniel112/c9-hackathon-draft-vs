import { Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import type { DataSource, LoadedStats } from "../lib/stats";

/** Riot's required notice for projects using League of Legends data or IP. */
export const RIOT_NOTICE =
  "Draft VS isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone " +
  "officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties " +
  "are trademarks or registered trademarks of Riot Games, Inc.";

export function RiotNotice() {
  return (
    <footer className="mx-auto mt-8 max-w-3xl px-24 pb-2 text-center text-[0.7rem] leading-snug text-muted-foreground/75">
      {RIOT_NOTICE}
    </footer>
  );
}

/** Small "ⓘ Data" button that opens a short explanation of the data sources. */
export function DataInfo(props: { stats: LoadedStats; source?: DataSource; patch?: string }) {
  const { pro, soloq } = props.stats;
  const span = (p: string[]) => `${p[0]}–${p[p.length - 1]}`;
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Where the numbers come from</DialogTitle>
          <DialogDescription>Every score in Draft VS is built from real League games. Pick the data on the start screen.</DialogDescription>
        </DialogHeader>

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="flex items-center gap-2 font-semibold">Pro draft {tag("pro")}</h4>
          <p>
            {pro.totalGames.toLocaleString()} pro games from LCK, LEC, LTA and LCS, {String(pro.sourceInfo?.seasons ?? "2025–2026")} seasons
            {pro.sourceInfo?.from ? ` (${pro.sourceInfo.from} to ${pro.sourceInfo.to})` : ""}, patches {span(pro.patches)}. Match data from{" "}
            <b>GRID</b> esports data.
          </p>
          <p className="text-muted-foreground">
            You play as a pro team (Cloud9 by default) against a random one. Your team's own record counts: champions it wins
            with score higher (★ on the cards), and <b className="text-foreground">Team history</b> adds how it has done against
            the champions the other team picks.
          </p>
        </section>

        <Separator />

        <section className="grid gap-2 text-sm leading-relaxed">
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
        </section>

        <Separator />

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="font-semibold">What we take from the games</h4>
          <ul className="list-disc pl-5 text-muted-foreground marker:text-primary">
            <li>Champion win rate in each role</li>
            <li>Lane matchups (your top vs their top, and so on)</li>
            <li>Duo synergy between teammates</li>
            <li>Ban and pick rates, and the blue side edge</li>
          </ul>
          {props.patch && (
            <p className="text-muted-foreground">
              This draft: patch <b className="text-foreground">{props.patch}</b>, blended with the 4 patches before it so small
              samples don't swing the numbers.
            </p>
          )}
        </section>

        <Separator />

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="font-semibold">Your draft score</h4>
          <p>
            Every pick earns points for each % its win rate sits above 50%, and loses points below it. Matchups, synergy and side
            add on top. Champions with few games are pulled toward 50%, so one lucky 5–0 can't carry a draft. Pro and solo queue
            scores have separate leaderboards.
          </p>
        </section>

        <p className="text-center text-[0.7rem] leading-snug text-muted-foreground/75">{RIOT_NOTICE}</p>
      </DialogContent>
    </Dialog>
  );
}
