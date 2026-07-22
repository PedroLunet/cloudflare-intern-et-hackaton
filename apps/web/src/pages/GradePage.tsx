import type { StudentResponse } from "@exam/shared";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { claimResponse, itemReference, submitGrade } from "../api";
import { Badge, PageHeader } from "../components/Primitives";

const graders = [
  { id: "grader-mat-1", name: "Marta Nunes", role: "Teacher", load: 18 },
  { id: "grader-mat-2", name: "Rui Melo", role: "Teacher", load: 21 },
  { id: "grader-senior", name: "Helena Ramos", role: "Senior reviewer", load: 8 },
];

function ScanCrop({ response }: { response: StudentResponse }) {
  return (
    <div className="scan-stage">
      <div className="scan-toolbar">
        <span>Enhanced crop / Item 03</span>
        <span>300 DPI / Deskewed</span>
      </div>
      <div className="scan-paper">
        <svg viewBox="0 0 960 540" role="img" aria-label={`Scanned handwritten answer from ${response.studentAlias}`}>
          <defs>
            <filter id="scan-noise">
              <feTurbulence baseFrequency="0.82" numOctaves="2" seed="7" type="fractalNoise" result="noise" />
              <feColorMatrix in="noise" type="saturate" values="0" result="gray" />
              <feComponentTransfer in="gray">
                <feFuncA type="table" tableValues="0 0.07" />
              </feComponentTransfer>
              <feBlend in="SourceGraphic" mode="multiply" />
            </filter>
          </defs>
          <rect width="960" height="540" rx="4" fill="#e8e4d9" filter="url(#scan-noise)" />
          <line x1="66" y1="0" x2="66" y2="540" stroke="#d2948e" strokeWidth="2" opacity="0.65" />
          {[80, 135, 190, 245, 300, 355, 410, 465].map((y) => (
            <line key={y} x1="0" y1={y} x2="960" y2={y} stroke="#9bb5bf" strokeWidth="1" opacity="0.55" />
          ))}
          <text x="82" y="48" fill="#4c5350" fontFamily="Arial, sans-serif" fontSize="16" letterSpacing="2">
            QUESTION 3 / CONTINUED
          </text>
          <g fill="#17364c" fontFamily="Bradley Hand, Comic Sans MS, cursive" fontSize="31" fontStyle="italic" transform="rotate(-0.5 480 270)">
            <text x="104" y="122">f'(x) = 3x^2 - 12x + 9</text>
            <text x="142" y="178">= 3(x - 1)(x - 3)</text>
            <text x="106" y="235">f'(x) = 0  =&gt;  x = 1  or  x = 3</text>
            <text x="112" y="342">+        0        -         0        +</text>
            <text x="106" y="404">max at x = 1, min at x = 3</text>
            <text x="106" y="461">because the sign changes around each point.</text>
          </g>
          <g stroke="#17364c" strokeWidth="3" fill="none" opacity="0.9">
            <path d="M145 294 C260 280, 335 305, 447 290 S650 279, 818 295" />
            <path d="M276 281 L291 294 L277 306" />
            <path d="M611 281 L626 294 L612 307" />
            <ellipse cx="342" cy="398" rx="38" ry="26" />
            <ellipse cx="596" cy="398" rx="38" ry="26" />
          </g>
          <text x="800" y="510" fill="#65706d" fontFamily="Arial, sans-serif" fontSize="12">{response.id}</text>
        </svg>
      </div>
      <div className="scan-footer">
        <span><span className="status-dot status-dot-good" />Image checks passed</span>
        <span>Source retained in immutable storage</span>
      </div>
    </div>
  );
}

