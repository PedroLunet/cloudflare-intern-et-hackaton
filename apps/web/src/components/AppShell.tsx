import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { isMockMode } from "../api";

const navigation = [
  { to: "/grade", label: "Grade", code: "GR" },
  { to: "/live", label: "Live", code: "LV" },
  { to: "/ops", label: "Operations", code: "OP" },
  { to: "/results", label: "Results", code: "RS" },
];

const contexts: Record<string, { role: string; context: string }> = {
  "/grade": { role: "Accredited grader", context: "Mathematics A / Phase 1" },
  "/live": { role: "Public view", context: "National correction progress" },
  "/ops": { role: "Ministry operations", context: "Mainland and islands" },
  "/results": { role: "Candidate portal", context: "2026 national examinations" },
};

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const current = contexts[location.pathname] ?? contexts["/live"];

  return (
    <div className="app-frame">
      <header className="topbar">
        <div className="wordmark" aria-label="National Examinations Service">
          <span className="wordmark-seal" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>
            <strong>EXAM</strong>
            <small>National Examinations Service</small>
          </span>
        </div>
        <div className="topbar-context">
          <span className="context-role">{current.role}</span>
          <span className="context-divider" />
          <span>{current.context}</span>
        </div>
        <div className="network-state">
          <span className="pulse-dot" />
          {isMockMode ? "Simulation online" : "Edge network online"}
        </div>
      </header>

      <div className="shell-body">
        <aside className="sidebar">
          <nav className="side-nav" aria-label="Main navigation">
            {navigation.map((item) => (
              <NavLink
                className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
                key={item.to}
                to={item.to}
              >
                <span className="nav-code">{item.code}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            <span className="eyebrow">Service status</span>
            <strong>All regions nominal</strong>
            <span>Last check 12 sec ago</span>
          </div>
        </aside>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
