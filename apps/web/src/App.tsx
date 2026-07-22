import { AnimatePresence, motion } from "framer-motion";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { GradePage } from "./pages/GradePage";
import { LivePage } from "./pages/LivePage";
import { OpsPage } from "./pages/OpsPage";
import { ResultsPage } from "./pages/ResultsPage";

const pageMotion = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.22, ease: "easeOut" as const },
};

function RoutedPage({ children }: { children: React.ReactNode }) {
  return <motion.div {...pageMotion}>{children}</motion.div>;
}

export function App() {
  const location = useLocation();

  return (
    <AppShell>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/grade" element={<RoutedPage><GradePage /></RoutedPage>} />
          <Route path="/live" element={<RoutedPage><LivePage /></RoutedPage>} />
          <Route path="/ops" element={<RoutedPage><OpsPage /></RoutedPage>} />
          <Route path="/results" element={<RoutedPage><ResultsPage /></RoutedPage>} />
          <Route path="*" element={<Navigate to="/live" replace />} />
        </Routes>
      </AnimatePresence>
    </AppShell>
  );
}
