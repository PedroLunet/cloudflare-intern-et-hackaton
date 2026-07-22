import type { LiveDashboardResponse, ProgressSnapshot } from "@exam/shared";
import { Button } from "@cloudflare/kumo/components/button";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import { CheckCircleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { getLiveDashboard, subscribeToProgress, verifyAudit } from "../api";
import type { AuditVerification } from "../api";
import { Badge, PageHeader, ProgressBar } from "../components/Primitives";

export function LivePage() {
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [dashboard, setDashboard] = useState<LiveDashboardResponse | null>(null);
  const [audit, setAudit] = useState<AuditVerification | null>(null);
  const [auditError, setAuditError] = useState(false);
  const [progressError, setProgressError] = useState("");
  const [dashboardError, setDashboardError] = useState(false);
  const [connection, setConnection] = useState<"connecting" | "stream" | "poll">("connecting");
  const [breakdown, setBreakdown] = useState<"subjects" | "regions">("subjects");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let stopped = false;
    let unsubscribe = () => {};
    setProgressError("");
    setDashboardError(false);
    setAuditError(false);
    setConnection("connecting");
    void getLiveDashboard().then((nextDashboard) => {
      if (stopped) return;
      setDashboard(nextDashboard);
      const activeExam = nextDashboard.byExam[0];
      if (!activeExam) {
        setProgressError("No active examination is available.");
        return;
      }
      unsubscribe = subscribeToProgress(
        activeExam.id,
        (snapshot) => {
          setProgress(snapshot);
          setProgressError("");
        },
        setConnection,
        (error) => setProgressError(error.message),
      );
    }).catch(() => {
      setDashboardError(true);
      setProgressError("Unable to load the active examination.");
    });
    void verifyAudit()
      .then(setAudit)
      .catch(() => setAuditError(true));
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [reloadKey]);

  if (!progress) {
    return (
      <div className="page live-page">
        <PageHeader eyebrow="Public progress" title="Correction progress" description="Live, privacy-safe correction totals for the current examination cycle." />
        {progressError ? (
          <section className="load-error surface" role="alert">
            <WarningCircleIcon aria-hidden="true" size={30} />
            <h2>Progress is temporarily unavailable</h2>
            <p>{progressError}</p>
            <Button onClick={() => setReloadKey((key) => key + 1)} variant="secondary">Try again</Button>
          </section>
        ) : <div className="page-loader" role="status"><span className="pulse-dot" />Loading correction progress...</div>}
      </div>
    );
  }

  const percentage = progress.total ? (progress.graded / progress.total) * 100 : 0;
  const remaining = Math.max(0, progress.total - progress.graded);
  const lastUpdate = new Date(progress.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const rows = breakdown === "subjects" ? dashboard?.byExam ?? [] : dashboard?.byRegion ?? [];
  const activeExam = dashboard?.byExam.find((exam) => exam.id === progress.examId);
  const conflictRate = progress.graded ? (progress.conflicts / progress.graded) * 100 : 0;

  return (
    <div className="page live-page">
      <PageHeader
        eyebrow="Public progress"
        title="Correction progress"
        description="Live progress for the active examination, with verified national breakdowns. Candidate information is never shown."
        actions={<Badge tone={connection === "connecting" ? "neutral" : "success"}>Live · {connection === "stream" ? "streaming" : connection === "poll" ? "polling" : "connecting"}</Badge>}
      />

      <section className="progress-overview surface">
        <div className="progress-primary">
          <div className="section-heading-row"><span className="eyebrow">{activeExam ? `${activeExam.name} · ${activeExam.detail}` : "Active examination"}</span><span className="updated-time">Updated {lastUpdate}</span></div>
          <div className="progress-total"><strong>{percentage.toFixed(1)}%</strong><span>complete</span></div>
          <ProgressBar label={`${percentage.toFixed(1)} percent complete`} value={percentage} />
          <p>{progress.graded.toLocaleString()} of {progress.total.toLocaleString()} responses have a final mark.</p>
        </div>
        <div className="forecast-block">
          <span>Remaining responses</span>
          <strong>{remaining.toLocaleString()}</strong>
          <p>Across {Object.keys(progress.perItem).length} examination items</p>
        </div>
      </section>

      <section className="live-stat-strip" aria-label="National correction statistics">
        <div><span>Responses in exam</span><strong>{progress.total.toLocaleString()}</strong><small>{Object.keys(progress.perItem).length} items</small></div>
        <div><span>Papers across exams</span><strong>{dashboard?.paperCount.toLocaleString() ?? "—"}</strong><small>{dashboard?.examCount ?? "—"} examinations</small></div>
        <div><span>Conflicts for review</span><strong>{progress.conflicts}</strong><small>{conflictRate.toFixed(2)}% of completed</small></div>
        <div><span>Regions reporting</span><strong>{dashboard?.regionCount ?? "—"}</strong><small>Aggregated only</small></div>
      </section>

      <section className="breakdown-surface surface">
        <div className="surface-heading breakdown-heading">
          <div><span className="eyebrow">Completion distribution</span><h2>{breakdown === "subjects" ? "By examination" : "By region"}</h2></div>
          <Tabs
            onValueChange={(value) => setBreakdown(value as "subjects" | "regions")}
            size="sm"
            tabs={[{ value: "subjects", label: "Examinations" }, { value: "regions", label: "Regions" }]}
            value={breakdown}
          />
        </div>
        {dashboardError ? (
          <div className="inline-error" role="alert"><span>Breakdown data is unavailable.</span><Button onClick={() => setReloadKey((key) => key + 1)} size="xs" variant="ghost">Retry</Button></div>
        ) : (
          <div className="bar-list">
          {rows.map((row) => {
            const value = row.total ? (row.graded / row.total) * 100 : 0;
            return (
              <div className="bar-row" key={row.name}>
                <div className="bar-label"><strong>{row.name}</strong><span>{row.detail}</span></div>
                <ProgressBar label={`${row.name} ${value.toFixed(1)} percent`} value={value} tone={breakdown === "subjects" ? "teal" : "blue"} />
                <strong className="bar-value">{value.toFixed(1)}%</strong>
              </div>
            );
          })}
          </div>
        )}
      </section>

      <section className={`audit-strip surface${auditError ? " audit-error" : ""}`}>
        <div className="audit-icon" aria-hidden="true">
          {auditError ? <WarningCircleIcon size={25} /> : <CheckCircleIcon size={25} weight={audit?.valid ? "fill" : "regular"} />}
        </div>
        <div className="audit-copy">
          <span className="eyebrow">Public audit record</span>
          <h2>{audit?.valid ? "Audit chain verified" : auditError ? "Verification unavailable" : "Verifying audit chain"}</h2>
          <p>{audit?.count.toLocaleString() ?? "—"} sequential events recomputed from origin.</p>
          <details>
            <summary>Technical details</summary>
            <code>{audit?.head ?? (auditError ? "Chain head could not be retrieved" : "Verifying chain head...")}</code>
          </details>
        </div>
        {auditError
          ? <Button onClick={() => setReloadKey((key) => key + 1)} size="xs" variant="ghost">Retry</Button>
          : <Badge tone={audit?.valid ? "success" : "neutral"}>{audit?.valid ? "Valid" : "Checking"}</Badge>}
      </section>
    </div>
  );
}
