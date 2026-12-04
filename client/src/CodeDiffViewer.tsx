import { useState } from "react";
import { DiffEditor } from "@monaco-editor/react";
import "./monaco-setup";
import "./CodeDiffViewer.css";

interface Props {
  source: string;
  revision: number;
  theme: "light" | "dark";
  hasLocalChanges: boolean;
}

interface Checkpoint {
  id: number;
  label: string;
  source: string;
}

export default function CodeDiffViewer({
  source,
  revision,
  theme,
  hasLocalChanges,
}: Props) {
  const [open, setOpen] = useState(false);
  const [sideBySide, setSideBySide] = useState(true);
  const [selectedId, setSelectedId] = useState(0);
  const [notice, setNotice] = useState("");

  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>(() => [
    {
      id: 0,
      label: `First visible code · revision ${revision}`,
      source,
    },
  ]);

  const selected =
    checkpoints.find(checkpoint => checkpoint.id === selectedId) ??
    checkpoints[0];

  const changed = selected.source !== source;

  function saveCheckpoint() {
    if (hasLocalChanges) {
      setNotice("Wait for your edits to synchronize before saving.");
      return;
    }

    const latest = checkpoints[checkpoints.length - 1];

    if (latest.source === source) {
      setSelectedId(latest.id);
      setNotice("This code already matches the latest checkpoint.");
      return;
    }

    const checkpoint: Checkpoint = {
      id: latest.id + 1,
      label: `Checkpoint ${latest.id + 1} · revision ${revision}`,
      source,
    };

    // Retain the first visible code and the nine newest checkpoints.
    const next = [...checkpoints, checkpoint];
    const bounded = next.length > 10
      ? [next[0], ...next.slice(-9)]
      : next;

    setCheckpoints(bounded);
    setSelectedId(checkpoint.id);
    setNotice(
      "Checkpoint saved. Select an earlier checkpoint to inspect prior changes.",
    );
  }

  return (
    <section className="gw-code-diff" aria-label="Code comparison">
      <div className="gw-code-diff-header">
        <div>
          <h2>Code changes</h2>
          <p>
            Compare a saved checkpoint with the current visible code.
          </p>
        </div>

        <button
          type="button"
          className="copy-button ui-info"
          aria-expanded={open}
          aria-controls="gw-code-diff-content"
          onClick={() => setOpen(value => !value)}
        >
          {open ? "HIDE COMPARISON" : "COMPARE CODE"}
        </button>
      </div>

      <div id="gw-code-diff-content" hidden={!open}>
        <div className="gw-code-diff-controls">
          <label>
            Compare from
            <select
              value={selectedId}
              onChange={event => {
                setSelectedId(Number(event.target.value));
                setNotice("");
              }}
            >
              {checkpoints.map(checkpoint => (
                <option key={checkpoint.id} value={checkpoint.id}>
                  {checkpoint.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="copy-button"
            onClick={saveCheckpoint}
            disabled={hasLocalChanges}
          >
            SAVE CHECKPOINT
          </button>

          <label className="gw-code-diff-toggle">
            <input
              type="checkbox"
              checked={sideBySide}
              onChange={event => setSideBySide(event.target.checked)}
            />
            Side-by-side view
          </label>
        </div>

        {notice && <p role="status">{notice}</p>}

        {hasLocalChanges && (
          <p className="gw-warning">
            The current view includes local edits that are not yet
            fully synchronized.
          </p>
        )}

        <div className="gw-code-diff-labels">
          <span>BEFORE · {selected.label}</span>
          <span>AFTER · Current visible code</span>
        </div>

        {!changed && (
          <p className="gw-code-diff-empty" role="status">
            No changes compared with this checkpoint.
          </p>
        )}

        {open && changed && (
          <DiffEditor
            height="420px"
            language="cpp"
            original={selected.source}
            modified={source}
            theme={theme === "dark" ? "ghost-dark" : "ghost-light"}
            loading={<p>Loading code comparison…</p>}
            options={{
              readOnly: true,
              originalEditable: false,
              automaticLayout: true,
              renderSideBySide: sideBySide,
              ignoreTrimWhitespace: false,
              renderIndicators: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              fontSize: 13,
              lineHeight: 21,
              tabSize: 4,
              maxComputationTime: 2000,
            }}
          />
        )}

        <p className="gw-code-diff-footnote">
          Added and removed lines are highlighted. This comparison does
          not identify who changed the code or whether a change is correct.
          Up to ten checkpoints are kept while this workspace is open.
        </p>
      </div>
    </section>
  );
}