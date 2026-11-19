import { useState } from "react";
import { clearLeaderboard, exportCsv, useLeaderboard, type Range } from "../lib/leaderboard";

export function Leaderboard(props: { onBack: () => void }) {
  const [range, setRange] = useState<Range>("today");
  const rows = useLeaderboard(20, range);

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
    <div className="board">
      <h1 onClick={admin}>Leaderboard</h1>
      <div className="tabs">
        <button className={range === "today" ? "active" : ""} onClick={() => setRange("today")}>
          Today
        </button>
        <button className={range === "all" ? "active" : ""} onClick={() => setRange("all")}>
          All time
        </button>
      </div>
      <table className="panel">
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>Draft score</th>
            <th>Result</th>
            <th>Mode</th>
            <th>Patch</th>
            <th>Champions</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                No drafts yet.
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td>{i + 1}</td>
              <td>{r.nickname}</td>
              <td>
                <b>{r.score.toFixed(1)}</b>
              </td>
              <td>{r.won ? "Won" : "Lost"}</td>
              <td>{r.mode}</td>
              <td>{r.patch}</td>
              <td className="champs">{r.champions.join(" / ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="primary big" onClick={props.onBack}>
        Back
      </button>
    </div>
  );
}
