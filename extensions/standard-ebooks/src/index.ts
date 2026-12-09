import manifest from "../manifest.json";

// why: only three kinds of URL are ever requested: the Atom feed, the OPDS catalog (login required, the one Standard Ebooks offers feed readers)
// and EPUB links exactly as the feeds give them; the site's robots.txt has a honeypot that bans crawlers following anything else
const SITE = "https://standardebooks.org";
const UA = `tyba-official-extensions/${manifest.version} (standard-ebooks)`;
const NEW = SITE + "/feeds/atom/new-releases";
const OPDS = SITE + "/feeds/opds/all";
const PER_PAGE = 48;

export interface Link { rel: string; href: string; type: string; title: string }
export interface Entry {
  id: string; title: string; authors: string[]; published: string; summary: string; content: string;
  categories: { scheme: string; term: string }[]; thumbnail: string; links: Link[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const attr = (tag: string, name: string): string => decode(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)?.slice(1).find((v) => v !== undefined) ?? "");
const texts = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => decode(m[1].replace(/<[^>]*>/g, "").trim()));
const links = (xml: string): Link[] =>
  [...xml.matchAll(/<link\s[^>]*>/g)].map((m) => ({ rel: attr(m[0], "rel"), href: attr(m[0], "href"), type: attr(m[0], "type"), title: attr(m[0], "title") }));

/** An Atom feed as Standard Ebooks writes it, the open New Releases one or an OPDS page: its entries. */
export function parseFeed(xml: string): Entry[] {
  const entries: Entry[] = [];
  for (const m of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const body = m[1];
    const ls = links(body);
    const thumb = /<media:thumbnail\s[^>]*>/.exec(body);
    entries.push({
      id: texts(body, "id")[0] ?? "",
      title: texts(body, "title")[0] ?? "",
      authors: [...body.matchAll(/<author>([\s\S]*?)<\/author>/g)].map((a) => texts(a[1], "name")[0] ?? "").filter(Boolean),
      published: texts(body, "published")[0] ?? "",
      summary: texts(body, "summary")[0] ?? "",
      content: /<content(?:\s[^>]*)?>([\s\S]*?)<\/content>/.exec(body)?.[1] ?? "",
      categories: [...body.matchAll(/<category\s[^>]*>/g)].map((c) => ({ scheme: attr(c[0], "scheme"), term: attr(c[0], "term") })),
      thumbnail: (thumb ? attr(thumb[0], "url") : "") || ls.find((l) => l.rel === "http://opds-spec.org/image/thumbnail")?.href || "",
      links: ls,
    });
  }
  return entries;
}

const PREFIX = SITE + "/ebooks/";
const ID = /^[a-z0-9-]+(?:\/[a-z0-9-]+){1,4}$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`Standard Ebooks: bad book id ${id}`);
  return id;
}

/** The item id of a feed entry (its path after /ebooks/), or null when the entry is not a book. */
export function idOf(entryId: string): string | null {
  if (!entryId.startsWith(PREFIX)) return null;
  const id = entryId.slice(PREFIX.length);
  return ID.test(id) ? id : null;
}

// why: the author has no page of its own here (no creator capability), so the id is the name and the host shows it unlinked
const creator = (name: string | undefined): CreatorRef | null => (name ? { id: name, name } : null);

function item(id: string, e: Entry): Item {
  const published = Date.parse(e.published);
  return {
    id,
    type: "book",
    title: e.title,
    url: e.id,
    thumbnail: e.thumbnail || null,
    creator: creator(e.authors[0]),
    publishedAtMillis: Number.isFinite(published) ? published : null,
    language: "en",
  };
}

/** The books of a feed page; entries that are not books are skipped. */
export function listing(entries: Entry[], nextCursor: string | null): Page<Item> {
  const items: Item[] = [];
  for (const e of entries) {
    const id = idOf(e.id);
    if (id) items.push(item(id, e));
  }
  return { items, nextCursor };
}

