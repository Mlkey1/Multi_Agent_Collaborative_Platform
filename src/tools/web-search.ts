export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  retrieved_at: string;
}

const SENSITIVE_PATTERNS = [
  /(?:api[_-]?key|secret|password|token|authorization|bearer)\s*[:=]/i,
  /\b(?:sk|pk|ghp|github_pat|xox[baprs]-|AIza|AKIA)[A-Za-z0-9_-]{8,}/,
  /\b[A-Za-z]:[\\/][^\s]+/,
  /(?:^|\s)\\\\[^\s]+/,
  /(?:^|\s)\/(?:Users|home|root|tmp|etc|var|workspace)(?:\/|\s|$)/i,
];

export function assertSafeSearchQuery(query: string): void {
  if (!query.trim()) throw new Error("search query must not be empty");
  if (query.includes("\0") || Buffer.byteLength(query, "utf8") > 512) throw new Error("search query exceeds the 512-byte limit");
  if (SENSITIVE_PATTERNS.some((pattern) => pattern.test(query))) throw new Error("search query appears to contain a secret or local path");
}

function decodeHtml(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replace(/&#(\d+);/g, (_, value: string) => String.fromCodePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/gi, (_, value: string) => String.fromCodePoint(Number.parseInt(value, 16)));
}

function visibleText(html: string): string {
  return decodeHtml(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** Bing wraps the real address in a /ck/a link. Keep only an http(s) target. */
function resultUrl(href: string): string | null {
  let link: URL;
  try { link = new URL(decodeHtml(href), "https://www.bing.com"); }
  catch { return null; }
  const wrapped = link.searchParams.get("u");
  if (wrapped?.startsWith("a1")) {
    try {
      const decoded = Buffer.from(wrapped.slice(2), "base64").toString("utf8");
      if (/^https?:\/\//i.test(decoded)) return decoded;
    } catch { /* Ignore a malformed tracking parameter. */ }
  }
  if (/^https?:\/\//i.test(link.href) && !/(^|\.)bing\.com$/i.test(link.hostname) && !/(^|\.)microsoft\.com$/i.test(link.hostname)) return link.href;
  return null;
}

function bingHost(url: URL): boolean {
  return url.protocol === "https:" && /(^|\.)bing\.com$/i.test(url.hostname);
}

async function fetchBing(endpoint: URL): Promise<Response> {
  let current = endpoint;
  for (let hop = 0; hop < 3; hop += 1) {
    const response = await fetch(current, {
      signal: AbortSignal.timeout(30_000),
      redirect: "manual",
      headers: {
        accept: "text/html",
        "accept-language": "en",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      },
    });
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get("location");
    if (!location) throw new Error("search redirect missing location");
    const next = new URL(location, current);
    if (!bingHost(next)) throw new Error("search redirect left Bing");
    await response.body?.cancel();
    current = next;
  }
  throw new Error("search redirected too many times");
}

/** Fixed public endpoint; the agent cannot supply an arbitrary destination. */
export async function webSearch(query: string): Promise<SearchResult[]> {
  assertSafeSearchQuery(query);
  const endpoint = new URL("https://www.bing.com/search");
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("setlang", "en");
  const response = await fetchBing(endpoint);
  if (!response.ok) throw new Error(`search HTTP ${response.status}`);
  if (!response.body) throw new Error("search returned no body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 1_048_576) throw new Error("search response exceeds 1 MiB");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const html = Buffer.concat(chunks).toString("utf8");
  const results: SearchResult[] = [];
  for (const block of html.split(/<li class="b_algo"/).slice(1)) {
    const href = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"/i)?.[1];
    const title = visibleText(block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "");
    const url = href ? resultUrl(href) : null;
    if (!href || !url || !title) continue;
    results.push({ title, url, snippet: visibleText(block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ""), retrieved_at: new Date().toISOString() });
    if (results.length >= 10) break;
  }
  if (!results.length) throw new Error("search returned no parseable results");
  return results;
}