export function GradePage() {
  const [graderId, setGraderId] = useState(graders[0].id);
  const [response, setResponse] = useState<StudentResponse | null>(null);
  const [lockOwner, setLockOwner] = useState<string | null>(null);
  const [score, setScore] = useState("");
  const [showTranscript, setShowTranscript] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "danger"; text: string } | null>(null);

  const grader = graders.find((candidate) => candidate.id === graderId) ?? graders[0];
  const owner = graders.find((candidate) => candidate.id === lockOwner);
  const lockedByAnother = Boolean(response && lockOwner && lockOwner !== graderId);

  async function claimNext() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await claimResponse(itemReference.examId, itemReference.id, graderId);
      setResponse(result.response);
      setLockOwner(result.response ? graderId : null);
      setScore("");
      setShowTranscript(false);
      setNotice(result.response
        ? { tone: "success", text: `Exclusive lock secured for ${grader.name}.` }
        : { tone: "warning", text: "No unassigned answers remain in this pool." });
    } catch (error) {
      setNotice({ tone: "danger", text: error instanceof Error ? error.message : "Unable to claim an answer." });
    } finally {
      setBusy(false);
    }
  }

  async function submitCurrent() {
    if (!response || lockedByAnother || busy) return;
    const numericScore = Number(score);
    if (!Number.isInteger(numericScore) || numericScore < 0 || numericScore > itemReference.maxScore) {
      setNotice({ tone: "warning", text: `Enter a whole-number score from 0 to ${itemReference.maxScore}.` });
      return;
    }

    setBusy(true);
    try {
      const result = await submitGrade(response.id, graderId, numericScore);
      setResponse(result.next ?? null);
      setLockOwner(result.next ? graderId : null);
      setScore("");
      setShowTranscript(false);
      setNotice({
        tone: "success",
        text: result.next ? "Score sealed. The next answer is locked to you." : "Score sealed. This item pool is complete.",
      });
    } catch (error) {
      setNotice({ tone: "danger", text: error instanceof Error ? error.message : "Unable to submit the score." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || busy) return;
      const targetIsInput = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;

      if (event.key === "Enter" && response && !lockedByAnother) {
        event.preventDefault();
        void submitCurrent();
      } else if (event.key.toLowerCase() === "n" && !targetIsInput && !response) {
        event.preventDefault();
        void claimNext();
      } else if (/^[0-6]$/.test(event.key) && !targetIsInput && response && !lockedByAnother) {
        setScore(event.key);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div className="page grade-page">
      <PageHeader
        eyebrow="Secure correction workspace"
        title="Manual grading console"
        description="Grade one anonymized response at a time against the published marking standard."
        actions={
          <label className="grader-switch">
            <span>Active grader</span>
            <select value={graderId} onChange={(event) => setGraderId(event.target.value)}>
              {graders.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.name} - {candidate.role}</option>
              ))}
            </select>
          </label>
        }
      />

      <div className="grade-status-strip">
        <span><span className="status-dot status-dot-good" />Pool operational</span>
        <span>Blind double-marking</span>
        <span>Item {itemReference.number}</span>
        <span>{grader.load} completed today</span>
        <span className="keyboard-hint"><kbd>N</kbd> claim next <kbd>Enter</kbd> submit</span>
      </div>

      <AnimatePresence>
        {notice && (
          <motion.div className={`notice notice-${notice.tone}`} initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {notice.text}
          </motion.div>
        )}
      </AnimatePresence>

      {!response ? (
        <motion.section className="claim-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <div className="claim-mark" aria-hidden="true"><span>07</span></div>
          <span className="eyebrow">Mathematics A / Item 03</span>
          <h2>Ready for the next response?</h2>
          <p>The assignment service will atomically reserve one answer. No other grader can view or alter it while your lock is active.</p>
          <button className="button button-primary button-large" onClick={() => void claimNext()} disabled={busy}>
            {busy ? "Securing answer..." : "Claim next answer"}
          </button>
          <span className="claim-queue">286 answers available / median wait 32 ms</span>
        </motion.section>
      ) : (
        <div className="grade-workspace">
          <section className="scan-column panel">
            <div className="panel-heading scan-heading">
              <div>
                <span className="eyebrow">Anonymized response</span>
                <h2>{response.studentAlias}</h2>
              </div>
              <Badge tone={lockedByAnother ? "warning" : "success"}>
                {lockedByAnother ? `Locked to ${owner?.name ?? "another grader"}` : "Locked to you"}
              </Badge>
            </div>

            <ScanCrop response={response} />

            <div className="transcript-section">
              <button
                type="button"
                className="transcript-toggle"
                aria-expanded={showTranscript}
                onClick={() => setShowTranscript((visible) => !visible)}
              >
                <span>
                  <strong>OCR transcript assist</strong>
                  <small>Reading aid only. The scan remains the source.</small>
                </span>
                <span>{showTranscript ? "Hide" : "Show"}</span>
              </button>
              <AnimatePresence initial={false}>
                {showTranscript && (
                  <motion.div className="transcript-copy" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                    <p>{response.ocrText}</p>
                    <span>Confidence 96.4% / preserve mathematical notation</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {lockedByAnother && (
              <div className="lock-overlay">
                <div className="lock-symbol" aria-hidden="true" />
                <span className="eyebrow">Exclusive assignment protected</span>
                <h3>{owner?.name ?? "Another grader"} holds this answer</h3>
                <p>Your grader switch was detected. The active lock prevents duplicate or overwritten work.</p>
                <button className="button button-secondary" onClick={() => lockOwner && setGraderId(lockOwner)}>Return to lock holder</button>
              </div>
            )}
          </section>

          <aside className="rubric-column">
            <section className="panel rubric-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Published standard</span>
                  <h2>Rubric</h2>
                </div>
                <span className="max-score">{itemReference.maxScore} marks</span>
              </div>
              <p className="rubric-copy">{itemReference.rubric}</p>
              <div className="anchor-list">
                {itemReference.anchors.map((anchor) => (
                  <div className="anchor-row" key={anchor.score}>
                    <span>{anchor.score}</span>
                    <p>{anchor.answer}</p>
                  </div>
                ))}
              </div>
            </section>

            <form className="panel score-panel" onSubmit={(event) => { event.preventDefault(); void submitCurrent(); }}>
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Your judgment</span>
                  <h2>Manual score</h2>
                </div>
                <span className="score-denominator">/ {itemReference.maxScore}</span>
              </div>
              <div className="score-entry">
                <input
                  aria-label={`Score out of ${itemReference.maxScore}`}
                  disabled={lockedByAnother || busy}
                  inputMode="numeric"
                  max={itemReference.maxScore}
                  min={0}
                  onChange={(event) => setScore(event.target.value)}
                  placeholder="-"
                  type="number"
                  value={score}
                />
                <span>marks</span>
              </div>
              <div className="score-buttons" aria-label="Quick score selection">
                {Array.from({ length: itemReference.maxScore + 1 }, (_, value) => (
                  <button
                    className={score === String(value) ? "selected" : ""}
                    disabled={lockedByAnother || busy}
                    key={value}
                    onClick={() => setScore(String(value))}
                    type="button"
                  >
                    {value}
                  </button>
                ))}
              </div>
              <button className="button button-primary button-full" disabled={lockedByAnother || busy || score === ""} type="submit">
                {busy ? "Sealing score..." : "Submit score and lock next"}
              </button>
              <p className="blind-note"><span aria-hidden="true">B</span> Blind pass: prior marks are never shown.</p>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
