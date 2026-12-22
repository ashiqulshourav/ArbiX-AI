import type { BinanceInstrumentId, ResearchNewsEvent, ResearchWorkspaceView } from "@arbix/shared-types";
import { instrument, integer, limited, object, readResearchFile, text } from "./research-input.js";

const maximumBytes = 384 * 1024;
const maximumEvents = 1000;
const newsLifetime = 24 * 60 * 60 * 1000;
const kinds = ["announcement", "news", "statement"] as const;
const sentiments = ["positive", "negative", "neutral", "mixed"] as const;
const uncertainty = ["low", "medium", "high", "unknown"] as const;

export interface NewsSource {
  id: string;
  publisher: string;
  origin: string;
  kind: ResearchNewsEvent["kind"];
  accountPath?: string;
  speaker?: string;
  file?: string;
  feed?: string;
  topics?: { phrase: string; instruments: BinanceInstrumentId[] }[];
}

function https(input: unknown): URL {
  const url = new URL(text(input, 1000));
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".") ||
      !/[a-z]$/i.test(url.hostname) || url.hostname.endsWith(".local")) throw new Error("Require a public HTTPS publisher.");
  return url;
}

export function parseNewsSources(input: unknown): NewsSource[] {
  const seen = new Set<string>();
  return limited(input, 12, (item) => {
    const row = object(item);
    const id = text(row.id, 40);
    const origin = https(row.origin).origin;
    if (seen.has(id)) throw new Error("Duplicate news source.");
    seen.add(id);
    const kind = kinds.find((candidate) => candidate === row.kind);
    if (!kind) throw new Error("Unknown news source kind.");
    const accountPath = row.accountPath === undefined ? undefined : text(row.accountPath, 120);
    const speaker = row.speaker === undefined ? undefined : text(row.speaker, 80);
    if (kind === "statement" && (!speaker || !accountPath || !/^\/[^?#]+\/$/.test(accountPath))) {
      throw new Error("Public statements need a reviewed speaker and first-party URL prefix.");
    }
    const file = row.file === undefined ? undefined : text(row.file, 1000);
    const feed = row.feed === undefined ? undefined : https(row.feed).href;
    if (!!file === !!feed) throw new Error("Configure one local or HTTPS receipt feed per publisher.");
    const topics = row.rssTopics === undefined ? undefined : limited(row.rssTopics, 24, (topic) => {
      const match = object(topic);
      return { phrase: text(match.phrase, 80).toLowerCase(), instruments: limited(match.instruments, 16, instrument) };
    });
    if (topics && (!topics.length || !feed || new URL(feed).origin !== origin || kind === "statement")) {
      throw new Error("RSS attribution requires a first-party publisher feed and explicit instrument topics.");
    }
    return { id, publisher: text(row.publisher, 100), origin, kind, speaker, accountPath, file, feed, topics };
  });
}

function parseEvent(item: unknown, source: NewsSource, checkedAt: number): ResearchNewsEvent {
  const row = object(item);
  const url = https(row.url);
  if (url.origin !== source.origin || source.accountPath && !url.pathname.startsWith(source.accountPath) ||
      row.verified !== true || !row.verificationRef) throw new Error("Missing review or publisher provenance.");
  text(row.verificationRef, 240);
  const publishedAt = integer(row.publishedAt, 1, checkedAt);
  const observedAt = integer(row.observedAt, publishedAt, checkedAt);
  const verifiedAt = integer(row.verifiedAt, observedAt, checkedAt);
  const relevance = row.relevance === "direct" || row.relevance === "market-wide" ? row.relevance : null;
  const instruments = [...new Set(limited(row.instruments, 32, instrument))];
  if (!relevance || relevance === "direct" && !instruments.length) throw new Error("Missing scoped news relevance.");
  const sentiment = sentiments.find((value) => value === row.sentiment) ?? null;
  const confidence = sentiment === null ? "unknown" : uncertainty.find((value) => value === row.uncertainty) ?? "unknown";
  url.search = "";
  url.hash = "";
  return { id: url.href, url: url.href, title: text(row.title, 240), source: source.publisher, kind: source.kind,
    speaker: source.speaker ?? null, publishedAt, availableAt: source.feed ? checkedAt : verifiedAt,
    instruments, relevance, sentiment, uncertainty: confidence };
}

async function readFeed(url: string, request: typeof fetch, signal: AbortSignal): Promise<string> {
  const response = await request(url, { redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
  if (!response.ok || !response.body) throw new Error("Publisher receipt feed is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = "";
  try {
    for (;;) {
      const piece = await reader.read();
      if (piece.done) break;
      length += piece.value.byteLength;
      if (length > maximumBytes) throw new Error("Publisher receipt feed exceeded its byte budget.");
      body += decoder.decode(piece.value, { stream: true });
    }
    return body + decoder.decode();
  } finally { await reader.cancel(); }
}

function firstPartyRss(body: string, source: NewsSource, observedAt: number): unknown[] {
  if (!/<rss(?:\s|>)/i.test(body) || /<!DOCTYPE|<!ENTITY/i.test(body)) throw new Error("Unsupported publisher RSS format.");
  const pick = (item: string, tag: string): string | undefined => {
    const raw = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1];
    return raw?.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").replace(/&amp;/g, "&").replace(/<[^>]*>/g, "").trim();
  };
  const events: unknown[] = [];
  for (const { 1: item } of body.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = pick(item!, "title");
    const url = pick(item!, "link");
    const publishedAt = Date.parse(pick(item!, "pubDate") ?? "");
    if (!title || !url || !Number.isSafeInteger(publishedAt) || publishedAt > observedAt) continue;
    const instruments = [...new Set(source.topics!.filter((topic) => title.toLowerCase().includes(topic.phrase))
      .flatMap((topic) => topic.instruments))].slice(0, 32);
    if (instruments.length) events.push({ title, url, publishedAt, observedAt, verifiedAt: observedAt, verified: true,
      verificationRef: "First-party HTTPS RSS item", instruments, relevance: "direct" });
    if (events.length >= maximumEvents) break;
  }
  return events;
}

export class NewsEvidence {
  private readonly sources: ResearchWorkspaceView["news"]["sources"];
  private records: ResearchNewsEvent[] = [];

  constructor(private readonly configured: readonly NewsSource[], private readonly request: typeof fetch = fetch) {
    this.sources = configured.map(({ id }) => ({ id, status: "unavailable", reason: "Awaiting refresh." }));
  }

  async refresh(signal: AbortSignal, allowRemote: boolean, now = Date.now()): Promise<void> {
    const accepted = new Map<string, ResearchNewsEvent>(this.records.map((event) => [event.id, event]));
    for (const [index, source] of this.configured.entries()) {
      signal.throwIfAborted();
      try {
        if (source.feed && !allowRemote) throw new Error("Remote research reads are disabled.");
        const value = source.file ? await readResearchFile(source.file, maximumBytes) : await readFeed(source.feed!, this.request, signal);
        signal.throwIfAborted();
        const checkedAt = source.feed ? Math.max(now, Date.now()) : now;
        const data = source.topics ? { version: 1, events: firstPartyRss(String(value), source, checkedAt) }
          : object(typeof value === "string" ? JSON.parse(value) as unknown : value);
        if (data.version !== 1 || !Array.isArray(data.events) || data.events.length > maximumEvents) throw new Error("Invalid receipt feed.");
        let dropped = 0;
        for (const receipt of data.events) {
          try {
            const event = parseEvent(receipt, source, checkedAt);
            if (!accepted.has(event.id)) accepted.set(event.id, event);
          } catch { dropped++; }
        }
        this.sources[index] = { id: source.id, status: "available", reason: dropped ? `${dropped} invalid or unverified receipts ignored.` : null };
      } catch {
        signal.throwIfAborted();
        this.sources[index] = { id: source.id, status: "unavailable", reason: source.feed && !allowRemote
          ? "Remote research reads are disabled." : "Receipt source unavailable or malformed." };
      }
    }
    const dedup = new Map<string, ResearchNewsEvent>();
    for (const event of [...accepted.values()].sort((a, b) => a.availableAt - b.availableAt || a.id.localeCompare(b.id))) {
      const key = `${event.title.toLowerCase().replace(/\W/g, "")}:${Math.floor(event.publishedAt / 86_400_000)}`;
      if (!dedup.has(key)) dedup.set(key, event);
    }
    this.records = [...dedup.values()].slice(-maximumEvents);
  }

  history(): readonly ResearchNewsEvent[] { return this.records; }

  view(now: number): ResearchWorkspaceView["news"] {
    return { sources: this.sources, events: this.records.filter((event) => event.availableAt <= now &&
      now - event.publishedAt <= newsLifetime).slice(-25).reverse() };
  }
}
