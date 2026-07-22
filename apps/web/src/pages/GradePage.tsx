import type { GradingContextResponse, StudentResponse } from "@exam/shared";
import { Button } from "@cloudflare/kumo/components/button";
import { Empty } from "@cloudflare/kumo/components/empty";
import { Input } from "@cloudflare/kumo/components/input";
import { Select } from "@cloudflare/kumo/components/select";
import { FileTextIcon, LockKeyIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { claimResponse, getGradingContext, getScanUrl, isMockMode, submitGrade } from "../api";
import { Badge, PageHeader } from "../components/Primitives";

const graders = [
  { id: "grader-mat-1", name: "Marta Nunes", role: "Teacher", load: 18 },
  { id: "grader-mat-2", name: "Rui Melo", role: "Teacher", load: 21 },
  { id: "grader-senior", name: "Helena Ramos", role: "Senior reviewer", load: 8 },
];

function ScanCrop({ response }: { response: StudentResponse }) {
  if (!isMockMode) {
    return (
      <div className="scan-stage">
        <div className="scan-meta"><span>Original response</span><span>Secure archive</span></div>
        <div className="scan-paper">
          {response.cropKey
            ? <object aria-label={`Scanned response from ${response.studentAlias}`} className="scan-object" data={getScanUrl(response.cropKey)}><p>The scan cannot be displayed in this browser.</p></object>
            : <p className="scan-unavailable">No scan is attached to this response.</p>}
        </div>
        <div className="scan-footer"><span><span className="status-dot" />Original scan</span><span>Protected by Cloudflare Access</span></div>
      </div>
    );
  }
  return (
    <div className="scan-stage">
      <div className="scan-meta"><span>Enhanced crop</span><span>300 DPI / deskewed</span></div>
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
        <span><span className="status-dot" />Image checks passed</span>
        <span>Original scan retained</span>
      </div>
    </div>
  );
}

export function GradePage() {
  const [graderId, setGraderId] = useState(graders[0].id);
  const [queues, setQueues] = useState<GradingContextResponse["queues"]>([]);
  const [queueId, setQueueId] = useState("");
  const [contextError, setContextError] = useState("");
  const [response, setResponse] = useState<StudentResponse | null>(null);
  const [lockOwner, setLockOwner] = useState<string | null>(null);
  const [score, setScore] = useState("");
  const [showTranscript, setShowTranscript] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "danger"; text: string } | null>(null);
  const scoreInputRef = useRef<HTMLInputElement>(null);

  const activeQueue = queues.find((queue) => queue.item.id === queueId) ?? queues[0];
  const item = activeQueue?.item;
  const grader = isMockMode
    ? graders.find((candidate) => candidate.id === graderId) ?? graders[0]
    : { id: "access-authenticated", name: "Authenticated grader", role: "Access identity", load: 0 };
  const owner = graders.find((candidate) => candidate.id === lockOwner);
  const challenger = isMockMode ? graders.find((candidate) => candidate.id !== lockOwner && candidate.role === "Teacher") : undefined;
  const lockedByAnother = Boolean(response && lockOwner && lockOwner !== grader.id);

  async function claimNext() {
    if (busy || !item) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await claimResponse(item.examId, item.id, grader.id);
      setResponse(result.response);
      setLockOwner(result.response ? grader.id : null);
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
    if (!response || !item || lockedByAnother || busy) return;
    const numericScore = Number(score);
    if (!Number.isInteger(numericScore) || numericScore < 0 || numericScore > item.maxScore) {
      setNotice({ tone: "warning", text: `Enter a whole-number score from 0 to ${item.maxScore}.` });
      return;
    }

    setBusy(true);
    try {
      const result = await submitGrade(response.id, grader.id, numericScore);
      setResponse(result.next ?? null);
      setLockOwner(result.next ? grader.id : null);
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
    let active = true;
    void getGradingContext().then((context) => {
      if (!active) return;
      setQueues(context.queues);
      setQueueId(context.queues[0]?.item.id ?? "");
      if (context.queues.length === 0) setContextError("No grading queues are configured.");
    }).catch((error) => {
      if (active) setContextError(error instanceof Error ? error.message : "Unable to load grading queues.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (response && !lockedByAnother) scoreInputRef.current?.focus();
  }, [lockedByAnother, response]);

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
      } else if (/^\d$/.test(event.key) && !targetIsInput && response && !lockedByAnother) {
        setScore((current) => {
          const candidate = `${current}${event.key}`.replace(/^0+(?=\d)/, "");
          return item && Number(candidate) <= item.maxScore ? candidate : event.key;
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, item, lockedByAnother, response, score]);

  if (!activeQueue || !item) {
    return (
      <div className="page grade-page">
        <PageHeader eyebrow="Correction" title="Grade responses" description="Review the original answer, apply the published rubric, and submit one final mark." />
        {contextError
          ? <section className="load-error surface" role="alert"><h2>Grading is unavailable</h2><p>{contextError}</p></section>
          : <div className="page-loader" role="status"><span className="pulse-dot" />Loading grading queues...</div>}
      </div>
    );
  }

  return (
    <div className="page grade-page">
      <PageHeader
        eyebrow={`Correction / ${activeQueue.exam.subject}`}
        title="Grade responses"
        description="Review the original answer, apply the published rubric, and submit one final mark."
        actions={
          <Select
            className="grader-select"
            disabled={Boolean(response)}
            items={Object.fromEntries(queues.map((queue) => [queue.item.id, `${queue.exam.code} · Item ${queue.item.number}`]))}
            label="Grading queue"
            onValueChange={(value) => value && setQueueId(String(value))}
            size="sm"
            value={activeQueue.item.id}
          />
        }
      />

      <div className="task-bar">
        <div><span className="status-dot" /><strong>Pool open</strong></div>
        <span>Item {item.number}</span>
        <span>Blind marking</span>
        <span>{isMockMode ? `${grader.load} completed today` : "Access identity verified"}</span>
        <span className="keyboard-hint"><kbd>N</kbd> next <kbd>Enter</kbd> submit</span>
      </div>

      {notice && <div aria-live="polite" className={`notice notice-${notice.tone}`} role="status">{notice.text}</div>}

      {!response ? (
        <section className="claim-panel">
          <Empty
            className="claim-empty"
            contents={
              <Button loading={busy} onClick={() => void claimNext()} size="lg" variant="primary">
                {busy ? "Securing response..." : "Claim next response"}
              </Button>
            }
            description="A response will be assigned exclusively to you until its score is submitted."
            icon={<FileTextIcon aria-hidden="true" size={42} weight="light" />}
            size="lg"
            title="Ready to continue"
          />
          <p className="claim-queue">{activeQueue.pending.toLocaleString()} responses currently available</p>
        </section>
      ) : (
        <div className="grade-workspace">
          <section className="response-surface surface">
            <div className="surface-heading">
              <div>
                <span className="eyebrow">Anonymized response</span>
                <h2>{response.studentAlias}</h2>
                <p>{response.id} · Item {item.number}</p>
              </div>
              <div className="lock-actions">
                <Badge tone={lockedByAnother ? "warning" : "success"}>
                  {lockedByAnother ? `Locked to ${owner?.name ?? "another grader"}` : "Locked to you"}
                </Badge>
                {!lockedByAnother && challenger && (
                  <button
                    className="quiet-link"
                    disabled={busy}
                    onClick={() => {
                      setGraderId(challenger.id);
                      setNotice({ tone: "warning", text: `${challenger.name} was denied access. ${owner?.name ?? grader.name}'s lock remains intact.` });
                    }}
                    type="button"
                  >
                    Test lock
                  </button>
                )}
              </div>
            </div>

            <ScanCrop response={response} />

            <div className="transcript-section">
              <button className="transcript-toggle" aria-expanded={showTranscript} onClick={() => setShowTranscript((visible) => !visible)} type="button">
                <span><strong>OCR reading aid</strong><small>The original scan remains authoritative.</small></span>
                <span>{showTranscript ? "Hide" : "View transcript"}</span>
              </button>
              {showTranscript && <div className="transcript-copy"><p>{response.ocrText}</p><span>{isMockMode ? "96.4% confidence · mathematical notation preserved" : "Machine transcription · verify against the original scan"}</span></div>}
            </div>

            {lockedByAnother && (
              <div className="lock-overlay">
                <LockKeyIcon aria-hidden="true" size={38} weight="light" />
                <h3>{owner?.name ?? "Another grader"} holds this response</h3>
                <p>The active assignment prevents duplicate or overwritten work.</p>
                <Button onClick={() => lockOwner && setGraderId(lockOwner)} variant="secondary">Return to lock holder</Button>
              </div>
            )}
          </section>

          <form className="grading-panel surface" onSubmit={(event) => { event.preventDefault(); void submitCurrent(); }}>
            <div className="surface-heading grading-heading">
              <div><span className="eyebrow">Published standard</span><h2>Score response</h2></div>
              <Badge tone="neutral">{item.maxScore} marks</Badge>
            </div>

            <p className="rubric-copy">{item.rubric}</p>
            <div className="anchor-list">
              {item.anchors.map((anchor) => (
                <div className="anchor-row" key={anchor.score}><span>{anchor.score}</span><p>{anchor.answer}</p></div>
              ))}
            </div>

            <div className="score-section">
              <div className="score-entry">
                <Input
                  aria-label={`Score out of ${item.maxScore}`}
                  className="score-input"
                  disabled={lockedByAnother || busy}
                  inputMode="numeric"
                  max={item.maxScore}
                  min={0}
                  onChange={(event) => setScore(event.target.value)}
                  placeholder="—"
                  ref={scoreInputRef}
                  size="lg"
                  type="number"
                  value={score}
                />
                <span>out of {item.maxScore}</span>
              </div>
              <div className="score-buttons" aria-label="Quick score selection">
                {Array.from({ length: item.maxScore + 1 }, (_, value) => (
                  <button className={score === String(value) ? "selected" : ""} disabled={lockedByAnother || busy} key={value} onClick={() => setScore(String(value))} type="button">{value}</button>
                ))}
              </div>
              <Button className="button-full" disabled={lockedByAnother || busy || score === ""} loading={busy} type="submit" variant="primary">
                {busy ? "Submitting score..." : "Submit and open next"}
              </Button>
              <p className="blind-note"><LockKeyIcon aria-hidden="true" size={14} /> Prior marks are hidden during blind marking.</p>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
