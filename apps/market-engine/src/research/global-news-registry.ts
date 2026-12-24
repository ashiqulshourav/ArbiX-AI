import { isAbsolute, join } from "node:path";
import type { BinanceInstrumentId, GlobalNewsCategory } from "@arbix/shared-types";
import { limited, object, text } from "./research-input.js";

const btc: BinanceInstrumentId[] = ["binance:spot:BTCUSDT", "binance:usdm:BTCUSDT"];
const eth: BinanceInstrumentId[] = ["binance:spot:ETHUSDT", "binance:usdm:ETHUSDT"];
const sol: BinanceInstrumentId[] = ["binance:spot:SOLUSDT", "binance:usdm:SOLUSDT"];
const cryptoTopics = [{ phrase: "bitcoin", instruments: btc }, { phrase: "ethereum", instruments: eth },
  { phrase: "solana", instruments: sol }, { phrase: "digital assets", instruments: [...btc, ...eth] },
  { phrase: "stablecoin", instruments: [...btc, ...eth] }];
const macroTopics = [{ phrase: "federal funds rate", instruments: [...btc, ...eth] },
  { phrase: "fomc statement", instruments: [...btc, ...eth] },
  { phrase: "monetary policy decisions", instruments: [...btc, ...eth] }];

interface SourceDefinition {
  id: string;
  publisher: string;
  origin: string;
  category: GlobalNewsCategory;
  feed?: string;
  maximumFeedBytes?: number;
  topics?: typeof cryptoTopics;
  accountPath?: string;
  speaker?: string;
  publicationPath?: string;
}

// Feed entries use published endpoints. Other entries use the operator-reviewed local receipt inbox.
const registry: readonly SourceDefinition[] = [
  { id: "sec", publisher: "U.S. SEC", origin: "https://www.sec.gov", category: "regulatory-macro",
    feed: "/rss/news/press.xml", topics: cryptoTopics },
  { id: "federal-reserve", publisher: "Federal Reserve", origin: "https://www.federalreserve.gov", category: "regulatory-macro",
    feed: "/feeds/press_monetary.xml", topics: macroTopics },
  { id: "nvidia", publisher: "NVIDIA Newsroom", origin: "https://nvidianews.nvidia.com", category: "ai-cloud",
    feed: "/cats/press_release.xml", topics: cryptoTopics, maximumFeedBytes: 576 * 1024 },
  { id: "aws", publisher: "AWS News Blog", origin: "https://aws.amazon.com", category: "ai-cloud",
    feed: "/blogs/aws/feed/", topics: cryptoTopics },
  { id: "binance", publisher: "Binance Announcements", origin: "https://www.binance.com", category: "exchange",
    publicationPath: "/en/support/announcement/" },
  { id: "coinbase", publisher: "Coinbase", origin: "https://www.coinbase.com", category: "exchange" },
  { id: "ethereum", publisher: "Ethereum Foundation", origin: "https://blog.ethereum.org", category: "protocol",
    feed: "/feed.xml", topics: [...cryptoTopics, { phrase: "mainnet", instruments: eth }, { phrase: "protocol", instruments: eth }] },
  { id: "solana", publisher: "Solana", origin: "https://solana.com", category: "protocol" },
  { id: "apple", publisher: "Apple Newsroom", origin: "https://www.apple.com", category: "technology", publicationPath: "/newsroom/" },
  { id: "microsoft", publisher: "Microsoft News Center", origin: "https://news.microsoft.com", category: "technology" },
  { id: "alphabet", publisher: "Alphabet Investor Relations", origin: "https://abc.xyz", category: "technology", publicationPath: "/investor/" },
  { id: "meta", publisher: "Meta Newsroom", origin: "https://about.fb.com", category: "technology", publicationPath: "/news/" },
  { id: "amd", publisher: "AMD Investor Relations", origin: "https://ir.amd.com", category: "ai-cloud" },
  { id: "openai", publisher: "OpenAI", origin: "https://openai.com", category: "ai-cloud" },
  { id: "blackrock", publisher: "BlackRock", origin: "https://www.blackrock.com", category: "institution-payment" },
  { id: "visa", publisher: "Visa", origin: "https://corporate.visa.com", category: "institution-payment" },
  { id: "mastercard", publisher: "Mastercard Newsroom", origin: "https://www.mastercard.com", category: "institution-payment" },
  { id: "ecb", publisher: "European Central Bank", origin: "https://www.ecb.europa.eu", category: "regulatory-macro" },
  { id: "cftc", publisher: "U.S. CFTC", origin: "https://www.cftc.gov", category: "regulatory-macro", publicationPath: "/PressRoom/" },
  { id: "bitcoin-core", publisher: "Bitcoin Core", origin: "https://bitcoincore.org", category: "protocol", publicationPath: "/en/" },
  { id: "cisa", publisher: "CISA Advisories", origin: "https://www.cisa.gov", category: "security", publicationPath: "/news-events/" },
  { id: "openzeppelin", publisher: "OpenZeppelin", origin: "https://blog.openzeppelin.com", category: "security" },
  { id: "google-project-zero", publisher: "Google Project Zero", origin: "https://projectzero.google", category: "security" },
  { id: "reuters", publisher: "Reuters", origin: "https://www.reuters.com", category: "journalism" },
  { id: "vitalik", publisher: "Vitalik Buterin", origin: "https://x.com", category: "public-statement",
    speaker: "Vitalik Buterin", accountPath: "/VitalikButerin/status/" },
  { id: "brian-armstrong", publisher: "Brian Armstrong", origin: "https://x.com", category: "public-statement",
    speaker: "Brian Armstrong", accountPath: "/brian_armstrong/status/" },
  { id: "nadella", publisher: "Satya Nadella", origin: "https://x.com", category: "public-statement",
    speaker: "Satya Nadella", accountPath: "/satyanadella/status/" },
  { id: "balchunas", publisher: "Eric Balchunas", origin: "https://x.com", category: "public-statement",
    speaker: "Eric Balchunas", accountPath: "/EricBalchunas/status/" },
  { id: "elon-musk", publisher: "Elon Musk", origin: "https://x.com", category: "public-statement",
    speaker: "Elon Musk", accountPath: "/elonmusk/status/" },
  { id: "donald-trump", publisher: "Donald Trump", origin: "https://truthsocial.com", category: "public-statement",
    speaker: "Donald Trump", accountPath: "/@realDonaldTrump/posts/" },
];

export function globalNewsSources(input: unknown) {
  if (input === undefined) return [];
  const row = object(input);
  const selected = limited(row.sources, registry.length, (key) => {
    const source = registry.find((item) => item.id === text(key, 40));
    if (!source) throw new Error("Unknown Global Crypto & Technology Intelligence source.");
    return source;
  });
  const directory = row.receiptDirectory === undefined ? undefined : text(row.receiptDirectory, 1000);
  if (directory !== undefined && !isAbsolute(directory) || selected.some((source) => !source.feed) && !directory) {
    throw new Error("Reviewed Global News receipts need an absolute Development inbox path.");
  }
  return selected.map((source) => ({ ...source,
    kind: source.speaker ? "statement" : source.category === "journalism" ? "news" : "announcement",
    ...(source.feed ? { feed: new URL(source.feed, source.origin).href, rssTopics: source.topics }
      : { file: join(directory!, `${source.id}.json`) }) }));
}

export function defaultContinuousNews() {
  return globalNewsSources({ sources: registry.filter((source) => source.feed).map(({ id }) => id) });
}
