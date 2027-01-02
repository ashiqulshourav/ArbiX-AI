import { OperatorTimestamp } from "../components/operator-time";
import { useId, useState } from "react";
import type { TradingSessionView } from "../../../../packages/shared-types/src/terminal";
import { postTradingSession, readPaperResources } from "../api";
import { PaperPnl } from "./PaperEvidence";

const label: Record<TradingSessionView["state"], string> = {
  STOPPED: "STOPPED", PREFLIGHT: "PREFLIGHT", RUNNING: "RUNNING", DRAINING: "DRAINING",
  SAFE_TO_EXIT: "SAFE TO EXIT", RECOVERY_REQUIRED: "RECOVERY REQUIRED", MONITORING: "MONITORING ONLY",
  MANAGING_POSITIONS: "POSITION MANAGEMENT",
};

const confirmDrain = (action: string) => window.confirm(`${action} can close paper positions at current executable prices before SL or TP. A loss is possible. Continue?`);

export function TradingSessionControl({ session: current, stale }: { session: TradingSessionView; stale: boolean }) {
  const controlHelp = useId();
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState<string>();
  const [resource, setResource] = useState<Awaited<ReturnType<typeof readPaperResources>>>();
  const [resourceIssue, setResourceIssue] = useState<string>();
  const [reading, setReading] = useState(false);
  const canStart = current.state === "STOPPED" || current.state === "SAFE_TO_EXIT";
  const canStop = current.state === "RUNNING" || current.state === "PREFLIGHT" || current.state === "MANAGING_POSITIONS";
  const research = current.research;
  const maxMinutes = Math.min(research?.maxMinutes ?? 480, current.limits?.maxMinutes ?? 480);
  const maxEntries = Math.min(research?.maxEntries ?? 1000, current.limits?.maxEntries ?? 1000);
  const sample = async () => {
    setReading(true);
    setResourceIssue(undefined);
    try { setResource(await readPaperResources()); }
    catch { setResource(undefined); setResourceIssue("Resource sample unavailable."); }
    finally { setReading(false); }
  };
  const send = async (action: Parameters<typeof postTradingSession>[0], limits?: Parameters<typeof postTradingSession>[1]) => {
    setIssue(undefined);
    setPending(true);
    try { await postTradingSession(action, limits); }
    catch (error) { setIssue(error instanceof Error ? error.message : "Session control failed."); }
    finally { setPending(false); }
  };
  return <section className="engine-control" aria-label="Paper trading session">
    <div className="engine-control__summary">
      <div className="engine-control__state"><span className="engine-control__label">{current.experimental ? "Continuous guarded research" : current.continuous ? "Continuous approved paper" : research?.integrated ? "Guarded research · Spot and Futures" : research ? "Guarded research · BTC/USDT Breakout v1" : "Paper session"}</span>
        <strong role="status">{current.marketState === "WAITING_FOR_MARKET_DATA" ? "WAITING FOR MARKET DATA" :
          current.marketState === "RECONNECTING" ? "RECONNECTING" :
          current.experimental && current.state === "RUNNING" ? "ENTRY SESSION · RUNNING" :
            current.residualAnalysis ? "RESIDUAL ANALYSIS · ENTRIES BLOCKED" : label[current.state]}</strong></div>
      <div className="engine-control__metrics">
        <span>{current.entries}{current.maxTrades === null ? "" : ` / ${current.maxTrades}`} entries</span>
        <span>{current.openPositions} open</span>
        {!!current.quarantinedPositions && <span>{current.quarantinedPositions} quarantined · included in open exposure</span>}
        {current.settled && <span>{current.settled.completed} settled · {current.settled.wins} wins · {current.settled.losses} losses · Net <PaperPnl value={current.settled.net} /> USDT</span>}
        {current.entryCutoffAt !== undefined ? <span>Entries closed <OperatorTimestamp at={current.entryCutoffAt} /></span>
          : current.endsAt !== null && <span>Entry deadline <OperatorTimestamp at={current.endsAt} /></span>}
        {current.managementEndsAt !== undefined && <span>Management deadline <OperatorTimestamp at={current.managementEndsAt} /></span>}
        {current.state === "PREFLIGHT" && <span>Waiting for synchronized market data</span>}
        {current.marketState === "RECONNECTING" && <span>New entries paused while market data reconnects. Position protection continues.</span>}
        {research && research.dustBtc !== "0" && <span>{research.dustBtc} {research.integrated ? "base units" : "BTC"} fee remainder segregated · valued at zero</span>}
        {resource && <span>{(resource.availableBytes / 1024 ** 3).toFixed(2)} GiB available of {(resource.hostTotalBytes / 1024 ** 3).toFixed(2)} GiB ·
          Engine RSS {(resource.engineRssBytes / 1024 ** 2).toFixed(1)} MiB · Host CPU {resource.cpuPercent === null ? "unavailable" : `${resource.cpuPercent.toFixed(1)}%`} · <OperatorTimestamp at={resource.observedAt} style="clock" /></span>}
        {resourceIssue && <span role="status">{resourceIssue}</span>}
      </div>
      {(issue ?? current.issue) && <span className="engine-control__error" role="alert">{issue ?? current.issue}</span>}
      <div className="engine-control__shutdown" id={controlHelp}>
        {current.entriesPaused && <div role="status">Entries paused. Position protection and the session timer continue.</div>}
        {canStop && <div><strong>Stop &amp; Drain</strong> can close open positions at current executable prices before SL or TP.</div>}
        {current.canResumeMonitoring && <div><strong>Reconnect &amp; Resume Monitoring</strong> restores protection with the existing SL/TP and keeps new entries blocked.</div>}
        {current.state === "MONITORING" && <div>{current.marketReady ? "Position data synchronized." : "Position data reconnecting."} Existing protection remains active and new entries are blocked.</div>}
        {current.state === "MANAGING_POSITIONS" && <div>New entries are closed. Existing positions continue under their protection and holding limits.</div>}
        {current.state === "DRAINING" && <div>Drain can settle open positions at current executable prices.</div>}
        <div><strong>Emergency Stop</strong> halts monitoring and retains open positions for reconciliation.</div>
        {current.canRecover && <div><strong>Reconcile and Drain</strong> can close positions at a loss. Reset requires flat, stopped ledgers.</div>}
        {current.canReset && <div><strong>Reset Recovery Latch</strong> clears the latch after settlement and leaves the session stopped.</div>}
      </div>
      {stale && <span className="engine-control__shutdown">Session status unavailable. Verify the launcher before closing.</span>}
    </div>
    <div className="engine-control__actions">
      <button type="button" className="engine-control__button" disabled={reading} onClick={() => void sample()}>Read resource usage</button>
      {canStart && <form className="engine-control__actions trading-session-limits" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const duration = fields.get("duration");
        const max = fields.get("max");
        const management = fields.get("management");
        void send("start", { durationMinutes: duration ? Number(duration) : undefined, maxTrades: max ? Number(max) : undefined,
          ...(management && { managementMinutes: Number(management) }) });
      }}>
        {current.continuous ? <label>Session duration <select name="duration" defaultValue={maxMinutes >= 30 ? "30" : ""}>
          {[30, 60, 120].filter((minutes) => minutes <= maxMinutes).map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
          <option value="">{current.limits?.maxMinutes ? `Saved cap (${current.limits.maxMinutes} min)` : "Manual Stop"}</option>
        </select></label> : <label>Session minutes <input name="duration" type="number" min={1} max={maxMinutes}
          required={Boolean(research)} defaultValue={research ? Math.min(3, maxMinutes) : undefined} placeholder={research ? undefined : current.limits?.maxMinutes?.toString() ?? "Optional"} /></label>}
        <label>Max entries <input name="max" type="number" min={1} max={maxEntries}
          required={Boolean(research)} defaultValue={research ? 1 : undefined} placeholder={research ? undefined : current.limits?.maxEntries?.toString() ?? (current.continuous ? "No fixed entry limit" : "Optional")} /></label>
        {current.continuous && current.experimental && <label>Position management minutes <input name="management" type="number" min={1} max={15} placeholder="Off" /></label>}
        <button className="engine-control__button engine-control__button--start" type="submit" disabled={stale || pending}>{research || current.experimental ? "Start Research Session" : "Start Session"}</button>
      </form>}
      {current.state === "RUNNING" && <button type="button" className="engine-control__button" aria-describedby={controlHelp}
        disabled={stale || pending} onClick={() => void send(current.entriesPaused ? "resume-entries" : "pause-entries")}>
        {current.entriesPaused ? "Resume New Entries" : "Pause New Entries"}</button>}
      {canStop && <button type="button" className="engine-control__button engine-control__button--stop"
        aria-describedby={controlHelp} disabled={pending} onClick={() => {
          if (!current.openPositions) void send("stop");
          else if (confirmDrain("Stop & Drain")) void send("stop", { confirmExit: true });
        }}>Stop &amp; Drain</button>}
      <button type="button" className="engine-control__button engine-control__button--emergency"
        aria-describedby={controlHelp} onClick={() => void send("emergency-stop")}>Emergency Stop</button>
      {current.canResumeMonitoring && <button type="button" className="engine-control__button" aria-describedby={controlHelp} disabled={stale || pending}
        onClick={() => void send("monitor")}>Reconnect &amp; Resume Monitoring</button>}
      {current.canStartResidualAnalysis && <button type="button" className="engine-control__button" aria-describedby={controlHelp}
        disabled={stale || pending} onClick={() => {
          if (window.confirm("Review below-minimum Spot inventory and continue analysis only? Exposure, protection and the recovery latch are retained. New entries stay blocked.")) {
            void send("analyze-residuals", { confirmResidualAnalysis: true });
          }
        }}>Review Residual &amp; Continue Analysis</button>}
      {current.residualAnalysis && <button type="button" className="engine-control__button" aria-describedby={controlHelp}
        disabled={pending} onClick={() => void send("stop-residual-analysis")}>Stop Residual Analysis</button>}
      {current.canAuthorizeResidualQuarantine && <button type="button" className="engine-control__button" aria-describedby={controlHelp}
        disabled={stale || pending} onClick={() => {
          if (window.confirm("Authorize unrelated Spot paper entries after reconciliation and portfolio risk checks? The retained inventory remains open and protected and still uses the portfolio limits. Futures remains stopped.")) {
            void send("quarantine-residuals", { confirmResidualQuarantine: true });
          }
        }}>Quarantine Residual &amp; Start Spot Paper</button>}
      {current.canRecover && <button type="button" className="engine-control__button" aria-describedby={controlHelp} disabled={stale || pending}
        onClick={() => { if (confirmDrain("Reconcile and Drain")) void send("recover", { confirmExit: true }); }}>Reconcile and Drain</button>}
      {current.canReset && <button type="button" className="engine-control__button" aria-describedby={controlHelp} disabled={stale || pending}
        onClick={() => void send("reset")}>Reset Recovery Latch</button>}
    </div>
  </section>;
}
