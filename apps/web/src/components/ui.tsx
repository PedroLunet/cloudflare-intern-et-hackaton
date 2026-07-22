import type { ReactNode } from "react";

type Tone = "good" | "warn" | "bad" | "blue" | "grey";

export function Panel({
  title,
  sub,
  actions,
  children,
  tight,
}: {
  title?: string;
  sub?: string;
  actions?: ReactNode;
  children: ReactNode;
  tight?: boolean;
}) {
  return (
    <section className="panel">
      {(title || actions) && (
        <div className="panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions}
        </div>
      )}
      <div className={`panel-body${tight ? " tight" : ""}`}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  unit,
  foot,
  tone,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  foot?: ReactNode;
  tone?: "accent" | "good" | "blue" | "warn";
}) {
  return (
    <div className={`stat${tone ? " " + tone : ""}`}>
      <div className="label">{label}</div>
      <div className="value">
        {value}
        {unit && <small> {unit}</small>}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

export function Tag({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`tag ${tone}`}>{children}</span>;
}

export function Bar({ value, tone }: { value: number; tone?: "good" | "accent" }) {
  const w = Math.max(0, Math.min(100, value));
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.round(w)} aria-valuemin={0} aria-valuemax={100}>
      <span className={tone} style={{ width: `${w}%` }} />
    </div>
  );
}
