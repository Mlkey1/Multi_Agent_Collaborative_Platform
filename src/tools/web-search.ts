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
    .replaceAll("&gt;", ">");
}

/** Fixed public endpoint; the agent cannot supply an arbitrary destination. */
export async function webSearch(query: string): Promise<SearchResult[]> {
  assertSafeSearchQuery(query);
  const endpoint = new URL("https://html.duckduckgo.com/html/");
  endpoint.searchParams.set("q", query);
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(30_000), redirect: "error", headers: { accept: "text/html" } });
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
  const resultPattern = /<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(resultPattern)) {
    const link = new URL(decodeHtml(match[1]), endpoint);
    const source = link.searchParams.get("uddg") ?? link.href;
    if (!/^https?:\/\//i.test(source)) continue;
    const title = decodeHtml(match[2].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    if (!title) continue;
    results.push({ title, url: source, snippet: "", retrieved_at: new Date().toISOString() });
    if (results.length >= 10) break;
  }
  if (!results.length) throw new Error("search returned no parseable results");
  return results;
}
