import { useEffect, useState } from "react";
import { DiffEditor } from "@monaco-editor/react";
import "./monaco-setup";
import "./MatchReplay.css";

interface ReplayEvent {
  id: number;
  at: number;
  kind: string;
  actorName: string | null;
  source: string;
  revision: number;
  codeVersion: number;
  detail: Record<string, string | number | null>;
}
interface History {
  matchId: string;
  events: ReplayEvent[];
  dropped: number;
  incompleteStart: boolean;
  winner: string;
  reason: string;
  finalSource: string;
}
interface Props { roomCode: string; matchId: string }

const labels: Record<string, string> = {
  MATCH_PREPARED: "Match prepared",
  DOCUMENT_ACQUIRE: "Function claimed",
  DOCUMENT_EDIT: "Shared edit saved",
  DOCUMENT_RELEASE: "Function released",
  FUNCTION_AUTO_RELEASED: "Function released by server",
  REPAIR_ACCEPTED: "Repair accepted",
  SABOTAGE_COMMITTED: "Sabotage committed",
  MEETING_CALLED: "Meeting called",
  VOTE_CAST: "Vote cast",
  VOTE_REVEALED: "Voting result revealed",
  VOTE_SETTLED: "Voting result applied",
};

export default function MatchReplay({ roomCode, matchId }: Props) {
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(() =>
    document.documentElement.dataset.theme === "light" ? "ghost-light" : "ghost-dark");

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(
      document.documentElement.dataset.theme === "light" ? "ghost-light" : "ghost-dark"));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  // Fetch immediately: the existing results screen lasts only 60 seconds.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setError("");
    async function load() {
      try {
        const token = sessionStorage.getItem("ghostWriterSessionToken");
        if (!token) throw new Error("Your player session is missing.");
        const response = await fetch(
          `/rooms/${encodeURIComponent(roomCode)}/history?matchId=${encodeURIComponent(matchId)}`,
          { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal },
        );
        const data = await response.json() as History & { error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load replay.");
        if (data.matchId !== matchId || !Array.isArray(data.events)) {
          throw new Error("Invalid replay response.");
        }
        if (active) setHistory(data);
      } catch (cause) {
        if (active) setError(controller.signal.aborted ? "Replay request timed out." :
          cause instanceof Error ? cause.message : "Could not load replay.");
      } finally { window.clearTimeout(timer); }
    }
    void load();
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [roomCode, matchId, attempt]);

  const events = history?.events ?? [];
  const event = events[index];
  const previous = index > 0 ? events[index - 1] : null;

  useEffect(() => {
    if (!playing || !open) return;
    if (index >= events.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setIndex(value => value + 1), 900);
    return () => window.clearTimeout(timer);
  }, [playing, open, index, events.length]);

  function download() {
    if (!history) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(history, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `ghost-writer-${matchId}-replay.json`;
    document.body.appendChild(link);
    link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="gw-match-replay" aria-label="Match replay">
      <h2>Match replay</h2>
      <p>Review confirmed server actions and the visible code after each action.</p>
      {error && <p role="alert">{error}</p>}
      {!history && !error && <p role="status">Loading replay…</p>}
      {error && <button className="copy-button" onClick={() => setAttempt(value => value + 1)}>RETRY</button>}
      {history && <>
        <p>Result: {history.winner} · {history.reason.replaceAll("_", " ")}</p>
        {(history.dropped > 0 || history.incompleteStart) && <p className="gw-warning">
          Partial history. {history.dropped} older events were removed by the storage limit.
          {history.incompleteStart ? " Recording began after match preparation." : ""}
        </p>}
        <div className="gw-replay-actions">
          <button className="copy-button ui-info" aria-expanded={open} onClick={() => { setOpen(!open); setPlaying(false); }}>
            {open ? "HIDE TIMELINE" : "OPEN TIMELINE"}
          </button>
          <button className="copy-button" onClick={download}>DOWNLOAD REPLAY</button>
        </div>
        {open && event && <>
          <div className="gw-replay-actions">
            <button className="copy-button" disabled={index === 0} onClick={() => { setPlaying(false); setIndex(index - 1); }}>PREVIOUS</button>
            <button className="copy-button" disabled={events.length < 2} onClick={() => {
              if (!playing && index === events.length - 1) setIndex(0);
              setPlaying(!playing);
            }}>{playing ? "PAUSE" : "PLAY EVENTS"}</button>
            <button className="copy-button" disabled={index === events.length - 1} onClick={() => { setPlaying(false); setIndex(index + 1); }}>NEXT</button>
          </div>
          <label className="gw-replay-slider">Event {index + 1} of {events.length}
            <input type="range" min={0} max={events.length - 1} value={index}
              onChange={e => { setPlaying(false); setIndex(Number(e.target.value)); }} />
          </label>
          <p><strong>#{event.id} {labels[event.kind] ?? event.kind}</strong>
            {" · "}{new Date(event.at).toLocaleTimeString()}{" · "}{event.actorName ?? "Server"}</p>
          <p className="gw-muted">Document revision {event.revision} · Official version {event.codeVersion}</p>
          <pre className="gw-replay-detail">{JSON.stringify(event.detail, null, 2)}</pre>
          <p>{previous ? `Before event #${event.id} → after event #${event.id}` : "First retained snapshot (no earlier comparison available)"}</p>
          <DiffEditor height="380px" language="cpp" theme={theme}
            original={previous?.source ?? event.source} modified={event.source}
            options={{ readOnly: true, originalEditable: false, automaticLayout: true,
              renderSideBySide: false, ignoreTrimWhitespace: false, renderIndicators: true,
              minimap: { enabled: false }, maxComputationTime: 2000, scrollBeyondLastLine: false }} />
          <p className="gw-muted">Playback advances one event at a time; it does not reproduce real-time gaps.</p>
          <details><summary>Final visible code at replay download</summary>
            <pre className="gw-replay-source">{history.finalSource}</pre>
          </details>
        </>}
        <p className="gw-muted">Download before leaving or choosing Play Again. The server removes history with the room's private match data.</p>
      </>}
    </section>
  );
}
