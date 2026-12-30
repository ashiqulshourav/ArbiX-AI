import { GLOBAL_NEWS_CATEGORIES, type BinanceInstrumentId, type GlobalNewsCategory, type MarketIntelligence,
  type ResearchNewsEvent, type ResearchNewsReaction, type ResearchWorkspaceView } from "@arbix/shared-types";
import { instrument, integer, limited, object, readResearchFile, text } from "./research-input.js";
import { observeNewsReaction, reactionHorizons } from "./news-reaction.js";
import type { EngineDatabase } from "../persistence/database.js";

const maximumBytes = 384 * 1024;
const maximumEvents = 1000;
const newsLifetime = 24 * 60 * 60 * 1000;
const refreshBudget = 4;
const minimumRefreshMs = 5 * 60_000;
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
  category?: GlobalNewsCategory;
  publicationPath?: string;
  maximumFeedBytes?: number;
}

function https(input: unknown): URL {
  const url = new URL(text(input, 1000));
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".") ||
      !/[a-z]$/i.test(url.hostname) || url.hostname.endsWith(".local")) throw new Error("Require a public HTTPS publisher.");
  return url;
}

export function parseNewsSources(input: unknown): NewsSource[] {
  const seen = new Set<string>();
  return limited(input, 32, (item) => {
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
    const category = GLOBAL_NEWS_CATEGORIES.find((value) => value === row.category);
    const publicationPath = row.publicationPath === undefined ? undefined : text(row.publicationPath, 160);
    if (row.category !== undefined && !category || publicationPath && !/^\/[^?#]*\/$/.test(publicationPath) ||
        category && feed && (!topics || new URL(feed).origin !== origin)) throw new Error("Global sources require scoped first-party feeds or reviewed local receipts.");
    const maximumFeedBytes = row.maximumFeedBytes === undefined ? undefined : integer(row.maximumFeedBytes, 1024, 576 * 1024);
    if (maximumFeedBytes !== undefined && !feed) throw new Error("Feed byte limits require a publisher endpoint.");
    return { id, publisher: text(row.publisher, 100), origin, kind, speaker, accountPath, file, feed, topics, category, publicationPath, maximumFeedBytes };
  });
}

function parseEvent(item: unknown, source: NewsSource, checkedAt: number): ResearchNewsEvent {
  const row = object(item);
  const url = https(row.url);
  if (url.origin !== source.origin || source.accountPath && !url.pathname.startsWith(source.accountPath) ||
      source.publicationPath && !url.pathname.startsWith(source.publicationPath) ||
      row.verified !== true || !row.verificationRef) throw new Error("Missing review or publisher provenance.");
  const reference = text(row.verificationRef, 240);
  const publishedAt = integer(row.publishedAt, 1, checkedAt);
  const observedAt = integer(row.observedAt, publishedAt, checkedAt);
  const verifiedAt = integer(row.verifiedAt, observedAt, checkedAt);
  const relevance = row.relevance === "direct" || row.relevance === "market-wide" ? row.relevance : null;
  const instruments = [...new Set(limited(row.instruments, 32, instrument))];
  if (!relevance || relevance === "direct" && !instruments.length) throw new Error("Missing scoped news relevance.");
  const sentiment = sentiments.find((value) => value === row.sentiment) ?? null;
  const confidence = sentiment === null && !row.likelyImpact ? "unknown" : uncertainty.find((value) => value === row.uncertainty) ?? "unknown";
  url.search = "";
  url.hash = "";
  return { id: url.href, url: url.href, title: text(row.title, 240), source: source.publisher, kind: source.kind,
    speaker: source.speaker ?? null, publishedAt, availableAt: source.feed ? checkedAt : verifiedAt,
    instruments, relevance, sentiment, uncertainty: confidence,
    ...(source.category && { provenance: { category: source.category,
      authenticity: source.category === "journalism" ? "publisher-report" : source.feed ? "first-party" : "reviewed-receipt",
      confidence: source.feed ? "source-attributed" : "manually-reviewed", reference,
      likelyImpact: !source.feed && row.likelyImpact != null ? text(row.likelyImpact, 240) : null },
    reactions: [] }) };
}

interface FeedValidators { etag: string | null; modified: string | null }

class NewsFeedError extends Error {}

async function readFeed(url: string, request: typeof fetch, signal: AbortSignal, validators?: FeedValidators, byteLimit = maximumBytes) {
  const headers = new Headers({ Accept: "application/rss+xml, application/atom+xml, application/json, application/xml, text/xml" });
  if (validators?.etag) headers.set("If-None-Match", validators.etag);
  if (validators?.modified) headers.set("If-Modified-Since", validators.modified);
  const timeout = AbortSignal.timeout(5_000);
  const response = await request(url, { redirect: "error", headers, signal: AbortSignal.any([signal, timeout]) })
    .catch(() => { throw new NewsFeedError(timeout.aborted ? "Publisher request timed out." : "Publisher connection failed."); });
  if (response.status === 304 && validators) return null;
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new NewsFeedError(response.ok ? "Publisher response has no body." : `Publisher returned HTTP ${response.status}.`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = "";
  try {
    for (;;) {
      const piece = await reader.read();
      if (piece.done) break;
      length += piece.value.byteLength;
      if (length > byteLimit) throw new NewsFeedError("Publisher response exceeded its byte budget.");
      body += decoder.decode(piece.value, { stream: true });
    }
    return { body: body + decoder.decode(), validators: { etag: response.headers.get("etag"),
      modified: response.headers.get("last-modified") } };
  } catch (error) {
    if (error instanceof NewsFeedError) throw error;
    throw new NewsFeedError(timeout.aborted ? "Publisher response timed out." : "Publisher response stream failed.");
  } finally { await reader.cancel().catch(() => {}); }
}

function firstPartyFeed(body: string, source: NewsSource, observedAt: number): unknown[] {
  const atom = /<feed(?:\s|>)/i.test(body);
  if (!atom && !/<rss(?:\s|>)/i.test(body) || /<!DOCTYPE|<!ENTITY/i.test(body)) throw new Error("Unsupported publisher feed format.");
  const pick = (item: string, tag: string): string | undefined => {
    const raw = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1];
    return raw?.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").replace(/&amp;/g, "&").replace(/<[^>]*>/g, "").trim();
  };
  const events: unknown[] = [];
  const topics = source.topics!.map((topic) => ({ instruments: topic.instruments,
    words: new RegExp(`(?:^|[^a-z0-9])${topic.phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`, "i") }));
  for (const { 1: item } of body.matchAll(atom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = pick(item!, "title");
    if (!title) continue;
    const instruments = [...new Set(topics.filter((topic) => topic.words.test(title))
      .flatMap((topic) => topic.instruments))].slice(0, 32);
    if (!instruments.length) continue;
    const links = [...item!.matchAll(/<link\s+([^>]+)>/gi)].map(([, attrs]) => ({
      rel: /\brel=["']([^"']+)["']/i.exec(attrs!)?.[1], href: /\bhref=["']([^"']+)["']/i.exec(attrs!)?.[1],
    }));
    const url = atom ? links.find((link) => !link.rel || link.rel === "alternate")?.href?.replace(/&amp;/g, "&") : pick(item!, "link");
    const publishedAt = Date.parse(pick(item!, atom ? "published" : "pubDate") ?? "");
    if (!url || !Number.isSafeInteger(publishedAt) || publishedAt > observedAt) continue;
    events.push({ title, url, publishedAt, observedAt, verifiedAt: observedAt, verified: true,
      verificationRef: atom ? "HTTPS Atom publication" : "First-party HTTPS RSS item", instruments, relevance: "direct" });
    if (events.length >= maximumEvents) break;
  }
  return events;
}

export class NewsEvidence {
  private readonly sources: ResearchWorkspaceView["news"]["sources"];
  private readonly validators = new Map<string, FeedValidators>();
  private readonly reactions = new Map<string, Map<string, ResearchNewsReaction>>();
  private dirty = false;
  private cursor = 0;
  private records: ResearchNewsEvent[] = [];

  constructor(private readonly configured: readonly NewsSource[], private readonly request: typeof fetch = fetch,
    private readonly enabled: (id: string) => boolean = () => true, private readonly storage?: EngineDatabase) {
    this.sources = configured.map(({ id, category, publisher }) => ({ id, status: "unavailable", reason: "Awaiting refresh.",
      ...(category && { category, publisher }) }));
    if (!storage) return;
    storage.connection.exec("CREATE TABLE IF NOT EXISTS continuous_news (slot INTEGER PRIMARY KEY CHECK(slot=1), payload TEXT NOT NULL CHECK(json_valid(payload))) STRICT");
    const saved = storage.connection.prepare("SELECT payload FROM continuous_news WHERE slot=1 AND length(payload)<=524288").get() as
      { payload: string } | undefined;
    const loaded = saved && JSON.parse(saved.payload) as ResearchNewsEvent[];
    if (loaded && Array.isArray(loaded)) for (const event of loaded.slice(-96)) {
      const source = configured.find((item) => item.publisher === event.source);
      if (!source) continue;
      try {
        const item = parseEvent({ ...event, verified: true, observedAt: event.publishedAt, verifiedAt: event.availableAt,
          verificationRef: event.provenance?.reference ?? "Reviewed local receipt", likelyImpact: event.provenance?.likelyImpact }, source, event.availableAt);
        this.records.push(item);
        const reactions = (event.reactions ?? []).slice(0, 16).filter((reaction) => item.instruments.includes(reaction.instrumentId) &&
          reaction.sampledAt >= reaction.throughAt && reaction.throughAt >= reaction.beforeAt && reactionHorizons.includes(reaction.minutes!) &&
          [reaction.returnBps, reaction.realizedVolatilityBps, reaction.volumeChangePercent].every((value) => value == null ||
            typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value)));
        if (reactions.length) this.reactions.set(item.id, new Map(reactions.map((reaction) => [`${reaction.instrumentId}:${reaction.minutes}`, reaction])));
      } catch { /* Discard invalid persisted evidence. */ }
    }
  }

  async refresh(signal: AbortSignal, allowRemote: boolean, now = Date.now(), budget = refreshBudget): Promise<void> {
    const accepted = new Map<string, ResearchNewsEvent>(this.records.map((event) => [event.id, event]));
    let checked = 0;
    const offset = this.cursor;
    for (let i = 0; i < this.configured.length && checked < budget; i++) {
      const index = (offset + i) % this.configured.length;
      const source = this.configured[index]!;
      signal.throwIfAborted();
      if (!this.enabled(source.id)) continue;
      if (source.feed && allowRemote && now - (this.sources[index]!.checkedAt ?? -Infinity) < minimumRefreshMs) continue;
      checked++;
      this.cursor = (index + 1) % this.configured.length;
      try {
        if (source.feed && !allowRemote) throw new Error("Remote research reads are disabled.");
        const fetched = source.feed ? await readFeed(source.feed, this.request, signal, this.validators.get(source.id), source.maximumFeedBytes) : undefined;
        const value = source.file ? await readResearchFile(source.file, maximumBytes) : fetched?.body;
        signal.throwIfAborted();
        const checkedAt = source.feed ? Math.max(now, Date.now()) : now;
        if (fetched === null) {
          this.sources[index] = { ...this.sources[index]!, status: "available", checkedAt, reason: "Publisher feed unchanged (HTTP 304)." };
          continue;
        }
        const data = source.topics ? { version: 1, events: firstPartyFeed(String(value), source, checkedAt) }
          : object(typeof value === "string" ? JSON.parse(value) as unknown : value);
        if (data.version !== 1 || !Array.isArray(data.events) || data.events.length > maximumEvents) throw new Error("Invalid receipt feed.");
        let dropped = 0, added = 0;
        for (const receipt of data.events) {
          try {
            const event = parseEvent(receipt, source, checkedAt);
            if (!accepted.has(event.id)) {
              accepted.set(event.id, event);
              added++;
            }
          } catch { dropped++; }
        }
        if (fetched) this.validators.set(source.id, fetched.validators);
        this.sources[index] = { ...this.sources[index]!, status: "available", checkedAt,
          reason: `${added} new verified receipts before cross-source deduplication.${dropped ? ` ${dropped} invalid or unverified receipts ignored.` : ""}` };
      } catch (error) {
        signal.throwIfAborted();
        this.sources[index] = { ...this.sources[index]!, status: "unavailable", reason: source.feed && !allowRemote
          ? "Remote research reads are disabled." : error instanceof NewsFeedError ? error.message : "Receipt source unreadable or invalid." };
        if (allowRemote && source.feed) this.sources[index]!.checkedAt = Math.max(now, Date.now());
      }
    }
    const dedup = new Map<string, ResearchNewsEvent>();
    for (const event of [...accepted.values()].sort((a, b) => a.availableAt - b.availableAt || a.id.localeCompare(b.id))) {
      const title = event.title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      const key = `${title || event.id}:${Math.floor(event.publishedAt / 86_400_000)}:${[...event.instruments].sort().join(",")}`;
      if (!dedup.has(key)) dedup.set(key, event);
    }
    const next = [...dedup.values()].slice(-(this.storage ? 96 : maximumEvents));
    this.dirty ||= next.length !== this.records.length || next.some((event, index) => event.id !== this.records[index]?.id);
    this.records = next;
    this.flush();
  }

  flush() {
    if (!this.storage || !this.dirty) return;
    const records = this.records.map((event) => ({ ...event, reactions: [...(this.reactions.get(event.id)?.values() ?? [])] }));
    let payload = JSON.stringify(records);
    while (Buffer.byteLength(payload) > 512 * 1024 && records.length) { records.shift(); payload = JSON.stringify(records); }
    this.storage.connection.prepare("INSERT INTO continuous_news VALUES(1,?) ON CONFLICT(slot) DO UPDATE SET payload=excluded.payload").run(payload);
    this.dirty = false;
  }

  history(): readonly ResearchNewsEvent[] {
    const muted = new Set(this.configured.filter(({ id }) => !this.enabled(id)).map(({ publisher }) => publisher));
    return muted.size ? this.records.filter(({ source }) => !muted.has(source)) : this.records;
  }

  observe(detail: Pick<MarketIntelligence, "id" | "series">, now: number) {
    if (detail.series.interval !== "1m" || detail.series.source === "demo" || detail.series.source === "unavailable") return;
    for (let i = this.records.length - 1, inspected = 0; i >= 0 && inspected < 25; i--, inspected++) {
      const event = this.records[i]!;
      if (!event.provenance || !event.instruments.includes(detail.id) || now - event.publishedAt > newsLifetime) continue;
      const stored = this.reactions.get(event.id);
      const reactions = stored ?? new Map<string, ResearchNewsReaction>();
      for (const minutes of this.storage ? reactionHorizons : [5] as const) {
        const key = `${detail.id}:${minutes}`;
        if (reactions.has(key) || reactions.size >= 16) continue;
        const result = observeNewsReaction(event, detail, now, minutes);
        if (!result) continue;
        if (!stored && this.reactions.size >= 64) this.reactions.delete(this.reactions.keys().next().value!);
        reactions.set(key, result);
        this.reactions.set(event.id, reactions);
        this.dirty = true;
      }
    }
  }

  forDecision(id: BinanceInstrumentId, now: number): readonly ResearchNewsEvent[] {
    return this.history().filter((event) => event.instruments.includes(id) && event.availableAt <= now &&
      now - event.publishedAt <= newsLifetime).slice(-8).map((event) => ({ ...event,
        reactions: [...(this.reactions.get(event.id)?.values() ?? [])].filter((reaction) => reaction.instrumentId === id && reaction.sampledAt <= now) }));
  }

  view(now: number): ResearchWorkspaceView["news"] {
    return { sources: this.sources.map((item) => this.enabled(item.id) ? item : { ...item, status: "unavailable", reason: "Muted by operator policy." }),
      events: this.history().filter((event) => event.availableAt <= now &&
      now - event.publishedAt <= newsLifetime).slice(-25).reverse().map((event) => event.provenance
        ? { ...event, reactions: [...(this.reactions.get(event.id)?.values() ?? [])] } : event) };
  }
}
