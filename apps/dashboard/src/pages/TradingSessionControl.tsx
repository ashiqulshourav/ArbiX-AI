import { useState } from "react";
import type { TradingSessionView } from "../../../../packages/shared-types/src/terminal";
import { postTradingSession, readPaperResources } from "../api";
import { PaperPnl } from "./PaperEvidence";

const label: Record<TradingSessionView["state"], string> = {
  STOPPED: "STOPPED", PREFLIGHT: "PREFLIGHT", RUNNING: "RUNNING", DRAINING: "DRAINING",
  SAFE_TO_EXIT: "SAFE TO EXIT", RECOVERY_REQUIRED: "RECOVERY REQUIRED",
};

export function TradingSessionControl({ session: current, stale }: { session: TradingSessionView; stale: boolean }) {
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState<string>();
  const [resource, setResource] = useState<Awaited<ReturnType<typeof readPaperResources>>>();
  const [resourceIssue, setResourceIssue] = useState<string>();
  const [reading, setReading] = useState(false);
  const canStart = current.state === "STOPPED" || current.state === "SAFE_TO_EXIT";
  const canStop = current.state === "RUNNING" || current.state === "PREFLIGHT";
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
        <strong role="status">{label[current.state]}</strong></div>
      <div className="engine-control__metrics">
        <span>{current.entries}{current.maxTrades === null ? "" : ` / ${current.maxTrades}`} entries</span>
        <span>{current.openPositions} open</span>
        {current.settled && <span>{current.settled.completed} settled · {current.settled.wins} wins · {current.settled.losses} losses · Net <PaperPnl value={current.settled.net} /> USDT</span>}
        {current.endsAt !== null && <span>Entry deadline {new Date(current.endsAt).toISOString().slice(11, 19)} UTC</span>}
        {current.state === "PREFLIGHT" && <span>Waiting for synchronized market data</span>}
        {research && research.dustBtc !== "0" && <span>{research.dustBtc} {research.integrated ? "base units" : "BTC"} fee remainder segregated · valued at zero</span>}
        {resource && <span>{(resource.availableBytes / 1024 ** 3).toFixed(2)} GiB available of {(resource.hostTotalBytes / 1024 ** 3).toFixed(2)} GiB ·
          Engine RSS {(resource.engineRssBytes / 1024 ** 2).toFixed(1)} MiB · Host CPU {resource.cpuPercent === null ? "unavailable" : `${resource.cpuPercent.toFixed(1)}%`} · {new Date(resource.observedAt).toISOString().slice(11, 19)} UTC</span>}
        {resourceIssue && <span role="status">{resourceIssue}</span>}
      </div>
      {(issue ?? current.issue) && <span className="engine-control__error" role="alert">{issue ?? current.issue}</span>}
      {stale && <span className="engine-control__shutdown">Session status unavailable. Verify the launcher before closing.</span>}
    </div>
    <div className="engine-control__actions">
      <button type="button" className="engine-control__button" disabled={reading} onClick={() => void sample()}>Read resource usage</button>
      {canStart && <form className="engine-control__actions trading-session-limits" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const duration = fields.get("duration");
        const max = fields.get("max");
        void send("start", { durationMinutes: duration ? Number(duration) : undefined, maxTrades: max ? Number(max) : undefined });
      }}>
        {current.continuous ? <label>Session duration <select name="duration" defaultValue={maxMinutes >= 30 ? "30" : ""}>
          {[30, 60, 120].filter((minutes) => minutes <= maxMinutes).map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
          <option value="">{current.limits?.maxMinutes ? `Saved cap (${current.limits.maxMinutes} min)` : "Manual Stop"}</option>
        </select></label> : <label>Session minutes <input name="duration" type="number" min={1} max={maxMinutes}
          required={Boolean(research)} defaultValue={research ? Math.min(3, maxMinutes) : undefined} placeholder={research ? undefined : current.limits?.maxMinutes?.toString() ?? "Optional"} /></label>}
        <label>Max entries <input name="max" type="number" min={1} max={maxEntries}
          required={Boolean(research)} defaultValue={research ? 1 : undefined} placeholder={research ? undefined : current.limits?.maxEntries?.toString() ?? (current.continuous ? "No fixed entry limit" : "Optional")} /></label>
        <button className="engine-control__button engine-control__button--start" type="submit" disabled={stale || pending}>{research || current.experimental ? "Start Research Session" : "Start Session"}</button>
      </form>}
      {canStop && <button type="button" className="engine-control__button engine-control__button--stop"
        onClick={() => void send("stop")}>Stop New Entries</button>}
      <button type="button" className="engine-control__button engine-control__button--emergency"
        onClick={() => void send("emergency-stop")}>Emergency Stop</button>
      {current.canRecover && <button type="button" className="engine-control__button" disabled={stale || pending}
        onClick={() => { if (window.confirm("Reopen required public market data for reduce-only reconciliation?")) void send("recover"); }}>Reconcile and Drain</button>}
      {current.canReset && <button type="button" className="engine-control__button" disabled={stale || pending}
        onClick={() => void send("reset")}>Reset Recovery Latch</button>}
    </div>
  </section>;
}
