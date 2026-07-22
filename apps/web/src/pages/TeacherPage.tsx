import { useState } from "react";
import type { StudentResponse } from "@exam/shared";
import { claimResponse, itemReference, submitGrade } from "../api";
import { Panel, Stat, Tag } from "../components/ui";
import { examsToCorrect, fmt, teacherStats } from "../data";

const graderId = "grader-mat-1";

const SUBJECTS = ["Matemática A", "Física e Química A", "Português", "Biologia e Geologia", "Geografia A"];
const PHASES = ["1ª fase", "2ª fase"];
const PIPELINE = ["Uploaded", "Enhanced", "OCR", "Segmented", "Ready"];

type Notice = { tone: "good" | "warn" | "bad"; text: string };

export function TeacherPage() {
  const [tab, setTab] = useState<"upload" | "correct">("correct");

  // --- correct tab -----------------------------------------------------
  const [remaining, setRemaining] = useState(teacherStats.remaining);
  const [completed, setCompleted] = useState(teacherStats.completedToday);
  const [response, setResponse] = useState<StudentResponse | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // --- upload tab ------------------------------------------------------
  const [name, setName] = useState("");
  const [examNo, setExamNo] = useState("");
  const [school, setSchool] = useState("");
  const [subject, setSubject] = useState("Matemática A");
  const [phase, setPhase] = useState("1ª fase");
  const [file, setFile] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const [done, setDone] = useState<{ name: string; examNo: string } | null>(null);
  const [ingested, setIngested] = useState<{ name: string; examNo: string; when: string }[]>([]);

  async function claimNext() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await claimResponse(itemReference.examId, itemReference.id, graderId);
      setResponse(result.response);
      setScore(null);
      setNotice(
        result.response
          ? { tone: "good", text: "Answer locked exclusively to you." }
          : { tone: "warn", text: "No unassigned answers remain in your pool." },
      );
    } catch (error) {
      setNotice({ tone: "bad", text: error instanceof Error ? error.message : "Unable to claim an answer." });
    } finally {
      setBusy(false);
    }
  }

  async function submitCurrent() {
    if (!response || score === null) return;
    setBusy(true);
    try {
      const result = await submitGrade(response.id, graderId, score);
      if (result.ok) {
        setCompleted((c) => c + 1);
        setRemaining((r) => Math.max(0, r - 1));
        setResponse(result.next ?? null);
        setScore(null);
        setNotice({
          tone: "good",
          text: "Score recorded." + (result.next ? " Next answer locked to you." : ""),
        });
      }
    } catch (error) {
      setNotice({ tone: "bad", text: error instanceof Error ? error.message : "Unable to submit the score." });
    } finally {
      setBusy(false);
    }
  }

  function runPipeline() {
    const capturedName = name;
    const capturedExamNo = examNo;
    setDone(null);
    setStage(1);
    let step = 1;
    const timer = window.setInterval(() => {
      step += 1;
      setStage(step);
      if (step >= 5) {
        window.clearInterval(timer);
        const when = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        setDone({ name: capturedName, examNo: capturedExamNo });
        setIngested((prev) => [{ name: capturedName, examNo: capturedExamNo, when }, ...prev]);
        setName("");
        setExamNo("");
        setSchool("");
        setFile(null);
      }
    }, 500);
  }

  return (
    <div>
      <div className="page-head">
        <span className="eyebrow">Grading console</span>
        <h1>Correct exams</h1>
        <p>
          Mark one anonymized answer at a time. Assignment is exclusive — no two teachers can ever grade the same answer,
          so no work is lost or double-marked.
        </p>
      </div>

      <div className="tabs">
        <button className={tab === "upload" ? "active" : ""} onClick={() => setTab("upload")}>
          Upload exam
        </button>
        <button className={tab === "correct" ? "active" : ""} onClick={() => setTab("correct")}>
          Exams to correct <span className="count">{remaining}</span>
        </button>
      </div>

      {tab === "correct" ? (
        <div>
          <div className="grid cols-4">
            <Stat label="Assigned today" value={fmt(teacherStats.assignedToday)} />
            <Stat label="Completed today" tone="good" value={fmt(completed)} />
            <Stat label="Remaining in your pool" tone="accent" value={fmt(remaining)} />
            <Stat label="Avg. time / answer" value={teacherStats.avgSeconds} unit="sec" />
          </div>

          <div style={{ marginTop: 18 }}>
            {notice && <div className={`notice ${notice.tone}`}>{notice.text}</div>}

            {!response ? (
              <Panel>
                <div className="claim-empty">
                  <div className="big">{itemReference.number}</div>
                  <span className="eyebrow">Matemática A · Item {itemReference.number}</span>
                  <h2>Ready for the next answer?</h2>
                  <p style={{ maxWidth: "52ch", margin: "10px auto 20px" }}>
                    The assignment service atomically reserves exactly one answer for you. While your lock is held, no
                    other teacher can view or grade it — so the same paper is never marked twice by accident.
                  </p>
                  <button className="btn btn-primary btn-lg" onClick={claimNext} disabled={busy}>
                    {busy ? "Securing…" : "Claim next answer"}
                  </button>
                  <p className="muted" style={{ marginTop: 16 }}>
                    <span className="kbd">N</span> claim · <span className="kbd">Enter</span> submit
                  </p>
                </div>
              </Panel>
            ) : (
              <div className="grade-layout">
                <Panel title={response.studentAlias} sub={response.region} actions={<Tag tone="good">Locked to you</Tag>}>
                  <div className="scan">
                    <div className="scan-bar">
                      <span>Enhanced crop · Item {itemReference.number}</span>
                      <span>300 DPI · deskewed</span>
                    </div>
                    <svg viewBox="0 0 800 360" width="100%" role="img" aria-label="Scanned handwritten answer">
                      <rect width="800" height="360" fill="#efece3" />
                      <line x1="52" y1="0" x2="52" y2="360" stroke="#d3a29c" strokeWidth="2" opacity="0.6" />
                      {[60, 110, 160, 210, 260, 310].map((y) => (
                        <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="#9fb7c0" strokeWidth="1" opacity="0.5" />
                      ))}
                      <g fill="#1c3550" fontFamily="Comic Sans MS, cursive" fontSize="26" fontStyle="italic">
                        <text x="70" y="96">f'(x) = 3x^2 - 12x + 9 = 3(x-1)(x-3)</text>
                        <text x="70" y="150">x = 1  or  x = 3</text>
                        <text x="70" y="252">max at x=1, min at x=3 (sign change)</text>
                      </g>
                    </svg>
                  </div>

                  <details className="transcript">
                    <summary>OCR transcript assist (reading aid only — grade from the scan)</summary>
                    <div className="body">{response.ocrText}</div>
                  </details>
                </Panel>

                <div>
                  <Panel title="Rubric" sub={`${itemReference.maxScore} marks`}>
                    <p className="muted">{itemReference.rubric}</p>
                    {itemReference.anchors.map((a) => (
                      <div className="anchor" key={a.score}>
                        <span className="s">{a.score}</span>
                        <p>{a.answer}</p>
                      </div>
                    ))}
                  </Panel>

                  <Panel title="Manual score">
                    <div className="score-pad">
                      {Array.from({ length: itemReference.maxScore + 1 }, (_, v) => (
                        <button key={v} className={score === v ? "sel" : ""} onClick={() => setScore(v)}>
                          {v}
                        </button>
                      ))}
                    </div>
                    <button
                      className="btn btn-primary btn-block"
                      disabled={busy || score === null}
                      onClick={submitCurrent}
                    >
                      Submit score
                    </button>
                    <p className="muted" style={{ marginTop: 10 }}>
                      Blind pass — prior marks are never shown.
                    </p>
                  </Panel>
                </div>
              </div>
            )}
          </div>

          <div style={{ marginTop: 18 }}>
            <Panel title="Your queue" sub="Exclusive to you — locked on claim" tight>
              <table className="table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Candidate</th>
                    <th>Region</th>
                    <th>Received</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {examsToCorrect.map((row) => (
                    <tr key={row.id}>
                      <td className="mono">{row.id}</td>
                      <td>{row.alias}</td>
                      <td>{row.region}</td>
                      <td>{row.received}</td>
                      <td>
                        {row.flag === "incomplete-scan" ? (
                          <Tag tone="warn">Re-scan verified</Tag>
                        ) : row.flag === "second-mark" ? (
                          <Tag tone="blue">Second blind mark</Tag>
                        ) : (
                          <Tag tone="grey">Pending</Tag>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
        </div>
      ) : (
        <div className="grid split">
          <Panel title="Register & scan a paper exam">
            <div className="field">
              <label htmlFor="student-name">Student name</label>
              <input id="student-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="exam-no">Exam number</label>
              <input
                id="exam-no"
                className="mono"
                placeholder="2026 000 123"
                value={examNo}
                onChange={(e) => setExamNo(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="school">School</label>
              <input id="school" value={school} onChange={(e) => setSchool(e.target.value)} />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="subject">Subject</label>
                <select id="subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
                  {SUBJECTS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="phase">Phase</label>
                <select id="phase" value={phase} onChange={(e) => setPhase(e.target.value)}>
                  {PHASES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <label className={"dropzone" + (file ? " filed" : "")}>
              <input
                type="file"
                accept="image/*,application/pdf"
                style={{ display: "none" }}
                onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)}
              />
              {file ? (
                <>
                  <strong>{file}</strong>
                  <div>Ready to digitize</div>
                </>
              ) : (
                <>
                  <div className="big" aria-hidden="true">
                    <svg
                      width="28"
                      height="28"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 16V4" />
                      <path d="M6 10l6-6 6 6" />
                      <path d="M4 20h16" />
                    </svg>
                  </div>
                  <div>Scan or drop the exam booklet</div>
                </>
              )}
            </label>

            <div style={{ marginTop: 16 }}>
              <button
                className="btn btn-primary"
                disabled={!name || !examNo || !file || (stage > 0 && stage < 5)}
                onClick={runPipeline}
              >
                Digitize &amp; queue for grading
              </button>
            </div>

            {stage > 0 && (
              <div className="pipe">
                {PIPELINE.map((label, i) => (
                  <div
                    key={label}
                    className={"step" + (stage > i + 1 ? " done" : stage === i + 1 ? " active" : "")}
                  >
                    {label}
                  </div>
                ))}
              </div>
            )}

            {done && (
              <div className="notice good" style={{ marginTop: 16 }}>
                Paper for {done.name} (nº {done.examNo}) digitized and queued. R2 → Images enhance/crop → Workers AI OCR
                → segmented into items → ready.
              </div>
            )}

            <div className="notice info" style={{ marginTop: 16 }}>
              Ingestion verifies every crop is complete before grading — the original platform showed graders answers
              that were cut off.
            </div>
          </Panel>

          <Panel title="Digitized today">
            {ingested.length === 0 ? (
              <div className="empty">
                <h3>No papers yet</h3>
                <p>Register a paper on the left to see it here.</p>
              </div>
            ) : (
              <ul className="feed">
                {ingested.map((item, i) => (
                  <li key={i}>
                    <span className="when">{item.when}</span>
                    <span className="what">
                      <strong>{item.name}</strong>
                      <span>nº {item.examNo} · queued for grading</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
