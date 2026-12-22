import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DashboardShell } from "./components/shell";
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
      <Routes>
        <Route element={<DashboardShell />}>
          <Route index element={<TradingTerminal />} />
          <Route path="terminal" element={<TradingTerminal />} />
          <Route path="positions" element={<TradingTerminal section="positions" />} />
          <Route path="terminal/positions" element={<TradingTerminal section="positions" />} />
          <Route path="markets" element={<TradingTerminal section="markets" />} />
          <Route path="spot" element={<TradingTerminal section="spot" />} />
          <Route path="futures" element={<TradingTerminal section="futures" />} />
          <Route path="strategies" element={<TradingTerminal section="strategies" />} />
          <Route path="news" element={<TradingTerminal section="news" />} />
          <Route path="backtesting" element={<TradingTerminal section="backtesting" />} />
          <Route path="performance" element={<TradingTerminal section="performance" />} />
          <Route path="risk" element={<TradingTerminal section="risk" />} />
          <Route path="settings" element={<TradingTerminal section="settings" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
  );
}
