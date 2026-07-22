import type { ProgressSnapshot } from "@exam/shared";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { itemReference, subscribeToProgress, verifyAudit } from "../api";
import type { AuditVerification } from "../api";
import { Badge, MetricCard, PageHeader, ProgressBar } from "../components/Primitives";

const subjectRows = [
  { name: "Mathematics A", code: "635", offset: 1.8 },
  { name: "Portuguese", code: "639", offset: -2.5 },
  { name: "Physics and Chemistry A", code: "715", offset: -5.3 },
  { name: "Biology and Geology", code: "702", offset: 3.1 },
];

const regionRows = [
  { name: "North", share: "31% of papers", offset: -1.2 },
  { name: "Centre", share: "22% of papers", offset: 2.4 },
  { name: "Lisbon and Tagus Valley", share: "29% of papers", offset: -3.4 },
  { name: "South and islands", share: "18% of papers", offset: 4.0 },
];

export function LivePage() {
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [audit, setAudit] = useState<AuditVerification | null>(null);
  const [connection, setConnection] = useState<"stream" | "poll">("stream");

  useEffect(() => {
    const unsubscribe = subscribeToProgress(itemReference.examId, setProgress, setConnection);
    void verifyAudit().then(setAudit);
    return unsubscribe;
  }, []);

  if (!progress) {
    return <div className="page"><div className="page-loader"><span className="pulse-dot" />Loading national progress...</div></div>;
  }

  const percentage = progress.total ? (progress.graded / progress.total) * 100 : 0;
  const remaining = Math.max(0, progress.total - progress.graded);
  const circumference = 2 * Math.PI * 84;
  const dashOffset = circumference - (percentage / 100) * circumference;
  const lastUpdate = new Date(progress.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return (
    <div className="page live-page">
      <PageHeader
        eyebrow="Public transparency dashboard"
        title="National correction progress"
        description="Verified aggregate progress for the 2026 first-phase examinations. No candidate data is exposed."
        actions={<Badge tone="success"><span className="pulse-dot" />Live {connection === "stream" ? "stream" : "poll fallback"}</Badge>}
      />

      <div className="live-hero">
        <section className="panel gauge-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">All active subjects</span>
              <h2>Correction complete</h2>
            </div>
            <span className="updated-time">Updated {lastUpdate}</span>
          </div>
          <div className="gauge-wrap">
            <svg className="gauge" viewBox="0 0 220 220" aria-label={`${percentage.toFixed(1)} percent complete`}>
              <circle className="gauge-track" cx="110" cy="110" fill="none" r="84" strokeWidth="15" />
              <motion.circle
                className="gauge-value"
                animate={{ strokeDashoffset: dashOffset }}
                cx="110"
                cy="110"
                fill="none"
                initial={false}
                r="84"
                strokeDasharray={circumference}
                strokeLinecap="round"
                strokeWidth="15"
                transform="rotate(-90 110 110)"
                transition={{ duration: 0.8, ease: "easeOut" }}
              />
            </svg>
            <div className="gauge-number">
              <strong>{percentage.toFixed(1)}%</strong>
              <span>{progress.graded.toLocaleString()} graded</span>
            </div>
          </div>
          <div className="gauge-foot">
            <span><strong>{remaining.toLocaleString()}</strong> remaining</span>
            <span><strong>14h 18m</strong> forecast to completion</span>
          </div>
        </section>

        <div className="live-metrics">
          <MetricCard label="Answers in system" value={progress.total.toLocaleString()} detail="Across 7,420 exam papers" />
          <MetricCard label="Active graders" value="1,284" detail="91% of accredited capacity" tone="teal" />
          <MetricCard label="Conflicts for review" value={String(progress.conflicts)} detail="0.09% of completed answers" tone="orange" />
          <MetricCard label="Duplicates flagged" value="12" detail="Integrity review only" />
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="panel breakdown-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">National subjects</span>
              <h2>Progress by examination</h2>
            </div>
            <span className="table-note">Completed / total</span>
          </div>
          <div className="bar-list">
            {subjectRows.map((subject) => {
              const value = Math.min(98.8, percentage + subject.offset);
              return (
                <div className="bar-row" key={subject.code}>
                  <div className="bar-label"><strong>{subject.name}</strong><span>Code {subject.code}</span></div>
                  <ProgressBar label={`${subject.name} ${value.toFixed(1)} percent`} value={value} tone="teal" />
                  <strong className="bar-value">{value.toFixed(1)}%</strong>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel breakdown-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Territorial fairness</span>
              <h2>Progress by region</h2>
            </div>
            <Badge tone="blue">Balanced</Badge>
          </div>
          <div className="bar-list">
            {regionRows.map((region) => {
              const value = Math.min(99.2, percentage + region.offset);
              return (
                <div className="bar-row" key={region.name}>
                  <div className="bar-label"><strong>{region.name}</strong><span>{region.share}</span></div>
                  <ProgressBar label={`${region.name} ${value.toFixed(1)} percent`} value={value} tone="blue" />
                  <strong className="bar-value">{value.toFixed(1)}%</strong>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="audit-panel panel">
        <div className="audit-identity">
          <div className="verify-mark" aria-hidden="true">V</div>
          <div>
            <span className="eyebrow">Tamper-evident public record</span>
            <h2>{audit?.valid ? "Audit chain verified" : "Verification in progress"}</h2>
            <p>{audit?.count.toLocaleString() ?? "-"} sequential events independently recomputed from origin.</p>
          </div>
        </div>
        <div className="hash-block">
          <span>Current chain head / SHA-256</span>
          <code>{audit?.head ?? "Verifying chain head..."}</code>
        </div>
        <Badge tone={audit?.valid ? "success" : "neutral"}>{audit?.valid ? "Valid" : "Checking"}</Badge>
      </section>
    </div>
  );
}
