import type { OpsDashboardResponse } from "@exam/shared";
import { Button } from "@cloudflare/kumo/components/button";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { getOpsDashboard } from "../api";
import { Badge, PageHeader, ProgressBar } from "../components/Primitives";

const incidentTitles: Record<OpsDashboardResponse["incidents"][number]["type"], string> = {
  pipeline: "Pipeline event",
  security: "Security event",
  integrity: "Integrity review",
  deadline: "Deadline event",
  delivery: "Delivery event",
};

export function OpsPage() {
  const [dashboard, setDashboard] = useState<OpsDashboardResponse | null>(null);
  const [error, setError] = useState("");
  const [incidentConsoleOpen, setIncidentConsoleOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setError("");
    void getOpsDashboard()
      .then(setDashboard)
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : "Unable to load operations data."));
  }, [reloadKey]);

  if (!dashboard) {
    return (
      <div className="page ops-page">
        <PageHeader eyebrow="Ministry operations" title="Examination operations" description="Monitor intake, correction readiness, and exceptions across examination centres." />
        {error ? (
          <section className="load-error surface" role="alert">
            <WarningCircleIcon aria-hidden="true" size={30} />
            <h2>Operations data is unavailable</h2>
            <p>{error}</p>
            <Button onClick={() => setReloadKey((key) => key + 1)} variant="secondary">Try again</Button>
          </section>
        ) : <div className="page-loader" role="status"><span className="pulse-dot" />Loading operations data...</div>}
      </div>
    );
  }

  const readyRate = dashboard.papers.total ? (dashboard.papers.ready / dashboard.papers.total) * 100 : 0;
  const gradedRate = dashboard.grading.total ? (dashboard.grading.graded / dashboard.grading.total) * 100 : 0;
  const openIncidents = dashboard.incidents.filter((incident) => !incident.resolved);
  const highlightedIncident = openIncidents[0] ?? dashboard.incidents[0];
  const pipeline = [
    { label: "Received", value: dashboard.papers.total, detail: "100%", state: "complete" },
    { label: "Processing", value: dashboard.papers.processing, detail: `${dashboard.papers.total ? ((dashboard.papers.processing / dashboard.papers.total) * 100).toFixed(1) : "0.0"}%`, state: dashboard.papers.processing ? "active" : "complete" },
    { label: "Ready", value: dashboard.papers.ready, detail: `${readyRate.toFixed(1)}%`, state: dashboard.papers.error ? "active" : "complete" },
    { label: "Graded", value: dashboard.grading.graded, detail: `${gradedRate.toFixed(1)}%`, state: gradedRate === 100 ? "complete" : "active" },
  ];
  const schools = dashboard.schools.map((school) => {
    const ready = school.papers ? Math.round((school.ready / school.papers) * 100) : 0;
    const graded = school.totalResponses ? Math.round((school.gradedResponses / school.totalResponses) * 100) : 0;
    return { ...school, readyPercent: ready, gradedPercent: graded, status: ready >= 95 && graded >= 75 ? "On track" : "Watch" };
  });

  function exportReport() {
    const rows = [
      ["School", "Region", "Papers", "Ready", "Graded", "Status"],
      ...schools.map((school) => [school.name, school.region, school.papers, school.readyPercent, school.gradedPercent, school.status]),
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "examination-centres-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page ops-page">
      <PageHeader
        eyebrow="Ministry operations"
        title="Examination operations"
        description="Monitor intake, correction readiness, and exceptions across examination centres."
        actions={<Badge tone={openIncidents.length ? "warning" : "success"}>{openIncidents.length ? `${openIncidents.length} open incident${openIncidents.length === 1 ? "" : "s"}` : "No open incidents"}</Badge>}
      />

      <section className="ops-stat-strip surface" aria-label="Operational metrics">
        <div><span>Papers received</span><strong>{dashboard.papers.total.toLocaleString()}</strong><small>Across {schools.length} centres</small></div>
        <div><span>Papers ready</span><strong>{readyRate.toFixed(1)}%</strong><small>{dashboard.papers.ready.toLocaleString()} ready</small></div>
        <div><span>Responses graded</span><strong>{gradedRate.toFixed(1)}%</strong><small>{dashboard.grading.graded.toLocaleString()} final</small></div>
        <div><span>Conflicts</span><strong>{dashboard.grading.conflicts.toLocaleString()}</strong><small>Awaiting review</small></div>
      </section>

      <section className="surface pipeline-panel">
        <div className="surface-heading">
          <div><span className="eyebrow">Digitization</span><h2>Paper pipeline</h2></div>
          <Badge tone={dashboard.papers.error ? "warning" : "success"}>{dashboard.papers.error ? `${dashboard.papers.error} errors` : "Pipeline healthy"}</Badge>
        </div>
        <div className="pipeline-flow">
          {pipeline.map((stage, index) => (
            <div className={`pipeline-stage pipeline-${stage.state}`} key={stage.label}>
              <div className="pipeline-step"><span>{index + 1}</span>{index < pipeline.length - 1 && <i />}</div>
              <span className="pipeline-label">{stage.label}</span>
              <strong>{stage.value.toLocaleString()}</strong>
              <small>{stage.detail} of intake</small>
            </div>
          ))}
        </div>
        <div className="pipeline-diagnostics">
          <span>Uploaded <strong>{dashboard.papers.uploaded.toLocaleString()}</strong></span>
          <span>Processing <strong>{dashboard.papers.processing.toLocaleString()}</strong></span>
          <span>Ready <strong>{dashboard.papers.ready.toLocaleString()}</strong></span>
          <span>Errors <strong>{dashboard.papers.error.toLocaleString()}</strong></span>
        </div>
      </section>

      <div className="ops-grid">
        <section className="surface school-panel">
          <div className="surface-heading">
            <div><span className="eyebrow">Centre readiness</span><h2>Examination centres</h2></div>
            <Button onClick={exportReport} size="xs" type="button" variant="ghost">Export report</Button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>School</th><th>Papers</th><th>Ready</th><th>Graded</th><th>Status</th></tr></thead>
              <tbody>
                {schools.map((school) => (
                  <tr key={school.id}>
                    <td data-label="School"><strong>{school.name}</strong><span>{school.region}</span></td>
                    <td data-label="Papers">{school.papers}</td>
                    <td data-label="Ready">{school.readyPercent}%</td>
                    <td data-label="Graded"><div className="table-progress"><ProgressBar value={school.gradedPercent} /><span>{school.gradedPercent}%</span></div></td>
                    <td data-label="Status"><Badge tone={school.status === "On track" ? "success" : "warning"}>{school.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="surface incident-panel">
          <div className="surface-heading">
            <div><span className="eyebrow">Operational record</span><h2>Incidents</h2></div>
            <Badge tone={openIncidents.length ? "warning" : "success"}>{openIncidents.length} open</Badge>
          </div>
          {dashboard.incidents.length ? (
            <div className="incident-list">
              {dashboard.incidents.map((incident) => (
                <div className="incident-row" key={incident.id}>
                  <div className={`incident-line incident-${incident.resolved ? "success" : "warning"}`}><span /></div>
                  <div>
                    <span className="incident-time">{new Date(incident.ts).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                    <strong>{incidentTitles[incident.type]}</strong>
                    <p>{incident.message}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="empty-copy">No operational incidents have been recorded.</p>}
          {highlightedIncident && (
            <>
              <Button aria-expanded={incidentConsoleOpen} className="button-full" onClick={() => setIncidentConsoleOpen((open) => !open)} type="button" variant="outline">
                {incidentConsoleOpen ? "Close incident details" : "Open latest incident"}
              </Button>
              {incidentConsoleOpen && (
                <div className="incident-console">
                  <div><span>{highlightedIncident.id}</span><strong>{highlightedIncident.resolved ? "Resolved" : "Open"}</strong></div>
                  <p>{highlightedIncident.message}</p>
                  <div className="incident-console-meta"><span>Type / {highlightedIncident.type}</span><span>Severity / {highlightedIncident.severity}</span></div>
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
