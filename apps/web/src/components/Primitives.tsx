import { motion } from "framer-motion";
import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "success" | "warning" | "danger" | "neutral" | "blue"; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function ProgressBar({ value, tone = "teal", label }: { value: number; tone?: "teal" | "blue" | "orange"; label?: string }) {
  return (
    <div className="progress-track" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} role="progressbar">
      <motion.div
        className={`progress-fill progress-${tone}`}
        animate={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        initial={false}
        transition={{ duration: 0.7, ease: "easeOut" }}
      />
    </div>
  );
}

export function MetricCard({ label, value, detail, tone = "default" }: { label: string; value: string; detail: string; tone?: "default" | "teal" | "orange" }) {
  return (
    <div className={`metric-card metric-${tone}`}>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      <span className="metric-detail">{detail}</span>
    </div>
  );
}
