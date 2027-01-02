// Fixed slot order is part of the immutable cohort identity.
const slots = ["breakout", "mean-reversion", "smc", "momentum", "trend-following"];
const names = { s: "Structural", a: "ATR", i: "ATR-Signal", t: "ATR-Trail" } as const;
export type ExitModel = typeof names[keyof typeof names];

export function exitModel(code: string | undefined, strategy: string): ExitModel | undefined {
  if (!code) return;
  const index = slots.indexOf(strategy.replace(/^research:/,"").split("@")[0]!);
  if (!/^[sait]{5}$/.test(code) || index < 0) throw new Error("Invalid experimental exit assignment.");
  return names[code[index] as keyof typeof names];
}

export function exitSummary(code?:string) {
  if (!code) return undefined;
  const models=slots.map(strategy=>exitModel(code,strategy));
  return new Set(models).size===1 ? models[0] : slots.map((strategy,i)=>strategy+" = "+models[i]).join(" / ");
}

export function exitAssignment(profile: string) {
  return /^experimental-paper-(?:0\.75|1\.0|1\.25)-([sait]{5})$/.exec(profile)?.[1];
}
