import { useEffect, useMemo, useState } from "react";
import {
  DRAFT_ORDER,
  LANES,
  aiMove,
  applyAction,
  createRng,
  currentStep,
  isDraftDone,
  newDraft,
  openLanes,
  scoreDraft,
  type ChampId,
  type DraftState,
  type Lane,
  type Side,
  type StatsIndex,
} from "@draft-vs/shared";
import type { Session } from "../App";

const TURN_SECONDS = 30;
const AI_DELAY_MS = 900;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const initials = (name: string) => name.replace(/[^A-Za-z ]/g, "").split(" ").map((w) => w[0]).join("").slice(0, 2);

export function Draft(props: { session: Session; idx: StatsIndex; onDone: (d: DraftState) => void; onQuit: () => void }) {
  const { session, idx } = props;
  const rng = useMemo(() => createRng(session.seed), [session.seed]);
  const [draft, setDraft] = useState(() => newDraft(session.patch, session.playerSide));
  const [query, setQuery] = useState("");
  const [lane, setLane] = useState<Lane | "auto">("auto");
  const [timeLeft, setTimeLeft] = useState(TURN_SECONDS);

  const step = currentStep(draft);
  const isAiTurn = !!step && session.mode !== "local" && step.side !== session.playerSide;
  const pool = useMemo(() => idx.pool(), [idx]);
  const live = scoreDraft(idx, draft);

  const act = (champ: ChampId, chosenLane?: Lane) => {
    if (!step) return;
    let pickLane: Lane | undefined;
    if (step.type === "pick") {
      const open = openLanes(draft, step.side);
      pickLane = chosenLane && open.includes(chosenLane) ? chosenLane : idx.bestLane(champ, open);
    }
    const next = applyAction(draft, champ, pickLane);
    setDraft(next);
    setLane("auto");
    setQuery("");
    setTimeLeft(TURN_SECONDS);
    if (isDraftDone(next)) setTimeout(() => props.onDone(next), 600);
  };

  // AI turn
  useEffect(() => {
    if (!isAiTurn || session.mode === "local") return;
    const t = setTimeout(() => {
      const m = aiMove(idx, draft, session.mode as "easy" | "normal" | "hard", rng);
      act(m.champ, m.lane);
    }, AI_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, isAiTurn]);

  // Human turn timer: on timeout, auto-pick a sensible champion.
  useEffect(() => {
    if (!step || isAiTurn) return;
    if (timeLeft <= 0) {
      const m = aiMove(idx, draft, "easy", rng);
      act(m.champ, m.lane);
      return;
    }
    const t = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, step, isAiTurn]);

  const enemyOf = (s: Side): Side => (s === "blue" ? "red" : "blue");
  const visible = pool.filter((c) => idx.name(c).toLowerCase().includes(query.toLowerCase()));
  const open = step ? openLanes(draft, step.side) : [];
  const enemyPicks = step ? draft.teams[enemyOf(step.side)].picks : {};

  /** Hint for the current picker: matchup vs the enemy already in the lane this champ would go to. */
  const hint = (c: ChampId) => {
    if (!step || step.type !== "pick") return null;
    const l = lane !== "auto" && open.includes(lane) ? lane : idx.bestLane(c, open);
    const opp = l ? enemyPicks[l] : undefined;
    if (!l || !opp) return null;
    const m = idx.laneMatchup(l, c, opp);
    if (m.games < 1) return null;
    return m.wr >= 0.5 ? <span className="good">▲ vs {idx.name(opp)}</span> : <span className="bad">▼ vs {idx.name(opp)}</span>;
  };

  return (
    <div className="draft">
      <header className="draft-head">
        <div className="patch">Patch {session.patch}</div>
        <div className={`turn ${step?.side ?? ""}`}>
          {step ? (
            <>
              <b>{session.nicknames[step.side]}</b> {step.type === "ban" ? "BAN" : "PICK"} · step {draft.step + 1}/{DRAFT_ORDER.length}
              {!isAiTurn && <span className={timeLeft <= 5 ? "timer low" : "timer"}>{timeLeft}s</span>}
              {isAiTurn && <span className="thinking">thinking…</span>}
            </>
          ) : (
            "Draft complete!"
          )}
        </div>
        <button className="link" onClick={props.onQuit}>
          Quit
        </button>
      </header>

      <div className="draft-body">
        <TeamPanel side="blue" draft={draft} idx={idx} name={session.nicknames.blue} score={live.blue.total} />

        <section className="pool">
          <div className="pool-tools">
            <input placeholder="Search champion…" value={query} onChange={(e) => setQuery(e.target.value)} disabled={isAiTurn || !step} />
            {step?.type === "pick" && !isAiTurn && (
              <div className="lanes">
                <button className={lane === "auto" ? "active" : ""} onClick={() => setLane("auto")}>
                  Auto lane
                </button>
                {LANES.map((l) => (
                  <button key={l} disabled={!open.includes(l)} className={lane === l ? "active" : ""} onClick={() => setLane(l)}>
                    {l}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid">
            {visible.map((c) => {
              const taken = draft.taken.includes(c);
              return (
                <button
                  key={c}
                  className={`champ ${taken ? "taken" : ""}`}
                  disabled={taken || isAiTurn || !step}
                  onClick={() => act(c, lane === "auto" ? undefined : lane)}
                  title={`${idx.name(c)} · ${Math.round(idx.games(c))} weighted pro games`}
                >
                  <div className="avatar">{initials(idx.name(c))}</div>
                  <div className="cname">{idx.name(c)}</div>
                  <div className="cstats">
                    WR {pct(idx.winRate(c))} · PR {pct(idx.pickRate(c))}
                  </div>
                  <div className="chint">{hint(c)}</div>
                  {idx.games(c) < 10 && <div className="lowconf">low data</div>}
                </button>
              );
            })}
          </div>
        </section>

        <TeamPanel side="red" draft={draft} idx={idx} name={session.nicknames.red} score={live.red.total} />
      </div>
    </div>
  );
}

function TeamPanel(props: { side: Side; draft: DraftState; idx: StatsIndex; name: string; score: number }) {
  const t = props.draft.teams[props.side];
  return (
    <aside className={`team ${props.side}`}>
      <h2>{props.name}</h2>
      <div className="live-score">
        Draft score <b>{props.score.toFixed(1)}</b>
      </div>
      <ul className="picks">
        {LANES.map((l) => (
          <li key={l} className={t.picks[l] ? "filled" : ""}>
            <span className="lane">{l}</span>
            <span>{t.picks[l] ? props.idx.name(t.picks[l]!) : "—"}</span>
          </li>
        ))}
      </ul>
      <div className="bans">
        Bans:{" "}
        {t.bans.length ? t.bans.map((b) => <span key={b}>{props.idx.name(b)}</span>) : <span className="muted">none yet</span>}
      </div>
    </aside>
  );
}
