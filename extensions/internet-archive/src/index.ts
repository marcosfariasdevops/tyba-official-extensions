import manifest from "../manifest.json";

// why: the scrape API pages with a cursor and filters server side; /metadata gives the file list that the scrape fields do not
const SITE = "https://archive.org";
const SCRAPE = SITE + "/services/search/v1/scrape";
const UA = `tyba-official-extensions/${manifest.version} (internet-archive)`;
const FIELDS = "identifier,title,creator,date,language,licenseurl,possible-copyright-status,collection";
// why: the scrape API refuses count below 100 ("min count=100", checked 2026-11-30)
const COUNT = 100;
// why: uploaders set licenseurl themselves and it is not trusted, so only IA's own copyright status or the curated americana collection count as open
const OPEN =
  "mediatype:texts AND format:EPUB AND NOT access-restricted-item:true AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary) AND (possible-copyright-status:NOT_IN_COPYRIGHT OR collection:americana)";
const LENDING = ["inlibrary", "printdisabled", "lendinglibrary"];

/** BCP 47 primary subtag -> [MARC code, English name], the two spellings uploaders use in the free-text language field. */
const LANGS: Record<string, [string, string]> = {
  en: ["eng", "English"], fr: ["fre", "French"], de: ["ger", "German"], es: ["spa", "Spanish"], pt: ["por", "Portuguese"],
  it: ["ita", "Italian"], nl: ["dut", "Dutch"], la: ["lat", "Latin"], ru: ["rus", "Russian"], zh: ["chi", "Chinese"],
  ja: ["jpn", "Japanese"], ko: ["kor", "Korean"], ar: ["ara", "Arabic"], el: ["gre", "Greek"], pl: ["pol", "Polish"],
  sv: ["swe", "Swedish"], da: ["dan", "Danish"], nb: ["nor", "Norwegian"], nn: ["nor", "Norwegian"], no: ["nor", "Norwegian"],
  fi: ["fin", "Finnish"], cs: ["cze", "Czech"], hu: ["hun", "Hungarian"], tr: ["tur", "Turkish"], he: ["heb", "Hebrew"],
  hi: ["hin", "Hindi"], ca: ["cat", "Catalan"], ro: ["rum", "Romanian"], uk: ["ukr", "Ukrainian"],
};

/** The scrape clause for the user's reading languages: "" when none is known (no filter). */
export function langClause(): string {
  const tags = typeof readingLanguages === "undefined" || !Array.isArray(readingLanguages) ? [] : readingLanguages;
  const terms: string[] = [];
  for (const tag of tags) {
    const l = LANGS[String(tag).toLowerCase().split("-")[0]];
    if (!l) continue;
    for (const t of l) if (!terms.includes(t)) terms.push(t);
  }
  return terms.length ? ` AND language:(${terms.join(" OR ")})` : "";
}

/** The BCP 47 tag of an IA language value (a MARC code or an English name, any case); null when unknown. */
export function bcp47Of(value: string | undefined | null): string | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  for (const [tag, [code, name]] of Object.entries(LANGS)) if (code === v || name.toLowerCase() === v) return tag === "nn" || tag === "no" ? "nb" : tag;
  return null;
}

type Raw = Record<string, unknown>;
const list = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => String(x));
const first = (v: unknown): string | undefined => list(v)[0];

/** Whether an item may be shown: IA marks it out of copyright (or it is in americana), and it is no lending or restricted item. Works on a scrape doc or a metadata object. */
export function isOpen(m: Raw, metadata = false): boolean {
  if (metadata && first(m.mediatype) !== "texts") return false;
  if (first(m["access-restricted-item"]) === "true") return false;
  const collections = list(m.collection);
  if (collections.some((c) => LENDING.includes(c))) return false;
  return first(m["possible-copyright-status"]) === "NOT_IN_COPYRIGHT" || collections.includes("americana");
}

/** "Carroll, Lewis, 1832-1898" reads as "Lewis Carroll"; a trailing life-date range is dropped first. */
export function prettyName(name: string): string {
  const n = name.trim().replace(/,\s*(?:ca\.\s*)?\d{3,4}\??\s*-\s*(?:\d{3,4})?\??\s*$/, "");
  const m = /^([^,]+),\s*([^,]+)$/.exec(n);
  return m ? `${m[2]} ${m[1]}` : n;
}

const enc = encodeURIComponent;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const CURSOR = /^[A-Za-z0-9+/=_-]{8,1024}$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`Internet Archive: bad item id ${id}`);
  return id;
}

