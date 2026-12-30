import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_OPERATOR_TIME_ZONE, formatOperatorTime, reportingTimeZone, type OperatorHourFormat, type OperatorTimeStyle,
} from "../../../../packages/shared-types/src/operator-time";

type ZonePreference = typeof DEFAULT_OPERATOR_TIME_ZONE | "system" | "UTC";
type Preferences = { zone: ZonePreference; hours: OperatorHourFormat };
const defaults: Preferences = { zone: DEFAULT_OPERATOR_TIME_ZONE, hours: "12" };
const storageKey = "arbix.operator-time.v1";

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return {
      zone: value?.zone === "system" || value?.zone === "UTC" ? value.zone : defaults.zone,
      hours: value?.hours === "24" ? "24" : defaults.hours,
    };
  } catch { return defaults; }
}

function operatorClock(preferences: Preferences) {
  const timeZone = preferences.zone === "system" ?
    reportingTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC" : preferences.zone;
  return { timeZone, formatTime: (at: number | null, style?: OperatorTimeStyle) => formatOperatorTime(at, timeZone, preferences.hours, style) };
}

const OperatorTime = createContext({ preferences: defaults, ...operatorClock(defaults), update: (_next: Preferences) => {} });
export const useOperatorTime = () => useContext(OperatorTime);

export function OperatorTimeProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(readPreferences);
  const value = useMemo(() => ({
    preferences, ...operatorClock(preferences),
    update: (next: Preferences) => {
      setPreferences(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage can be disabled by the browser. */ }
    },
  }), [preferences]);
  return <OperatorTime.Provider value={value}>{children}</OperatorTime.Provider>;
}

export function OperatorTimestamp({ at, style }: { at: number | null; style?: OperatorTimeStyle }) {
  const { formatTime } = useOperatorTime();
  const label = formatTime(at, style);
  if (at === null || label === "—") return <>{label}</>;
  const utc = new Date(at).toISOString();
  return <time dateTime={utc} title={utc}>{label}</time>;
}

export function OperatorTimeSettings() {
  const { preferences, timeZone, update } = useOperatorTime();
  return <><div className="operator-policy-fields">
    <label>Timezone <select value={preferences.zone} onChange={(event) => {
      const zone = event.target.value;
      if (zone === "system" || zone === "UTC" || zone === DEFAULT_OPERATOR_TIME_ZONE) update({ ...preferences, zone });
    }}>
      <option value={DEFAULT_OPERATOR_TIME_ZONE}>Bangladesh (Asia/Dhaka)</option>
      <option value="system">System local</option>
      <option value="UTC">UTC</option>
    </select></label>
    <label>Time format <select value={preferences.hours} onChange={(event) =>
      update({ ...preferences, hours: event.target.value === "24" ? "24" : "12" })}>
      <option value="12">12-hour (AM/PM)</option><option value="24">24-hour</option>
    </select></label>
  </div><p>Reports use {timeZone}. Financial risk resets follow UTC.</p></>;
}
