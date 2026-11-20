import { useMemo, useState } from "react";
import type { ChampionInfo } from "@draft-vs/shared";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ChampionIcon } from "../components/ChampionIcon";
import { TeamLogo } from "../components/TeamLogo";
import type { DataSource } from "../lib/stats";
import { clearLeaderboard, exportCsv, useLeaderboard, type Range } from "../lib/leaderboard";

export function Leaderboard(props: { onBack: () => void; champions: ChampionInfo[]; initialSource?: DataSource }) {
  const [range, setRange] = useState<Range>("today");
  const [source, setSource] = useState<DataSource>(props.initialSource ?? "pro");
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
        <h1 onClick={admin} className="font-heading text-4xl font-bold select-none">
          Leader<span className="text-primary">board</span>
        </h1>
        <div className="flex flex-wrap gap-2">
          <Tabs value={source} onValueChange={(v) => setSource(v as DataSource)}>
            <TabsList>
              <TabsTrigger value="pro">Pro draft</TabsTrigger>
              <TabsTrigger value="soloq">Solo queue</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={range} onValueChange={(v) => setRange(v as Range)}>
            <TabsList>
              <TabsTrigger value="today">Today</TabsTrigger>
              <TabsTrigger value="all">All time</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <Card className="py-2">
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Player</TableHead>
                <TableHead className="text-right">Draft score</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Patch</TableHead>
                <TableHead>Champions</TableHead>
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
                  <TableCell className={cn("font-bold tabular-nums", i === 0 ? "text-primary" : "text-muted-foreground")}>
                    {i + 1}
                  </TableCell>
                  <TableCell className="font-medium">
                    {r.nickname}
                    {r.matchup && (
                      <div className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                        {r.teamIds && <TeamLogo id={r.teamIds[0]} name={r.matchup.split(" vs ")[0] ?? ""} className="size-4 text-[0.4rem]" />}
                        {r.matchup}
                        {r.teamIds && <TeamLogo id={r.teamIds[1]} name={r.matchup.split(" vs ")[1] ?? ""} className="size-4 text-[0.4rem]" />}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-lg font-bold tabular-nums">{r.score.toFixed(1)}</TableCell>
                  <TableCell>
                    <Badge variant={r.won ? "default" : "secondary"}>{r.won ? "Won" : "Lost"}</Badge>
                  </TableCell>
                  <TableCell className="capitalize">{r.mode}</TableCell>
                  <TableCell className="tabular-nums">{r.patch}</TableCell>
                  <TableCell>
                    <div className="flex gap-1" title={r.champions.join(" / ")}>
                      {r.champions.map((name, j) => (
                        <ChampionIcon key={j} id={idByName.get(name)} name={name} className="size-8" />
                      ))}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Button size="lg" className="h-12 px-6 text-lg font-bold" onClick={props.onBack}>
          <ArrowLeft data-icon="inline-start" /> Back
        </Button>
      </div>
    </div>
  );
}