/** An entry's content (entity-escaped HTML) as plain paragraphs joined by a blank line. */
export function paragraphs(content: string): string {
  const html = decode(content);
  return [...html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)]
    .map((m) => decode(m[1].replace(/<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, "")).replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** A book's record from its feed entry. */
export function record(id: string, e: Entry): Detail {
  const subject = e.categories.find((c) => c.scheme === SITE + "/vocab/subjects") ?? e.categories[0];
  return { item: item(id, e), description: paragraphs(e.content) || e.summary || null, views: null, category: subject?.term ?? null };
}

/** The EPUB to read: the recommended compatible one, else any epub that is not the advanced or Kobo build; the href is used as given. */
export function epubOf(e: Entry): string | null {
  const epubs = e.links.filter((l) => l.type === "application/epub+zip" && l.href);
  const pick = epubs.find((l) => l.title === "Recommended compatible epub") ?? epubs.find((l) => !l.href.includes("_advanced.") && !l.href.includes(".kepub."));
  return pick?.href ?? null;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// why: QuickJS has no btoa
/** UTF-8 then base64. */
export function base64(s: string): string {
  const bytes: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : BASE64[c & 63];
  }
  return out;
}

function email(): string | null {
  try {
    return settings.get("patronEmail")?.trim() || null;
  } catch {
    return null;
  }
}

// why: the email only ever goes in the header of a request to the OPDS catalog, and never into an error message
async function get(url: string, auth: string | null): Promise<Entry[]> {
  const headers: Record<string, string> = { "user-agent": UA, accept: "application/atom+xml" };
  if (auth !== null && url.startsWith(OPDS + "?")) headers.authorization = "Basic " + base64(auth + ":");
  const r = await http.get(url, { headers });
  if (r.status === 401) throw new Error("Standard Ebooks did not accept the Patrons Circle email");
  if (r.status === 404) throw new Error("Standard Ebooks: not found");
  if (r.status === 429 || r.status === 503) throw new Error("Standard Ebooks is busy; try again later");
  if (r.status !== 200) throw new Error(`Standard Ebooks: HTTP ${r.status}`);
  return parseFeed(r.body);
}

function page(cursor: string | null): number {
  if (cursor === null) return 1;
  if (!/^\d{1,4}$/.test(cursor)) throw new Error("Standard Ebooks: bad page cursor");
  return Number(cursor);
}

async function catalog(query: string, p: number, mail: string): Promise<Page<Item>> {
  const entries = await get(`${OPDS}?query=${encodeURIComponent(query)}&per-page=${PER_PAGE}&page=${p}`, mail);
  return listing(entries, entries.length === PER_PAGE ? String(p + 1) : null);
}

async function findEntry(id: string): Promise<Entry> {
  const want = PREFIX + id;
  const fresh = (await get(NEW, null)).find((e) => e.id === want);
  if (fresh) return fresh;
  const mail = email();
  if (mail) {
    const found = (await get(`${OPDS}?query=${encodeURIComponent(id.split("/").pop()!.replace(/-/g, " "))}&per-page=${PER_PAGE}&page=1`, mail)).find((e) => e.id === want);
    if (found) return found;
  }
  throw new Error("Standard Ebooks: this book is not in the New Releases feed; a Patrons Circle email opens the rest of the catalog");
}

/** A standardebooks.org book page or one of its download or text links; nothing is requested. */
export function linkedBook(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?standardebooks\.org\/ebooks\/(.+)$/i.exec(url.trim());
  if (!m) return null;
  const segs = m[1].split(/[?#]/)[0].split("/");
  const cut = segs.findIndex((s) => ["downloads", "text", "images", "dist"].includes(s));
  const id = (cut < 0 ? segs : segs.slice(0, cut)).join("/");
  return ID.test(id) ? id : null;
}

const extension: Extension = {
  async feeds() {
    const all = [{ id: "new", title: "New releases" }];
    return email() ? [...all, { id: "all", title: "All ebooks" }] : all;
  },
  async feed(cursor, section) {
    if ((section ?? "new") !== "all") return listing(await get(NEW, null), null);
    const mail = email();
    if (!mail) throw new Error("Standard Ebooks: the full catalog needs a Patrons Circle email");
    return catalog("", page(cursor), mail);
  },
  async search(query, cursor) {
    const mail = email();
    if (!mail) throw new Error("Searching Standard Ebooks needs a Patrons Circle email (extension settings)");
    return catalog(query.trim(), page(cursor), mail);
  },
  async detail(id) {
    return record(checkId(id), await findEntry(id));
  },
  // why: the EPUB download is open, so no authorization goes with it
  async book(id) {
    const epub = epubOf(await findEntry(checkId(id)));
    if (!epub) throw new Error("Standard Ebooks: this book has no EPUB");
    return { epub, headers: { "user-agent": UA } };
  },
  async resolveUrl(url) {
    const id = linkedBook(url);
    return id ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
