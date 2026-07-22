import { ChartLineUpIcon, CheckCircleIcon, GraduationCapIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { isMockMode } from "../api";

const navigation = [
  { to: "/grade", label: "Correction", icon: CheckCircleIcon },
  { to: "/live", label: "Progress", icon: ChartLineUpIcon },
  { to: "/ops", label: "Operations", icon: ShieldCheckIcon },
  { to: "/results", label: "Results", icon: GraduationCapIcon },
];

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-frame">
      <header className="app-header">
        <div className="header-inner">
          <NavLink className="brand" to="/live" aria-label="National Examinations home">
            <span className="brand-mark" aria-hidden="true">NE</span>
            <span className="brand-copy">
              <strong>National Examinations</strong>
              <small>2026 correction cycle</small>
            </span>
          </NavLink>

          <nav className="main-nav" aria-label="Main navigation">
            {navigation.map((item) => (
              <NavLink
                className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}
                key={item.to}
                to={item.to}
              >
                <item.icon aria-hidden="true" size={17} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <span className="environment-chip">
            <span aria-hidden="true" />
            {isMockMode ? "Demo data" : "Live system"}
          </span>
        </div>
      </header>
      <main className="main-content">{children}</main>
    </div>
  );
}
