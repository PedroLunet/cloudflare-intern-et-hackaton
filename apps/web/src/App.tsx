import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";

const GradePage = lazy(() => import("./pages/GradePage").then((module) => ({ default: module.GradePage })));
const LivePage = lazy(() => import("./pages/LivePage").then((module) => ({ default: module.LivePage })));
const OpsPage = lazy(() => import("./pages/OpsPage").then((module) => ({ default: module.OpsPage })));
const ResultsPage = lazy(() => import("./pages/ResultsPage").then((module) => ({ default: module.ResultsPage })));

export function App() {
  return (
    <AppShell>
      <Suspense fallback={<div className="route-loader" role="status"><span className="pulse-dot" />Loading workspace...</div>}>
        <Routes>
          <Route path="/grade" element={<GradePage />} />
          <Route path="/live" element={<LivePage />} />
          <Route path="/ops" element={<OpsPage />} />
          <Route path="/results" element={<ResultsPage />} />
          <Route path="*" element={<Navigate to="/live" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
