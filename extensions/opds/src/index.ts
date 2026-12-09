import manifest from "../manifest.json";

// why: one extension for every OPDS server (Calibre-Web, Calibre, Komga, Kavita, Stump). The catalog is the user's own, so the address is a setting,
// and credentials are only ever sent to that address: a link in a feed that points to another host is refused, never followed
const UA = `tyba-official-extensions/${manifest.version} (opds)`;
const REL_ACQ = "http://opds-spec.org/acquisition";
const REL_PSE = "http://vaemendis.net/opds-pse/stream";
const REL_IMAGE = "http://opds-spec.org/image";
const REL_THUMB = "http://opds-spec.org/image/thumbnail";
const NOT_NAV = new Set(["self", "start", "up", "next", "previous", "prev", "first", "last", "search", "alternate", "related", "http://opds-spec.org/facet", "http://opds-spec.org/shelf"]);

export interface Link { rel: string; href: string; type: string; title: string; count: number | null; templated: boolean }
export interface Entry { key: string; title: string; authors: string[]; description: string; published: string; language: string; category: string; links: Link[]; images: Link[] }
export interface Feed { title: string; url: string; entries: Entry[]; next: string | null; search: Link | null }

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

/** Markup (as escaped text or as XHTML) as plain text: line breaks kept, tags dropped. */
export function plain(raw: string): string {
  let s = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t: string) => t);
  for (let i = 0; i < 2; i++) {
    s = decode(s).replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n");
    // why: stripping once can leave a tag behind ("<scr<script>ipt>"), so strip until nothing changes, then drop any lone bracket
    for (let prev = ""; prev !== s; ) {
      prev = s;
      s = s.replace(/<[^>]*>/g, "");
    }
    s = s.replace(/[<>]/g, "");
  }
  return s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// why: QuickJS has no URL; hrefs in feeds are absolute, root-relative or relative to the feed
export function resolve(base: string, href: string): string {
  href = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)/i.exec(base);
  if (!m) return href;
  const origin = m[1] + "//" + m[2];
  if (href.startsWith("//")) return m[1] + href;
  if (href.startsWith("/")) return origin + normalize(href);
  if (href.startsWith("?")) return origin + m[3] + href;
  if (href.startsWith("#") || href === "") return base.split("#")[0];
  return origin + normalize(m[3].replace(/[^/]*$/, "") + href);
}

function normalize(path: string): string {
  const cut = path.search(/[?#]/);
  const [p, rest] = cut < 0 ? [path, ""] : [path.slice(0, cut), path.slice(cut)];
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "..") out.length > 1 && out.pop();
    else if (seg !== ".") out.push(seg);
  }
  return out.join("/") + rest;
}

