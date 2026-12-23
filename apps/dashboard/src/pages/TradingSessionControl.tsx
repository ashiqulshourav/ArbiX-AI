import { useState } from "react";
import type { TradingSessionView } from "../../../../packages/shared-types/src/terminal";
import { postTradingSession } from "../api";

const label: Record<TradingSessionView["state"], string> = {
  STOPPED: "STOPPED", PREFLIGHT: "PREFLIGHT", RUNNING: "RUNNING", DRAINING: "DRAINING",
  SAFE_TO_EXIT: "SAFE TO EXIT", RECOVERY_REQUIRED: "RECOVERY REQUIRED",
};

export function TradingSessionControl({ session: current, stale }: { session: TradingSessionView; stale: boolean }) {
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState<string>();
  const canStart = current.state === "STOPPED" || current.state === "SAFE_TO_EXIT";
  const canStop = current.state === "RUNNING" || current.state === "PREFLIGHT";
  const research = current.research;
  const send = async (action: Parameters<typeof postTradingSession>[0], limits?: Parameters<typeof postTradingSession>[1]) => {
    setIssue(undefined);
    setPending(true);
    try { await postTradingSession(action, limits); }
    catch (error) { setIssue(error instanceof Error ? error.message : "Session control failed."); }
    finally { setPending(false); }
  };
  return <section className="engine-control" aria-label="Paper trading session">
    <div className="engine-control__summary">
      <div className="engine-control__state"><span className="engine-control__label">{research ? "Guarded research · BTC/USDT Breakout v1" : "Paper session"}</span>
        <strong role="status">{label[current.state]}</strong></div>
      <div className="engine-control__metrics">
        <span>{current.entries}{current.maxTrades === null ? "" : ` / ${current.maxTrades}`} entries</span>
        <span>{current.openPositions} open</span>
        {current.endsAt !== null && <span>Entry deadline {new Date(current.endsAt).toISOString().slice(11, 19)} UTC</span>}
        {current.state === "PREFLIGHT" && <span>Waiting for synchronized market data</span>}
        {research && research.dustBtc !== "0" && <span>{research.dustBtc} BTC fee remainder segregated · valued at zero</span>}
      </div>
      {(issue ?? current.issue) && <span className="engine-control__error" role="alert">{issue ?? current.issue}</span>}
      {stale && <span className="engine-control__shutdown">Session status unavailable. Verify the launcher before closing.</span>}
    </div>
    <div className="engine-control__actions">
      {canStart && <form className="engine-control__actions trading-session-limits" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const duration = fields.get("duration");
        const max = fields.get("max");
        void send("start", { durationMinutes: duration ? Number(duration) : undefined, maxTrades: max ? Number(max) : undefined });
      }}>
        <label>Session minutes <input name="duration" type="number" min={1} max={research?.maxMinutes ?? current.limits?.maxMinutes ?? 480}
          required={Boolean(research)} defaultValue={research ? 3 : undefined} placeholder={research ? undefined : current.limits?.maxMinutes?.toString() ?? "Optional"} /></label>
        <label>Max entries <input name="max" type="number" min={1} max={research?.maxEntries ?? current.limits?.maxEntries ?? 1000}
          required={Boolean(research)} defaultValue={research ? 1 : undefined} placeholder={research ? undefined : current.limits?.maxEntries?.toString() ?? "Optional"} /></label>
        <button className="engine-control__button engine-control__button--start" type="submit" disabled={stale || pending}>{research ? "Start Research Session" : "Start Session"}</button>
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
