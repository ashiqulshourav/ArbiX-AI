export const DEFAULT_API_HOST = "127.0.0.1";

export function resolveApiHost(host: string | undefined = process.env.API_HOST): string {
  if (host === undefined) return DEFAULT_API_HOST;
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("API_HOST must be set to the IPv4 or IPv6 loopback address.");
  }
  return host;
}