export const originOf = (url: string): string | null => /^(https?:\/\/[^/?#]+)/i.exec(url)?.[1].toLowerCase() ?? null;

const attr = (tag: string, name: string): string => decode(new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')").exec(tag)?.slice(1).find((v) => v !== undefined) ?? "");
const inner = (xml: string, tag: string): string | undefined => new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">").exec(xml)?.[1];
// why: titles, ids, authors and dates are plain text; they are decoded once and never stripped of anything that looks like a tag (a title may read "<3")
const text = (xml: string, tag: string): string => decode((inner(xml, tag) ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;"))).trim();
const rich = (xml: string, tag: string): string => plain(inner(xml, tag) ?? "");

const PSE_NS = "http://vaemendis.net/opds-pse/ns";

// why: the page count is an attribute in the PSE namespace, and the prefix bound to it is the feed's choice (Komga declares "pse" on each link, others on the feed)
function pseCount(doc: string, tag: string): number {
  const prefixes = new Set([...doc.matchAll(/xmlns:([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].filter((m) => (m[2] ?? m[3]) === PSE_NS).map((m) => m[1]));
  for (const p of prefixes) {
    const n = Number(attr(tag, p + ":count"));
    if (Number.isInteger(n) && n > 0) return n;
  }
  return 0;
}

function atomLinks(xml: string, base: string, doc: string): Link[] {
  return [...xml.matchAll(/<link\s[^>]*>/g)].map((m) => {
    const count = pseCount(doc + m[0], m[0]);
    return {
      rel: attr(m[0], "rel"), href: attr(m[0], "href") ? resolve(base, attr(m[0], "href")) : "", type: attr(m[0], "type"), title: attr(m[0], "title"),
      count: Number.isInteger(count) && count > 0 ? count : null, templated: /\{[^}]*\}/.test(attr(m[0], "href")),
    };
  }).filter((l) => l.href);
}

function splitImages(links: Link[]): { links: Link[]; images: Link[] } {
  const isImg = (l: Link) => l.rel === REL_IMAGE || l.rel === REL_THUMB;
  return { links: links.filter((l) => !isImg(l)), images: links.filter(isImg) };
}

/** An OPDS 1.x Atom feed. */
export function parseAtom(xml: string, url: string): Feed {
  const entries: Entry[] = [];
  for (const m of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const body = m[1];
    const { links, images } = splitImages(atomLinks(body, url, xml));
    const content = /<content(?:\s[^>]*)?>([\s\S]*?)<\/content>/.exec(body)?.[1];
    entries.push({
      key: text(body, "id") || links[0]?.href || "",
      title: text(body, "title"),
      authors: [...body.matchAll(/<author>([\s\S]*?)<\/author>/g)].map((a) => text(a[1], "name")).filter(Boolean),
      description: content !== undefined ? plain(content) : rich(body, "summary"),
      published: text(body, "published") || text(body, "dcterms:issued") || text(body, "dc:date"),
      language: text(body, "dc:language") || text(body, "dcterms:language"),
      category: attr(/<category\s[^>]*>/.exec(body)?.[0] ?? "", "label") || attr(/<category\s[^>]*>/.exec(body)?.[0] ?? "", "term"),
      links, images,
    });
  }
  const head = xml.replace(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/g, "");
  const hl = atomLinks(head, url, xml);
  const searches = hl.filter((l) => l.rel === "search");
  return {
    title: text(head, "title"), url, entries,
    next: hl.find((l) => l.rel === "next")?.href ?? null,
    // why: a templated link in atom form needs no second request; an OpenSearch description does
    search: searches.find((l) => l.templated) ?? searches[0] ?? null,
  };
}

type J = Record<string, any>;
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const names = (v: unknown): string[] => arr(v).map((a) => (typeof a === "string" ? a : typeof a?.name === "string" ? a.name : "")).filter(Boolean);

function jsonLink(l: J, base: string): Link {
  const p = l.properties ?? {};
  const count = Number(p["http://vaemendis.net/opds-pse/count"] ?? p["pse:count"] ?? p.numberOfItems);
  return {
    rel: arr(l.rel)[0] ?? "", href: typeof l.href === "string" ? resolve(base, l.href) : "", type: l.type ?? "", title: l.title ?? "",
    count: Number.isInteger(count) && count > 0 ? count : null, templated: l.templated === true,
  };
}

/** An OPDS 2.0 feed: navigation, publications and the groups that hold them. */
export function parseJson(body: string, url: string): Feed {
  const doc: J = JSON.parse(body);
  const entries: Entry[] = [];
  const read = (c: J) => {
    for (const n of arr(c.navigation)) {
      if (typeof n?.href !== "string") continue;
      const l = jsonLink({ rel: "subsection", ...n }, url);
      entries.push({ key: l.href, title: n.title ?? "", authors: [], description: "", published: "", language: "", category: "", links: [l], images: [] });
    }
    for (const p of arr(c.publications)) {
      const md: J = p.metadata ?? {};
      const links = arr(p.links).map((l: J) => jsonLink(l, url)).filter((l) => l.href);
      const key = md.identifier ?? links.find((l) => l.rel.startsWith(REL_ACQ))?.href ?? links.find((l) => l.rel === "self")?.href ?? md.title ?? "";
      entries.push({
        key: String(key), title: md.title ?? "",
        authors: [...names(md.author), ...(names(md.author).length ? [] : names(md.contributor))],
        description: plain(String(md.description ?? "")), published: String(md.published ?? ""),
        language: String(arr(md.language)[0] ?? ""), category: String(names(md.subject)[0] ?? arr(md.subject)[0]?.name ?? ""),
        links, images: arr(p.images).map((l: J) => jsonLink(l, url)).filter((l) => l.href),
      });
    }
  };
  read(doc);
  for (const g of arr(doc.groups)) read(g);
  const links = arr(doc.links).map((l: J) => jsonLink(l, url));
  return {
    title: doc.metadata?.title ?? "", url, entries,
    next: links.find((l) => l.rel === "next")?.href ?? null,
    search: links.find((l) => l.rel === "search") ?? null,
  };
}

export function parseFeed(body: string, url: string): Feed {
  const t = body.trimStart();
  if (t.startsWith("{")) return parseJson(t, url);
  if (/<feed[\s>]/.test(t.slice(0, 4000))) return parseAtom(t, url);
  throw new Error("OPDS: the address did not answer with an OPDS catalog");
}

/** The search URL an OpenSearch description gives for atom results ("{searchTerms}" still in it). */
export function openSearchTemplate(xml: string): string | null {
  const urls = [...xml.matchAll(/<Url\s[^>]*>/gi)].map((m) => ({ template: attr(m[0], "template"), type: attr(m[0], "type") })).filter((u) => u.template);
  return (urls.find((u) => /atom\+xml/.test(u.type)) ?? urls.find((u) => /opds\+json/.test(u.type)) ?? urls[0])?.template ?? null;
}

/** Fills an OpenSearch ({searchTerms}) or RFC 6570 ({?query}) template; other placeholders go empty. */
export function expand(template: string, terms: string): string {
  const q = encodeURIComponent(terms);
  let out = template.replace(/\{\?([^}]*)\}/g, (_, names: string) => {
    const pairs = names.split(",").map((n) => n.trim()).filter(Boolean).map((n) => (/^(query|searchTerms|q)$/.test(n) ? n + "=" + q : ""));
    const kept = pairs.filter(Boolean).join("&");
    return kept ? (template.replace(/\{\?[^}]*\}/g, "").includes("?") ? "&" : "?") + kept : "";
  });
  out = out.replace(/\{([^}]*)\}/g, (_, n: string) => (/^(searchTerms|query|q)\??$/.test(n) ? q : ""));
  return out;
}

const acq = (l: Link) => l.rel.startsWith(REL_ACQ);
const epubLink = (e: Entry): Link | undefined => e.links.find((l) => acq(l) && (/epub/i.test(l.type) || /\.epub(?:[?#]|$)/i.test(l.href)));
const pseLink = (e: Entry): Link | undefined => e.links.find((l) => l.rel === REL_PSE && l.count !== null);
const navLink = (e: Entry): Link | undefined =>
  e.links.find((l) => !l.templated && !acq(l) && l.rel !== REL_PSE && !NOT_NAV.has(l.rel) && /atom\+xml|opds\+json|opds-catalog/.test(l.type) && !/type=entry/.test(l.type));

/** What an entry is: an EPUB book, a comic read page by page (OPDS-PSE) or a link into another feed; anything else (a PDF, a CBZ download) is not offered. */
export function kindOf(e: Entry): "book" | "comic" | "nav" | null {
  return epubLink(e) ? "book" : pseLink(e) ? "comic" : navLink(e) ? "nav" : null;
}

/** An OPDS-PSE template filled for one page (zero-based, as the specification says); a width placeholder is dropped. */
export function pageUrl(template: string, n: number): string {
  return template.replace(/\?[^?&=#]+=\{maxWidth\}&/g, "?").replace(/[?&][^?&=#]+=\{maxWidth\}/g, "").replace("{pageNumber}", String(n)).replace(/\{[^}]*\}/g, "");
}

interface Config { catalog: string; origin: string; username: string; password: string }

function config(): Config {
  const catalog = settings.get("server")?.trim();
  if (!catalog) throw new Error("OPDS: set the catalog address in this extension's settings");
  const origin = /^https?:\/\/[^/?#]/i.test(catalog) ? originOf(catalog) : null;
  if (!origin) throw new Error("OPDS: the catalog address must start with http:// or https://");
  return { catalog, origin, username: settings.get("username")?.trim() ?? "", password: settings.get("password") ?? "" };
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

// why: HTTP Basic only when a user name is set (Kavita carries its key in the address); the header goes to the catalog's own host and nowhere else
function headers(c: Config, accept?: string): Record<string, string> {
  const h: Record<string, string> = { "user-agent": UA };
  if (accept) h.accept = accept;
  if (c.username) h.authorization = "Basic " + base64(c.username + ":" + c.password);
  return h;
}

function own(c: Config, url: string): string {
  if (originOf(url) !== c.origin) throw new Error("OPDS: a link to " + (originOf(url) ?? "another address") + " is not on the catalog's server; it was not requested");
  return url;
}

async function fetchBody(c: Config, url: string, accept: string): Promise<string> {
  const r = await http.get(own(c, url), { headers: headers(c, accept) });
  if (r.status === 401 || r.status === 403) throw new Error("OPDS: the server refused the user name or password");
  if (r.status === 404) throw new Error("OPDS: not found on the server");
  if (r.status !== 200) throw new Error("OPDS: HTTP " + r.status);
  return r.body;
}

const ACCEPT_FEED = "application/atom+xml, application/opds+json;q=0.9, application/xml;q=0.8, */*;q=0.5";

async function load(c: Config, url: string): Promise<Feed> {
  return parseFeed(await fetchBody(c, url, ACCEPT_FEED), url);
}

// why: kept per catalog address, so changing the setting in a running session does not search the old server's template
let searchCache: { catalog: string; template: string } | null = null;
async function searchUrl(c: Config, terms: string): Promise<string> {
  if (searchCache?.catalog !== c.catalog) {
    const link = (await load(c, c.catalog)).search;
    if (!link) throw new Error("OPDS: this catalog offers no search");
    const template = link.templated || !/opensearchdescription/.test(link.type) ? link.href : openSearchTemplate(await fetchBody(c, link.href, "application/opensearchdescription+xml, */*")) ?? "";
    if (!template) throw new Error("OPDS: this catalog offers no search");
    searchCache = { catalog: c.catalog, template };
  }
  return own(c, resolve(c.catalog, expand(searchCache!.template, terms)));
}

// why: the id of a book is the feed it was listed in plus the entry's own id, because a feed entry has no address of its own that every server serves; "#" never occurs in a feed address
const idOf = (feed: string, key: string) => feed.split("#")[0] + "#" + key;
function splitId(id: string): { feed: string; key: string } {
  const i = id.indexOf("#");
  if (i < 1) throw new Error("OPDS: bad item id");
  return { feed: id.slice(0, i), key: id.slice(i + 1) };
}

const creator = (name: string | undefined): CreatorRef | null => (name ? { id: name, name } : null);

function bookItem(feed: Feed, e: Entry, kind: "book" | "comic"): Item {
  const published = Date.parse(e.published);
  const thumb = e.images.find((l) => l.rel === REL_THUMB) ?? e.images[0];
  return {
    id: idOf(feed.url, e.key), type: kind, title: e.title, url: feed.url,
    thumbnail: thumb?.href ?? null, creator: creator(e.authors[0]),
    publishedAtMillis: Number.isFinite(published) ? published : null,
    language: e.language || null,
  };
}

function cardItem(e: Entry, nav: Link, type: "book" | "comic"): Item {
  return { id: nav.href.split("#")[0], type, kind: "series", title: e.title || nav.title, url: nav.href, thumbnail: e.images[0]?.href ?? null };
}

/** A feed as a page of items: books and comics as items, links into other feeds as series cards. */
export function listing(feed: Feed, entry?: { seriesId: string; seriesTitle: string; sectionId: string }): Page<Item> {
  const items: Item[] = [];
  // why: a series list has no hint of what its series hold, so a card is a comic when the feed it sits in holds comics and no books (a series of Komga's "Latest" feed, a library's issue list), else a book
  const kinds = feed.entries.map(kindOf);
  const cardType = kinds.includes("comic") && !kinds.includes("book") ? "comic" : "book";
  for (const e of feed.entries) {
    const kind = kindOf(e);
    if (kind === "nav") items.push(cardItem(e, navLink(e)!, cardType));
    else if (kind) {
      const it = bookItem(feed, e, kind);
      if (entry) it.entry = { seriesId: entry.seriesId, seriesTitle: entry.seriesTitle, sectionId: entry.sectionId };
      items.push(it);
    }
  }
  return { items, nextCursor: feed.next };
}

async function entryOf(c: Config, id: string): Promise<{ feed: Feed; entry: Entry; kind: "book" | "comic" }> {
  const { feed: url, key } = splitId(id);
  const feed = await load(c, url);
  const entry = feed.entries.find((e) => e.key === key);
  const kind = entry && kindOf(entry);
  if (!entry || (kind !== "book" && kind !== "comic")) throw new Error("OPDS: this entry is no longer in its feed");
  return { feed, entry, kind };
}

const extension: Extension = {
  async feeds() {
    const c = config();
    const root = await load(c, c.catalog);
    const sections: FeedSection[] = [];
    if (root.entries.some((e) => kindOf(e) === "book" || kindOf(e) === "comic")) sections.push({ id: c.catalog, title: root.title || "Catalog" });
    for (const e of root.entries) {
      const nav = kindOf(e) === "nav" ? navLink(e) : undefined;
      if (nav && e.title) sections.push({ id: nav.href, title: e.title });
    }
    return sections;
  },
  async feed(cursor, section) {
    const c = config();
    return listing(await load(c, cursor ?? section ?? c.catalog));
  },
  async search(query, cursor) {
    const c = config();
    return listing(await load(c, cursor ?? (await searchUrl(c, query.trim()))));
  },
  async detail(id) {
    const { feed, entry, kind } = await entryOf(config(), id);
    return { item: bookItem(feed, entry, kind), description: entry.description || null, views: null, category: entry.category || null };
  },
  async series(id) {
    const c = config();
    const feed = await load(c, id);
    const sections: Section[] = [];
    const books = feed.entries.filter((e) => ["book", "comic"].includes(kindOf(e) ?? ""));
    if (books.length) sections.push({ id, title: feed.title || "Books", entryCount: feed.next ? null : books.length });
    for (const e of feed.entries) {
      const nav = kindOf(e) === "nav" ? navLink(e) : undefined;
      if (nav) sections.push({ id: nav.href, title: e.title || nav.title });
    }
    const comics = books.some((e) => kindOf(e) === "comic") && !books.some((e) => kindOf(e) === "book");
    return {
      id, title: feed.title, url: id, poster: null, type: comics ? "comic" : "book", sections,
      entryLabel: comics ? "issue" : null,
    };
  },
  async section(seriesId, sectionId, cursor) {
    const c = config();
    const feed = await load(c, cursor ?? sectionId);
    return listing(feed, { seriesId, seriesTitle: feed.title, sectionId });
  },
  // why: the EPUB link is requested with the same credentials as the feeds, and only when it is on the catalog's own server
  async book(id) {
    const c = config();
    const { entry, kind } = await entryOf(c, id);
    const link = kind === "book" ? epubLink(entry) : undefined;
    if (!link) throw new Error("OPDS: this entry has no EPUB");
    return { epub: own(c, link.href), headers: headers(c) };
  },
  async pages(id) {
    const c = config();
    const { entry } = await entryOf(c, id);
    const link = pseLink(entry);
    if (!link) throw new Error("OPDS: this server does not stream this entry page by page (no OPDS-PSE link)");
    const images: PageImage[] = [];
    for (let n = 0; n < link.count!; n++) images.push({ url: own(c, pageUrl(link.href, n)) });
    return { images, headers: headers(c) };
  },
};

globalThis.extension = extension;
