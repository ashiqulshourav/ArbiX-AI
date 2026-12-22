const formatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
export const marketSourceLabel = { demo: "DEMO", cached: "CACHED", live: "LIVE", unavailable: "UNAVAILABLE" } as const;
export const display = (value: string | null | undefined) => value == null ? "Unavailable" : formatter.format(Number(value));
export const formatTime = (value: number | null) => value === null ? "—" : new Date(value).toISOString().slice(0, 19).replace("T", " ");
