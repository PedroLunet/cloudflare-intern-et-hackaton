import type { ReactNode } from "react";
import { useAuth } from "../auth";

const ROLE_LABEL: Record<string, string> = {
  student: "Candidate portal",
  teacher: "Grading console",
  admin: "Operations",
};

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();

  return (
    <div className="app">
      <div className="util-strip">
        <div className="inner">
          <span>
            <strong>República Portuguesa</strong> · Ministério da Educação
          </span>
          <span>Júri Nacional de Exames · 2026</span>
        </div>
      </div>

      <header className="masthead">
        <div className="inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">SNE</div>
            <div className="brand-text">
              <strong>Serviço Nacional de Exames</strong>
              <span>Digital correction platform{user ? ` · ${ROLE_LABEL[user.role]}` : ""}</span>
            </div>
          </div>
          <div className="masthead-spacer" />
          {user && (
            <>
              <div className="whoami">
                <strong>{user.name}</strong>
                <span>{user.context}</span>
              </div>
              <button className="btn btn-sm" onClick={signOut}>
                Sign out
              </button>
            </>
          )}
        </div>
      </header>

      <main className="container">{children}</main>

      <footer className="sitefoot">
        <div className="inner">
          <span>Serviço Nacional de Exames · edge-native correction platform (demo)</span>
          <span>Support · Privacy · Accessibility · Service status</span>
        </div>
      </footer>
    </div>
  );
}
