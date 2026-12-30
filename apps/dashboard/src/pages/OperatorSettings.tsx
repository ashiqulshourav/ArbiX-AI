import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useState } from "react";
import type { PaperOperatorPolicy, PaperOperatorSettingsView, TradingSessionView } from "../../../../packages/shared-types/src/terminal";
import { loadOperatorSettings } from "../api";
import { ErrorState, SectionCard, StatusBadge } from "../components/ui";
import { display } from "./terminal-format";
import { BinanceAccount } from "./BinanceAccount";

const amountFields = [["spotBudget", "Spot entry budget · USDT"], ["futuresBudget", "Futures collateral budget · USDT"],
  ["monthlyLoss", "UTC monthly loss limit · USDT"], ["maxExposure", "Combined exposure limit · USDT"],
  ["maxPositionLoss", "Stressed loss limit per position · USDT"]] as const;
const numberFields = [["maxMinutes", "Session duration limit · minutes", 1, 480], ["maxEntries", "Session entry limit", 1, 1000],
  ["maxOpenPositions", "Combined open position limit (default 10)", 1, 50], ["entryCooldownSeconds", "Entry cooldown · seconds (default 5)", 1, 300],
  ["maxLeverage", "Futures leverage ceiling", 1, 125], ["maxBookAgeMs", "Maximum entry book age · ms", 250, 15000]] as const;

function policyFrom(fields: FormData): PaperOperatorPolicy {
  const text = (key: string) => String(fields.get(key) ?? "").trim();
  const amount = (key: string) => text(key) || null;
  const integer = (key: string) => text(key) ? Number(text(key)) : null;
  const list = (key: string) => text(key).split(/[\s,]+/).filter(Boolean);
  const tier = text("maxTier");
  return {
    spotBudget: amount("spotBudget"), futuresBudget: amount("futuresBudget"), monthlyLoss: amount("monthlyLoss"),
    maxExposure: amount("maxExposure"), maxPositionLoss: amount("maxPositionLoss"), maxMinutes: integer("maxMinutes"),
    maxEntries: integer("maxEntries"), maxLeverage: integer("maxLeverage"), maxBookAgeMs: integer("maxBookAgeMs"),
    maxOpenPositions: integer("maxOpenPositions"), entryCooldownSeconds: integer("entryCooldownSeconds"),
    maxTier: tier === "NORMAL" || tier === "MEDIUM" || tier === "HIGH" ? tier : null,
    spotEntries: fields.has("spotEntries"), futuresEntries: fields.has("futuresEntries"), allowOnly: fields.has("allowOnly"),
    allow: list("allow"), block: list("block"), disabledStrategies: list("disabledStrategies"),
    mutedNewsSources: fields.getAll("mutedNewsSources").map(String),
    binanceSpotAllocation: amount("binanceSpotAllocation"), binanceFuturesAllocation: amount("binanceFuturesAllocation"),
  };
}

