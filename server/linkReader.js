import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import { PDFParse } from "pdf-parse";

// Reads the text of a web page or PDF that a user linked to, plus up to a few linked documents that look like
// outcome documents (exam objectives, study guides, syllabi). Used to fill in a learning experience from its URL.
//
// Because the server fetches addresses that users type, every connection is checked: only public http/https
// addresses are allowed, the IP address is checked at connection time (so a hostname can't switch to an internal
// address after the check), and size, time, and redirects are limited.

const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const MAX_LINKED_DOCUMENTS = 3;
export const MAX_LINK_TEXT_CHARS = 150_000;

export class LinkReadError extends Error {}

const ipv4ToInt = (ip) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
const inRange = (ip, base, bits) => {
  const mask = bits === 0 ? 0 : 2 ** 32 - 2 ** (32 - bits);
  return (ipv4ToInt(ip) & mask) >>> 0 === (ipv4ToInt(base) & mask) >>> 0;
};

const BLOCKED_IPV4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

export const isPublicAddress = (ip) => {
  if (net.isIPv4(ip)) return !BLOCKED_IPV4.some(([base, bits]) => inRange(ip, base, bits));
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPublicAddress(mapped[1]);
    // loopback, unspecified, unique-local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    return !(lower === "::1" || lower === "::" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("ff"));
  }
  return false;
};

// Used by http(s).request: resolves the hostname and refuses to connect to anything that isn't public.
const safeLookup = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err);
    const blocked = addresses.find((a) => !isPublicAddress(a.address));
    if (blocked || !addresses.length) {
      return callback(new LinkReadError("that address isn't a public website"));
    }
    if (options?.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
};

const parseUrl = (value) => {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new LinkReadError("that isn't a valid web address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new LinkReadError("only http and https links can be read");
  }
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) && !isPublicAddress(url.hostname.replace(/^\[|\]$/g, ""))) {
    throw new LinkReadError("that address isn't a public website");
  }
  return url;
};

const requestOnce = (url) =>
  new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        timeout: TIMEOUT_MS,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; CrossWalkingTool/1.0)",
          Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            req.destroy(new LinkReadError("the linked file is too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new LinkReadError("the website took too long to respond")));
    req.on("error", reject);
    req.end();
  });

const decompress = (body, encoding = "") => {
  if (/br/.test(encoding)) return zlib.brotliDecompressSync(body);
  if (/gzip/.test(encoding)) return zlib.gunzipSync(body);
  if (/deflate/.test(encoding)) return zlib.inflateSync(body);
  return body;
};

// Downloads a URL, following up to MAX_REDIRECTS redirects and checking each one.
export const download = async (address) => {
  let url = parseUrl(address);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestOnce(url);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      url = parseUrl(new URL(res.headers.location, url).href);
      continue;
    }
    if (res.status >= 400) {
      throw new LinkReadError(`the website answered with an error (${res.status})`);
    }
    return { url, contentType: String(res.headers["content-type"] ?? ""), body: decompress(res.body, res.headers["content-encoding"]) };
  }
  throw new LinkReadError("the link redirected too many times");
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "-", mdash: "-", hellip: "..." };
const decodeEntities = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });

// Visible text of an HTML page, one block per line, without scripts, styles, navigation, headers, or footers.
export const htmlToText = (html) => {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul|\/ol|\/dd|\/dt)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
};

const LINK_KEYWORDS = /objective|study guide|exam (guide|topics|outline|blueprint)|blueprint|syllabus|course outline|competenc|learning outcome|curriculum/i;

// Links on the page that probably lead to the outcomes document, best matches first.
export const findOutcomeLinks = (html, pageUrl) => {
  const links = [];
  for (const [, href, inner] of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try {
      url = new URL(decodeEntities(href), pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    url.hash = "";
    const label = htmlToText(inner);
    const isPdf = /\.pdf($|\?)/i.test(url.pathname + url.search);
    const keyword = LINK_KEYWORDS.test(`${label} ${url.pathname}`);
    if (!keyword) continue;
    links.push({ url: url.href, label, score: isPdf ? 2 : 1 });
  }
  const seen = new Set([new URL(pageUrl).href]);
  return links
    .sort((a, b) => b.score - a.score)
    .filter((link) => !seen.has(link.url) && seen.add(link.url));
};

const pdfToText = async (buffer) => {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    return (await parser.getText()).text.trim();
  } finally {
    await parser.destroy();
  }
};

const isPdfResponse = (contentType, body) => /application\/pdf/i.test(contentType) || body.subarray(0, 5).toString() === "%PDF-";

const readOne = async (address) => {
  const { url, contentType, body } = await download(address);
  if (isPdfResponse(contentType, body)) {
    return { url: url.href, kind: "pdf", text: await pdfToText(body), html: null };
  }
  if (/text\/html|application\/xhtml|text\/plain/i.test(contentType) || !contentType) {
    const html = body.toString("utf8");
    return { url: url.href, kind: "page", text: /text\/plain/i.test(contentType) ? html.trim() : htmlToText(html), html };
  }
  throw new LinkReadError("the link isn't a web page or a PDF");
};

// Reads the page (or PDF) at `address`, then up to MAX_LINKED_DOCUMENTS linked outcome documents.
// Returns the combined text, labeled by source, and the list of addresses that were read.
export const readLink = async (address) => {
  const main = await readOne(address);
  const documents = [main];

  if (main.html) {
    for (const link of findOutcomeLinks(main.html, main.url).slice(0, MAX_LINKED_DOCUMENTS)) {
      try {
        const doc = await readOne(link.url);
        if (doc.text.length > 200) documents.push(doc);
      } catch (err) {
        console.warn(`Skipped linked document ${link.url}: ${err.message}`);
      }
    }
  }

  const text = documents
    .map((doc) => `===== Source: ${doc.url} =====\n${doc.text}`)
    .join("\n\n")
    .slice(0, MAX_LINK_TEXT_CHARS);

  return { text, sources: documents.map((doc) => ({ url: doc.url, kind: doc.kind, chars: doc.text.length })) };
};
