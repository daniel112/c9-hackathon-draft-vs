import { useMemo, useState } from "react";
import type { ChampionInfo } from "@draft-vs/shared";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { TeamLogo } from "../components/TeamLogo";
import { SOLOQ_ENABLED, type DataSource } from "../lib/stats";
import { clearLeaderboard, exportCsv, helpLevelLabel, useLeaderboard, type Range } from "../lib/leaderboard";

export function Leaderboard(props: { onBack: () => void; champions: ChampionInfo[]; initialSource?: DataSource }) {
  const [range, setRange] = useState<Range>("today");
  const [source, setSource] = useState<DataSource>(SOLOQ_ENABLED ? (props.initialSource ?? "pro") : "pro");
  // Entries store champion names; map back to ids for icons.
  const idByName = useMemo(() => new Map(props.champions.map((c) => [c.name, c.id])), [props.champions]);
  const rows = useLeaderboard(20, range, source);

  // Hidden admin: Shift+click the title to export or reset.
  const admin = async (e: React.MouseEvent) => {
    if (!e.shiftKey) return;
    const choice = prompt("Admin: type EXPORT to download CSV, or RESET to clear the leaderboard");
    if (choice === "EXPORT") {
      const blob = new Blob([await exportCsv()], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `draft-vs-leaderboard-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
    } else if (choice === "RESET" && confirm("Delete every leaderboard entry on this device?")) {
      await clearLeaderboard();
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 pt-[3vh]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 onClick={admin} className="font-display text-6xl leading-none font-extrabold uppercase italic select-none">
          Leaderboard
        </h1>
        <div className="flex flex-wrap gap-2">
          {SOLOQ_ENABLED && (
            <Tabs value={source} onValueChange={(v) => setSource(v as DataSource)}>
              <TabsList>
                <TabsTrigger value="pro">Pro draft</TabsTrigger>
                <TabsTrigger value="soloq">Solo queue</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          <Tabs value={range} onValueChange={(v) => setRange(v as Range)}>
            <TabsList>
              <TabsTrigger value="today">Today</TabsTrigger>
              <TabsTrigger value="all">All time</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <Card className="rounded-none py-2">
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="section-heading w-12">#</TableHead>
                <TableHead className="section-heading">Player</TableHead>
                <TableHead className="section-heading text-right">Draft score</TableHead>
                <TableHead className="section-heading">Result</TableHead>
                <TableHead className="section-heading">Help level</TableHead>
                <TableHead className="section-heading">Patch</TableHead>
                <TableHead className="section-heading">Champions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    No drafts yet.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell className={cn("font-display text-2xl font-bold tabular-nums", i === 0 ? "text-foreground" : "text-muted-foreground")}>
                    {i + 1}
                  </TableCell>
                  <TableCell className="font-medium">
                    {r.nickname}
                    {r.matchup && (
                      <div className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                        {r.teamIds && <TeamLogo id={r.teamIds[0]} name={r.matchup.split(" vs ")[0] ?? ""} className="size-7 text-sm" />}
                        {r.matchup}
                        {r.teamIds && <TeamLogo id={r.teamIds[1]} name={r.matchup.split(" vs ")[1] ?? ""} className="size-7 text-sm" />}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-display text-3xl font-bold tabular-nums">{r.score.toFixed(1)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={cn("h-6 rounded-none text-sm", r.won && "bg-foreground text-background")}>{r.won ? "Won" : "Lost"}</Badge>
                  </TableCell>
                  <TableCell>{helpLevelLabel(r.mode)}</TableCell>
                  <TableCell className="tabular-nums">{r.patch}</TableCell>
                  <TableCell>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="flex w-fit items-start gap-1">
                          {r.champions.map((name, j) => {
                            // The player's MVP (won) or ACE (lost), framed and labelled as on the Result screen.
                            const award = r.award?.champion === j ? r.award.kind : undefined;
                            return (
                              <div key={j} className="grid justify-items-center">
                                <div
                                  className={cn(
                                    "border-2 border-transparent",
                                    award === "MVP" && "border-selection",
                                    award === "ACE" && "border-muted-foreground",
                                  )}
                                >
                                  <ChampionIcon id={idByName.get(name)} name={name} className="size-9 rounded-none text-sm" />
                                </div>
                                {award && (
                                  <span
                                    className={cn(
                                      "w-full text-center font-display text-sm leading-4 font-extrabold tracking-wider text-black",
                                      award === "MVP" ? "bg-selection" : "bg-muted-foreground",
                                    )}
                                  >
                                    {award}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </TooltipTrigger>
                      <TooltipContent className="text-sm">
                        {r.champions.join(" / ")}
                        {r.award && ` · ${r.award.kind}: ${r.champions[r.award.champion]}`}
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Button size="action" onClick={props.onBack}>
          <ArrowLeft data-icon="inline-start" /> Back
        </Button>
      </div>
    </div>
  );
}