export function OperatorSettings({ session, stale }: { session?: TradingSessionView; stale: boolean }) {
  const [value, setValue] = useState<PaperOperatorSettingsView | null>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadOperatorSettings(controller.signal).then((state) => {
      if (!controller.signal.aborted) { setValue(state); setError(undefined); }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Settings unavailable.");
    });
    return () => controller.abort();
  }, [refresh, session?.state]);
  const editable = !!value?.editable && !stale && (session?.state === "STOPPED" || session?.state === "SAFE_TO_EXIT");
  const save = async (policy: PaperOperatorPolicy) => {
    if (!value || !editable || busy) return;
    setBusy(true); setError(undefined); setNotice(undefined);
    try {
      const updated = await loadOperatorSettings(AbortSignal.timeout(5_000), { revision: value.revision, policy });
      setValue(updated);
      setNotice("Paper policy saved.");
    } catch (error) { setError(error instanceof Error ? error.message : "Paper policy could not be saved."); }
    finally { setBusy(false); }
  };
  const policy = value?.policy;
  return <>
    <div className="terminal-accounts"><BinanceAccount product="spot" slim /><BinanceAccount product="usdm" slim /></div>
    <SectionCard title="Operator controls" subtitle="Development paper policy" action={<StatusBadge tone={editable ? "teal" : "warning"}>
      {editable ? "Editable while stopped" : "Read-only"}
    </StatusBadge>}>
      <dl className="portfolio-summary">
        <div><dt>Paper Spot cash · USDT</dt><dd>{display(value?.balances.spot)}</dd></div>
        <div><dt>Paper Futures margin · USDT</dt><dd>{display(value?.balances.usdm)}</dd></div>
        <div><dt>Combined paper hard ceiling</dt><dd>{display(value?.ceiling)}{value?.ceiling && " USDT"}</dd></div>
      </dl>
      {error && <ErrorState title="Operator policy unavailable or rejected" message={error} />}
      {notice && <p role="status">{notice}</p>}
      {!value || !policy ? <p>{value === undefined && !error ? "Loading operator policy…" : "Open a stopped Development paper profile to save caps or Binance planning allocations."}</p> : <>
        {!editable && <p>{value.reason ?? "Policy changes require a fresh stopped session."}</p>}
        {value.monthly && <p role="status">{value.monthly.utcMonth} UTC · Monthly recognized loss {display(value.monthly.netLoss)} USDT · {value.monthly.tripped ? "Locked" : "Monitoring"}</p>}
        <form key={value.revision} className="operator-policy" onSubmit={(event) => {
          event.preventDefault();
          void save(policyFrom(new FormData(event.currentTarget)));
        }}>
          <fieldset disabled={!editable || busy}>
            <legend>Binance planning allocations</legend>
            <p>Refresh the matching Binance account first. Saved amounts are planning records. Paper budgets use the separate simulated ledger.</p>
            <div className="operator-policy-fields">
              <label>Binance Spot allocation · USDT<input name="binanceSpotAllocation" type="text" inputMode="decimal"
                defaultValue={policy.binanceSpotAllocation ?? ""} placeholder="Unset" maxLength={12} /></label>
              <label>Binance Futures allocation · USDT<input name="binanceFuturesAllocation" type="text" inputMode="decimal"
                defaultValue={policy.binanceFuturesAllocation ?? ""} placeholder="Unset" maxLength={12} /></label>
            </div>
          </fieldset>
          <fieldset disabled={!editable || busy}>
            <legend>Paper capital and risk</legend>
            <p>Empty caps retain launch and risk defaults. A cap may only constrain those defaults. Monthly loss includes booked net and any current net unrealized loss. The calendar and lock use UTC.</p>
            <div className="operator-policy-fields">
              {amountFields.map(([key, label]) => <label key={key}>{label}<input name={key} type="text" inputMode="decimal"
                defaultValue={policy[key] ?? ""} placeholder="Profile default" maxLength={12} /></label>)}
              {numberFields.map(([key, label, min, max]) => <label key={key}>{label}<input name={key} type="number" min={min} max={max}
                defaultValue={policy[key] ?? ""} placeholder="Profile default" /></label>)}
              <label>Maximum approved Futures risk tier<select name="maxTier" defaultValue={policy.maxTier ?? ""}>
                <option value="">Profile default</option><option>NORMAL</option><option>MEDIUM</option><option>HIGH</option>
              </select></label>
            </div>
          </fieldset>
          <fieldset disabled={!editable || busy}>
            <legend>Eligibility</legend>
            <div className="operator-policy-flags">
              <label><input type="checkbox" name="spotEntries" defaultChecked={policy.spotEntries} /> Permit new Spot paper entries</label>
              <label><input type="checkbox" name="futuresEntries" defaultChecked={policy.futuresEntries} /> Permit new Futures paper entries</label>
              <label><input type="checkbox" name="allowOnly" defaultChecked={policy.allowOnly} /> Require allowlist for new analysis and entries</label>
            </div>
            <p>Blocks take precedence. Use a base asset such as BTC, a pair such as BTCUSDT, or an exact ID such as binance:usdm:BTCUSDT. Position exits and recovery remain available.</p>
            <div className="operator-policy-fields">
              <label>Allowlist<textarea name="allow" defaultValue={policy.allow.join(", ")} /></label>
              <label>Blocklist<textarea name="block" defaultValue={policy.block.join(", ")} /></label>
              <label>Disabled strategy IDs<textarea name="disabledStrategies" defaultValue={policy.disabledStrategies.join(", ")} /></label>
            </div>
          </fieldset>
          <fieldset disabled={!editable || busy}>
            <legend>News sources</legend>
            {value.sources.length ? <div className="operator-policy-flags">{value.sources.map((source) => <label key={source.id}>
              <input type="checkbox" name="mutedNewsSources" value={source.id} defaultChecked={policy.mutedNewsSources.includes(source.id)} /> Mute {source.publisher}
            </label>)}</div> : <p>No reviewed news sources are configured for this launch.</p>}
            {policy.mutedNewsSources.filter((id) => !value.sources.some((source) => source.id === id)).map((id) =>
              <input key={id} type="hidden" name="mutedNewsSources" value={id} />)}
          </fieldset>
          <div className="terminal-intervals">
            <button className="refresh-button" type="submit" disabled={!editable || busy}>{busy ? "Saving…" : "Save paper policy"}</button>
            <button className="refresh-button" type="button" disabled={busy} onClick={() => reload((n) => n + 1)}>Reload policy</button>
          </div>
        </form>
      </>}
    </SectionCard>
    {value && <SectionCard title="Policy audit history" subtitle={`Revision ${value.revision}`}>
      {value.audit.length ? <ul className="terminal-structure-events">{value.audit.map((entry) => <li key={entry.revision}>
        <strong>Revision {entry.revision}</strong> · <OperatorTimestamp at={entry.at} /><small>{entry.changed.join(", ")}</small>
      </li>)}</ul> : <p>No saved policy changes.</p>}
    </SectionCard>}
  </>;
}
