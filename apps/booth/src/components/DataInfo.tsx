import { Info } from "lucide-react";
import type { StatsFile } from "@draft-vs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";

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
export function DataInfo(props: { stats: StatsFile; patch?: string }) {
  const { stats, patch } = props;
  const first = stats.patches[0];
  const last = stats.patches[stats.patches.length - 1];

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="fixed bottom-3 left-3 z-20 rounded-full bg-background/90 text-muted-foreground"
          aria-label="Where the data comes from"
        >
          <Info data-icon="inline-start" /> Data
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Where the numbers come from</DialogTitle>
          <DialogDescription>Every score in Draft VS is built from real League games.</DialogDescription>
        </DialogHeader>

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="flex items-center gap-2 font-semibold">
            Pro play <Badge>In use</Badge>
          </h4>
          <p>
            {stats.totalGames.toLocaleString()} pro games from LCK, LEC, LTA and LCS, patches {first}–{last}. Match data from{" "}
            <b>GRID</b> esports data.
          </p>
          <ul className="list-disc pl-5 text-muted-foreground marker:text-primary">
            <li>Champion win rate in each role</li>
            <li>Lane matchups (your top vs their top, and so on)</li>
            <li>Duo synergy between teammates</li>
            <li>Ban and pick rates, and the blue side edge</li>
          </ul>
          {patch && (
            <p className="text-muted-foreground">
              This draft: patch <b className="text-foreground">{patch}</b>, blended with the 4 patches before it so small samples
              don't swing the numbers.
            </p>
          )}
        </section>

        <Separator />

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="flex items-center gap-2 font-semibold">
            Solo queue <Badge variant="secondary">Coming soon</Badge>
          </h4>
          <p>
            Ranked Solo/Duo games from <b>Diamond+</b> players, collected through the <b>Riot Games API</b>. It adds far more
            games per patch than pro play. It isn't used in scoring yet.
          </p>
        </section>

        <Separator />

        <section className="grid gap-2 text-sm leading-relaxed">
          <h4 className="font-semibold">Your draft score</h4>
          <p>
            Every pick earns points for each % its win rate sits above 50%, and loses points below it. Matchups, synergy and side
            add on top. Champions with few games are pulled toward 50%, so one lucky 5–0 can't carry a draft.
          </p>
        </section>

        <p className="text-center text-[0.7rem] leading-snug text-muted-foreground/75">{RIOT_NOTICE}</p>
      </DialogContent>
    </Dialog>
  );
}
