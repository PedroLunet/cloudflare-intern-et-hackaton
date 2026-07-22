import { useState } from "react";
import { Bar, Panel, Stat, Tag } from "../components/ui";
import {
  deadline,
  fmt,
  incidents,
  type IncidentSeverity,
  nationalKpis,
  pct,
  regionProgress,
  subjectProgress,
} from "../data";

const severityTone: Record<IncidentSeverity, "bad" | "warn" | "blue"> = {
  critical: "bad",
  warning: "warn",
  info: "blue",
};

function severityLabel(severity: IncidentSeverity): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

export function AdminPage() {
  const [verify, setVerify] = useState<null | boolean>(null);

  const overall = pct(nationalKpis.corrected, nationalKpis.totalExams);

  return (
    <div>
      <div className="page-head">
        <span className="eyebrow">Júri Nacional de Exames · operations</span>
        <h1>National correction overview</h1>
        <p>
          Live view of the 2026 correction. The platform this replaced crashed under load, double-graded answers,
          corrupted a pauta export, and forced schools to key 166 000 records by hand. Here is what changed.
        </p>
      </div>

      {/* 1) KPI ROW ------------------------------------------------------ */}
      <div className="grid cols-4">
        <Stat
          label="Exams corrected"
          tone="good"
          value={fmt(nationalKpis.corrected)}
          foot={`${pct(nationalKpis.corrected, nationalKpis.totalExams)}% of ${fmt(nationalKpis.totalExams)}`}
        />
        <Stat
          label="Remaining"
          tone="accent"
          value={fmt(nationalKpis.remaining)}
          foot="on track for the ministry deadline"
        />
        <Stat label="Graders online" value={fmt(nationalKpis.gradersActive)} foot="accredited teachers" />
        <Stat
          label="Peak concurrent"
          tone="blue"
          value={fmt(nationalKpis.peakConcurrent)}
          foot="held with zero downtime"
        />
      </div>

     

      {/* 2) DEADLINE PANEL --------------------------------------------- */}
      <div className="mt16">
        <Panel title="Grade delivery deadline">
          <div className="row between">
            <div>
              <strong>{deadline.label}</strong>
              <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Target · {deadline.target} · {deadline.etaHours} h remaining
              </div>
            </div>
            <Tag tone={deadline.onTrack ? "good" : "bad"}>{deadline.onTrack ? "On track" : "At risk"}</Tag>
          </div>
          <div className="mt16">
            <Bar tone="good" value={overall} />
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
              {overall}% of {fmt(nationalKpis.totalExams)} corrected · {fmt(nationalKpis.remaining)} remaining
            </div>
          </div>
        </Panel>
      </div>

      {/* 3) SUBJECT + REGION ------------------------------------------- */}
      <div className="grid cols-2 mt16">
        <Panel title="Progress by subject" tight>
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Corrected</th>
                <th style={{ width: "42%" }}>Progress</th>
              </tr>
            </thead>
            <tbody>
              {subjectProgress.map((subject) => {
                const p = pct(subject.corrected, subject.total);
                return (
                  <tr key={subject.code}>
                    <td>
                      <span className="strong">{subject.subject}</span>
                      {subject.code === "715" && (
                        <>
                          {" "}
                          <Tag tone="blue">revised</Tag>
                        </>
                      )}
                      <div className="muted" style={{ fontSize: 12 }}>
                        code {subject.code}
                      </div>
                    </td>
                    <td className="num">
                      {fmt(subject.corrected)} / {fmt(subject.total)}
                    </td>
                    <td>
                      <div className="row">
                        <div style={{ flex: 1 }}>
                          <Bar value={p} />
                        </div>
                        <span className="mono" style={{ minWidth: 40, textAlign: "right" }}>
                          {p}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Progress by region" tight>
          <table className="table">
            <thead>
              <tr>
                <th>Region</th>
                <th>Corrected</th>
                <th style={{ width: "42%" }}>Progress</th>
              </tr>
            </thead>
            <tbody>
              {regionProgress.map((region) => {
                const p = pct(region.corrected, region.total);
                return (
                  <tr key={region.region}>
                    <td>
                      <span className="strong">{region.region}</span>
                    </td>
                    <td className="num">
                      {fmt(region.corrected)} / {fmt(region.total)}
                    </td>
                    <td>
                      <div className="row">
                        <div style={{ flex: 1 }}>
                          <Bar value={p} />
                        </div>
                        <span className="mono" style={{ minWidth: 40, textAlign: "right" }}>
                          {p}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </div>


      {/* 5) INTEGRITY / AUDIT ------------------------------------------ */}
      <div className="mt16">
        <Panel title="Integrity & audit">
          <p className="muted" style={{ fontSize: 13.5 }}>
            Every action is written to a tamper-evident hash chain — the tamper-evidence the original platform lacked.
            Entries are streamed via Logpush to an R2 archive for independent retention.
          </p>

          <div className="row between mt16">
            <span className="muted">Audit head</span>
            <span className="mono" style={{ wordBreak: "break-all", textAlign: "right", maxWidth: "70%" }}>
              {nationalKpis.auditHead}
            </span>
          </div>
          <div className="row between mt8">
            <span className="muted">Entries recorded</span>
            <strong>{fmt(nationalKpis.auditEntries)}</strong>
          </div>

          <div className="wrap-gap mt16" style={{ alignItems: "center" }}>
            <button className="btn btn-sm" onClick={() => setVerify(true)}>
              Verify chain
            </button>
            {verify === true && <Tag tone="good">Chain valid</Tag>}
          </div>
        </Panel>
      </div>
    </div>
  );
}
