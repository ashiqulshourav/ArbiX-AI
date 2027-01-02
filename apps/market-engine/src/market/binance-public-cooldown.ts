type Product = "spot" | "usdm";

const cooldowns = new WeakMap<typeof fetch, Partial<Record<Product, { until: number; status: number }>>>();

export function binancePublicCooldown(request: typeof fetch, product: Product, now = Date.now()) {
  const cooldown = cooldowns.get(request)?.[product];
  return cooldown && cooldown.until > now ? cooldown : undefined;
}

export function observeBinancePublicLimit(request: typeof fetch, product: Product, response: Response, now = Date.now()) {
  if (response.status !== 429 && response.status !== 418) return;
  const header = response.headers.get("Retry-After");
  const seconds = header && /^\d+$/.test(header) ? Number(header) : NaN;
  const dated = header ? Date.parse(header) : NaN;
  const delay = Number.isSafeInteger(seconds) ? seconds * 1_000 : Number.isFinite(dated) ? dated - now : 0;
  const until = now + Math.max(response.status === 418 ? 900_000 : 300_000, delay);
  const current = cooldowns.get(request) ?? {};
  if ((current[product]?.until ?? 0) < until) current[product] = { until, status: response.status };
  cooldowns.set(request, current);
}
