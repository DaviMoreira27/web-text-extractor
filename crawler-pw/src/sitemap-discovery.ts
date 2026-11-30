import { chromium, type BrowserContext } from "playwright";

const CHROME_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

async function fetchXml(
  url: string,
  context: BrowserContext,
): Promise<string | null> {
  console.log(`[fetch] navigating to ${url}`);
  const page = await context.newPage();
  try {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });

    const status = response?.status();
    console.log(`[fetch] status ${status} for ${url}`);

    if (!response?.ok()) {
      console.warn(`[fetch] non-ok response (${status}) for ${url}`);
      return null;
    }

    const content = await response.text();
    console.log(`[fetch] received ${content.length} bytes for ${url}`);

    if (content.includes("challenges.cloudflare.com")) {
      console.warn(`[fetch] cloudflare challenge not resolved for ${url}`);
      return null;
    }

    return content;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    console.warn(`[fetch] failed ${url} — ${message}`);
    return null;
  } finally {
    await page.close();
  }
}

export async function discoverAllUrls(url: URL): Promise<string[]> {
  console.log(`[crawler] starting for ${url.origin}`);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ userAgent: CHROME_UA });

  try {
    const sitemapXml = await findSitemap(url, context);
    const initialUrls = extractUrlsFromSitemap(sitemapXml);
    console.log(`[crawler] found ${initialUrls.length} entries in root sitemap`);
    const allUrls = await crawlSitemaps(initialUrls, context);
    console.log(`[crawler] total urls discovered: ${allUrls.length}`);
    return allUrls;
  } finally {
    await browser.close();
  }
}

async function findSitemap(url: URL, context: BrowserContext): Promise<string> {
  console.log(`[sitemap] searching sitemap for ${url.origin}`);
  const origin = url.origin;

  const candidates = [
    `${origin}/sitemap.xml`,
    `${origin}/sitemap_index.xml`,
    `${origin}/sitemap-index.xml`,
    `${origin}/sitemapindex.xml`,
    `${origin}/sitemap/sitemap.xml`,
    `${origin}/sitemap/index.xml`,
    `${origin}/sitemaps/sitemap.xml`,
    `${origin}/sitemaps.xml`,
    `${origin}/sitemap1.xml`,
    `${origin}/sitemap-index1.xml`,
    `${origin}/sitemap_index1.xml`,
    `${origin}/sitemap/main-sitemap.xml`,
    `${origin}/sitemap/sitemap-index.xml`,
    `${origin}/sitemap/sitemap_index.xml`,
    `${origin}/sitemap/sitemap1.xml`,
  ];

  for (const candidate of candidates) {
    const content = await fetchXml(candidate, context);
    if (content) {
      console.log(`[sitemap] found sitemap at ${candidate}`);
      return content;
    }
  }

  throw new Error("Sitemap not found");
}

async function crawlSitemaps(
  initialUrls: string[],
  context: BrowserContext,
  visited: Set<string> = new Set(),
): Promise<string[]> {
  const results = new Set<string>();

  for (const url of initialUrls) {
    if (visited.has(url)) continue;
    visited.add(url);

    if (!url.endsWith(".xml")) {
      results.add(url);
      continue;
    }

    console.log(`[crawl] fetching sitemap ${url}`);
    const xml = await fetchXml(url, context);
    if (!xml) continue;

    const locUrls = extractUrlsFromSitemap(xml);
    const pages = locUrls.filter((u) => !u.endsWith(".xml"));
    const childSitemaps = locUrls.filter((u) => u.endsWith(".xml"));

    console.log(
      `[crawl] ${url} → ${pages.length} pages, ${childSitemaps.length} nested sitemaps`,
    );

    for (const u of pages) results.add(u);

    if (childSitemaps.length > 0) {
      const nested = await crawlSitemaps(childSitemaps, context, visited);
      for (const n of nested) results.add(n);
    }
  }

  return Array.from(results);
}

export function extractUrlsFromSitemap(xmlString: string): string[] {
  if (!xmlString || typeof xmlString !== "string") return [];

  const re = /<\s*(?:\w+:)?loc\b[^>]*>([\s\S]*?)<\/\s*(?:\w+:)?loc\s*>/gi;

  const urls: string[] = [];
  let m;
  while ((m = re.exec(xmlString)) !== null) {
    let content = m[1].trim();

    if (/^<!\[CDATA\[/.test(content)) {
      content = content
        .replace(/^<!\[CDATA\[(?:\s*)/, "")
        .replace(/(?:\s*)\]\]>$/, "");
    }

    content = content.replace(/&(#?)(x?)(\w+);/g, (_, isNum, isHex, code) => {
      if (isNum) {
        return isHex
          ? String.fromCharCode(parseInt(code, 16))
          : String.fromCharCode(parseInt(code, 10));
      }
      switch (code) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default:
          return `&${code};`;
      }
    });

    if (content) urls.push(content);
  }

  return Array.from(new Set(urls));
}
