import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DashboardShell } from "./components/shell";
import { ArbitrageScanner } from "./pages/ArbitrageScanner";
import { Markets } from "./pages/Markets";
import { OrderBooks } from "./pages/OrderBooks";
import { Overview } from "./pages/Overview";
import { PaperTrading } from "./pages/PaperTrading";
import { PaperExecutionMonitor } from "./pages/PaperExecutionMonitor";
import { RiskManagement } from "./pages/RiskManagement";
import { SystemMonitor } from "./pages/SystemMonitor";
import { TradingTerminal } from "./pages/TradingTerminal";

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="terminal/*" element={<TradingTerminal />} />
        <Route element={<DashboardShell />}>
          <Route index element={<Overview />} />
          <Route path="markets" element={<Markets />} />
          <Route path="scanner" element={<ArbitrageScanner />} />
          <Route path="order-books" element={<OrderBooks />} />
          <Route path="paper-trading" element={<PaperTrading />} />
          <Route path="paper-execution" element={<PaperExecutionMonitor />} />
          <Route path="risk" element={<RiskManagement />} />
          <Route path="system" element={<SystemMonitor />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
