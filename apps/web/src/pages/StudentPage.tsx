import { useState } from "react";
import { Panel, Tag } from "../components/ui";
import { studentGrades, studentProfile, type GradeStatus } from "../data";

interface ReviewRequest {
  code: string;
  subject: string;
  reason: string;
  when: string;
}

function statusTag(status: GradeStatus) {
  if (status === "Published") return <Tag tone="good">Published</Tag>;
  if (status === "Revised") return <Tag tone="blue">Revised</Tag>;
  return <Tag tone="warn">Under review</Tag>;
}

export function StudentPage() {
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [requests, setRequests] = useState<ReviewRequest[]>([]);

  const average = (studentGrades.reduce((s, g) => s + g.grade, 0) / studentGrades.length).toFixed(1);

  function submitReview(code: string, subject: string) {
    const when = new Date().toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    setRequests((prev) => [{ code, subject, reason: reason.trim() || "Review of the awarded mark requested.", when }, ...prev]);
    setOpenCode(null);
    setReason("");
  }

  const requestedCodes = new Set(requests.map((r) => r.code));

  return (
    <div>
      <div className="page-head">
        <span className="eyebrow">Candidate portal</span>
        <h1>Your examination results</h1>

      </div>

      <div className="grid split">
        <div>
          <Panel title="Grades · 1ª fase" sub={`${studentGrades.length} subjects · national scale 0–20`} tight>
            {studentGrades.map((grade) => {
              const requested = requestedCodes.has(grade.code);
              return (
                <div key={grade.code}>
                  <div className="gradecard">
                    <div className="subj">
                      <strong>{grade.subject}</strong>
                      <span>
                        Code {grade.code} · {grade.phase}
                      </span>
                      {grade.note && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{grade.note}</div>}
                    </div>
                    <div className="actions">
                      <div className="big-grade">
                        {grade.grade.toFixed(1)}
                        <small>/20</small>
                      </div>
                      <div className="wrap-gap" style={{ justifyContent: "flex-end" }}>
                        {statusTag(grade.status)}
                        {requested && <Tag tone="warn">Review requested</Tag>}
                      </div>
                      <div className="wrap-gap" style={{ justifyContent: "flex-end" }}>
                        <a className="btn btn-sm" href="/corrected-exam-demo.pdf" download>
                          Corrected exam (PDF)
                        </a>
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={requested}
                          onClick={() => setOpenCode(openCode === grade.code ? null : grade.code)}
                        >
                          {requested ? "Requested" : "Request review"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {openCode === grade.code && (
                    <div style={{ padding: "0 18px 18px" }}>
                      <div className="notice info">
                        A review re-opens the paper for a fresh blind mark by a different accredited teacher. Your original
                        mark cannot go down.
                      </div>
                      <div className="field">
                        <label htmlFor={`reason-${grade.code}`}>Reason (optional)</label>
                        <textarea
                          id={`reason-${grade.code}`}
                          placeholder="e.g. Item 3 — I believe my justification was complete."
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                        />
                      </div>
                      <div className="wrap-gap">
                        <button className="btn btn-primary" onClick={() => submitReview(grade.code, grade.subject)}>
                          Submit review request
                        </button>
                        <button className="btn" onClick={() => { setOpenCode(null); setReason(""); }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Panel>

          <Panel title="Review requests" sub="Track anything you've asked to be re-marked">
            {requests.length === 0 ? (
              <div className="empty">
                <h3>No review requests</h3>
                <p>Use “Request review” on any subject above.</p>
              </div>
            ) : (
              <ul className="feed">
                {requests.map((request, index) => (
                  <li key={index}>
                    <span className="when">{request.when}</span>
                    <span className="what">
                      <strong>
                        {request.subject} · code {request.code}
                      </strong>
                      <span>{request.reason}</span>
                      <span className="mt8">
                        <Tag tone="warn">Queued for a second blind mark</Tag>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div>
          <Panel title="Candidate">
            <div className="row between">
              <span className="muted">Name</span>
              <strong>{studentProfile.name}</strong>
            </div>
            <div className="row between mt8">
              <span className="muted">Exam number</span>
              <span className="mono">{studentProfile.examNumber}</span>
            </div>
            <div className="row between mt8">
              <span className="muted">School</span>
              <span style={{ textAlign: "right" }}>{studentProfile.school}</span>
            </div>
            <div className="row between mt8">
              <span className="muted">Region</span>
              <span>{studentProfile.region}</span>
            </div>
            <hr style={{ border: "none", borderTop: "1px solid var(--border-soft)", margin: "16px 0" }} />
            <div className="row between">
              <span className="muted">Average</span>
              <strong style={{ fontSize: 20 }}>{average} / 20</strong>
            </div>
          </Panel>


        </div>
      </div>
    </div>
  );
}