/** Strips characters the scrape query language treats as syntax; throws on an empty result. */
export function sanitize(query: string): string {
  const q = query.replace(/[()[\]{}:^~*?\\/!"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200).trim();
  if (!q) throw new Error("Internet Archive: empty search");
  return q;
}

/** The scrape URL for an optional user query, an optional sort and an optional cursor. */
export function scrapeUrl(q: string | null, sort: string | null, cursor: string | null): string {
  const query = OPEN + langClause() + (q ? ` AND (${q})` : "");
  return `${SCRAPE}?q=${enc(query)}&fields=${FIELDS}&count=${COUNT}` + (sort ? `&sorts=${enc(sort)}` : "") + (cursor ? `&cursor=${enc(cursor)}` : "");
}

function checkCursor(cursor: string | null): string | null {
  if (cursor === null) return null;
  if (!CURSOR.test(cursor)) throw new Error("Internet Archive: bad page cursor");
  return cursor;
}

const year = (date: unknown): number | null => {
  const y = /\d{4}/.exec(first(date) ?? "")?.[0];
  return y ? Date.UTC(Number(y), 0, 1) : null;
};

function toItem(id: string, m: Raw): Item {
  const name = first(m.creator);
  return {
    id,
    type: "book",
    title: first(m.title) ?? id,
    url: `${SITE}/details/${id}`,
    thumbnail: `${SITE}/services/img/${id}`,
    // why: the author has no page of its own here (no creator capability), so the id is the name
    creator: name ? { id: prettyName(name), name: prettyName(name) } : null,
    publishedAtMillis: year(m.date),
    language: bcp47Of(first(m.language)),
  };
}

/** A scrape response as a page: the open items only (so a page may hold fewer than 100) and IA's own cursor. */
export function listing(body: { items?: Raw[]; cursor?: string }): Page<Item> {
  const items: Item[] = [];
  for (const d of body.items ?? []) {
    const id = first(d.identifier);
    if (id && ID.test(id) && isOpen(d)) items.push(toItem(id, d));
  }
  return { items, nextCursor: body.cursor ?? null };
}

async function get(url: string): Promise<any> {
  const until = Number(store.get("backoffUntil") ?? 0);
  const wait = Math.ceil((until - Date.now()) / 1000);
  if (wait > 0) throw new Error(`Internet Archive asks to wait; try again in ${wait} s`);
  const r = await http.get(url, { headers: { "user-agent": UA, accept: "application/json" } });
  if (r.status === 429 || r.status === 503) {
    const h = r.headers["retry-after"] ?? r.headers["Retry-After"];
    let secs = 60;
    if (h) {
      const n = Number(h);
      const d = Date.parse(h);
      if (Number.isFinite(n) && n >= 0) secs = n;
      else if (Number.isFinite(d)) secs = Math.max(0, Math.ceil((d - Date.now()) / 1000));
    }
    store.set("backoffUntil", String(Date.now() + secs * 1000));
    throw new Error(`Internet Archive asks to wait; try again in ${secs} s`);
  }
  if (r.status === 404) throw new Error("Internet Archive: not found");
  if (r.status !== 200) throw new Error(`Internet Archive: HTTP ${r.status}`);
  const body = JSON.parse(r.body);
  if (body && typeof body === "object" && typeof body.error === "string") throw new Error(`Internet Archive: ${body.error}`);
  return body;
}

const SORTS: Record<string, string> = { popular: "downloads desc", recent: "publicdate desc" };

interface Meta { metadata?: Raw; files?: Raw[] }

async function itemMeta(id: string): Promise<Meta> {
  const m: Meta = await get(`${SITE}/metadata/${checkId(id)}`);
  if (!m.metadata) throw new Error("Internet Archive: not found");
  return m;
}

/** The EPUB of an item: IA's derivative (<id>.epub) when listed, else the first public EPUB; null when there is none. */
export function epubFile(files: Raw[], id: string): string | null {
  const epubs = files.filter((f) => f.format === "EPUB" && f.private !== "true" && typeof f.name === "string").map((f) => f.name as string);
  return epubs.find((n) => n === `${id}.epub`) ?? epubs[0] ?? null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function plain(s: string): string {
  return s
    .replace(/<br\s*\/?>|<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function openMeta(m: Meta): Raw {
  const meta = m.metadata ?? {};
  if (!isOpen(meta, true)) throw new Error("Internet Archive: this item is not an open book (lending, restricted or not public domain)");
  return meta;
}

const ITEM_LINK = /^https?:\/\/(?:www\.)?archive\.org\/(?:details|download|stream|embed)\/([^/?#]+)/i;

const extension: Extension = {
  async feeds() {
    return [
      { id: "popular", title: "Popular" },
      { id: "recent", title: "Recently added" },
    ];
  },
  async feed(cursor, section) {
    const c = checkCursor(cursor);
    return listing(await get(scrapeUrl(null, SORTS[section ?? "popular"] ?? SORTS.popular, c)));
  },
  async search(query, cursor) {
    const c = checkCursor(cursor);
    return listing(await get(scrapeUrl(sanitize(query), null, c)));
  },
  async detail(id) {
    const m = await itemMeta(id);
    const meta = openMeta(m);
    if (!epubFile(m.files ?? [], id)) throw new Error("Internet Archive: this item has no EPUB");
    const description = list(meta.description).join("\n\n");
    return {
      item: toItem(id, meta),
      description: description ? plain(description) || null : null,
      category: first(meta.subject) ?? null,
      views: null,
    };
  },
  // why: the EPUB's name is only known from the file list, so a book costs one metadata request
  async book(id) {
    const m = await itemMeta(id);
    openMeta(m);
    const file = epubFile(m.files ?? [], id);
    if (!file) throw new Error("Internet Archive: this item has no EPUB");
    return { epub: `${SITE}/download/${id}/${file.split("/").map(encodeURIComponent).join("/")}`, headers: { "user-agent": UA } };
  },
  async resolveUrl(url) {
    const id = ITEM_LINK.exec(url.trim())?.[1];
    return id && ID.test(id) ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
