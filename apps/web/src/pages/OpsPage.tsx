import { motion } from "framer-motion";
import { useState } from "react";
import { Badge, MetricCard, PageHeader, ProgressBar } from "../components/Primitives";

const pipeline = [
  { label: "Uploaded", value: 7_462, detail: "100%", state: "complete" },
  { label: "Processing", value: 118, detail: "1.6%", state: "active" },
  { label: "Ready", value: 7_320, detail: "98.1%", state: "complete" },
  { label: "Graded", value: 6_228, detail: "83.5%", state: "active" },
];

const schools = [
  { name: "ES Camilo Castelo Branco", region: "North", papers: 412, ready: 100, graded: 92, status: "On track" },
  { name: "ES Quinta das Flores", region: "Centre", papers: 367, ready: 99, graded: 87, status: "On track" },
  { name: "ES do Restelo", region: "Lisbon", papers: 521, ready: 100, graded: 84, status: "On track" },
  { name: "ES Manuel Teixeira Gomes", region: "Algarve", papers: 289, ready: 96, graded: 71, status: "Watch" },
  { name: "ES Antero de Quental", region: "Azores", papers: 198, ready: 98, graded: 76, status: "Watch" },
];

const incidents = [
  { time: "10:42", title: "Scan retry threshold exceeded", detail: "School 1442 / 8 pages requeued to alternate processing region", level: "warning" },
  { time: "10:31", title: "Regional backlog cleared", detail: "North correction pool returned below 5-minute target", level: "success" },
  { time: "10:08", title: "Duplicate response under review", detail: "Cross-region integrity signal routed to the examinations board", level: "neutral" },
];

export function OpsPage() {
  const [deadlineExtended, setDeadlineExtended] = useState(false);

  return (
    <div className="page ops-page">
      <PageHeader
        eyebrow="Ministry command centre"
        title="Examination operations"
        description="Ingestion, correction capacity, and incident posture across every examination centre."
        actions={
          <button className="button button-secondary" onClick={() => setDeadlineExtended(true)} disabled={deadlineExtended}>
            {deadlineExtended ? "Extension staged for approval" : "Extend correction deadline"}
          </button>
        }
      />

      {deadlineExtended && (
        <motion.div className="notice notice-success" initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }}>
          Draft extension created for 24 July, 18:00. Dual authorization is required before publication.
        </motion.div>
      )}

      <div className="ops-metrics">
        <MetricCard label="Papers received" value="7,462" detail="99.4% of expected volume" tone="teal" />
        <MetricCard label="Queue latency p95" value="1.8s" detail="Target below 5 seconds" />
        <MetricCard label="Processing retries" value="34" detail="All durable and recovering" tone="orange" />
        <MetricCard label="Service availability" value="99.997%" detail="National correction window" />
      </div>

      <section className="panel pipeline-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Digitization workflow</span>
            <h2>Paper pipeline</h2>
          </div>
          <Badge tone="success"><span className="pulse-dot" />Processing normally</Badge>
        </div>
        <div className="pipeline-flow">
          {pipeline.map((stage, index) => (
            <div className={`pipeline-stage pipeline-${stage.state}`} key={stage.label}>
              <div className="pipeline-index">0{index + 1}</div>
              <span>{stage.label}</span>
              <strong>{stage.value.toLocaleString()}</strong>
              <small>{stage.detail} of intake</small>
              {index < pipeline.length - 1 && <div className="pipeline-connector"><span /></div>}
            </div>
          ))}
        </div>
        <div className="pipeline-foot">
          <span>Upload integrity <strong>100%</strong></span>
          <span>Image enhancement <strong>99.8%</strong></span>
          <span>OCR transcript ready <strong>98.9%</strong></span>
          <span>Assignment pools <strong>healthy</strong></span>
        </div>
      </section>

      <div className="ops-grid">
        <section className="panel school-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Centre readiness</span>
              <h2>Schools and examination centres</h2>
            </div>
            <button className="text-button">Export report</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>School</th><th>Papers</th><th>Ready</th><th>Graded</th><th>Status</th></tr>
              </thead>
              <tbody>
                {schools.map((school) => (
                  <tr key={school.name}>
                    <td data-label="School"><strong>{school.name}</strong><span>{school.region}</span></td>
                    <td data-label="Papers">{school.papers}</td>
                    <td data-label="Ready">{school.ready}%</td>
                    <td data-label="Graded"><div className="table-progress"><ProgressBar value={school.graded} /><span>{school.graded}%</span></div></td>
                    <td data-label="Status"><Badge tone={school.status === "On track" ? "success" : "warning"}>{school.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="panel incident-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Operational record</span>
              <h2>Incidents</h2>
            </div>
            <Badge tone="warning">1 open</Badge>
          </div>
          <div className="incident-list">
            {incidents.map((incident) => (
              <div className="incident-row" key={incident.time}>
                <div className={`incident-line incident-${incident.level}`}><span /></div>
                <div>
                  <span className="incident-time">Today / {incident.time}</span>
                  <strong>{incident.title}</strong>
                  <p>{incident.detail}</p>
                </div>
              </div>
            ))}
          </div>
          <button className="button button-quiet button-full">Open incident console</button>
        </aside>
      </div>
    </div>
  );
}
