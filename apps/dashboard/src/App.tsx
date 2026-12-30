import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { TERMINAL_PAGE_PATHS, type TerminalSection } from "../../../packages/shared-types/src/terminal";
import { DashboardShell } from "./components/shell";
import { OperatorTimeProvider } from "./components/operator-time";
import { TradingTerminal } from "./pages/TradingTerminal";

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <DashboardRoutes />
    </BrowserRouter>
  );
}

export function DashboardRoutes() {
  return (
    <OperatorTimeProvider>
      <Routes>
        <Route element={<DashboardShell />}>
          {(Object.keys(TERMINAL_PAGE_PATHS) as TerminalSection[]).map((section) =>
            <Route key={section} path={TERMINAL_PAGE_PATHS[section]} element={<TradingTerminal section={section} />} />)}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </OperatorTimeProvider>
  );
}
