import manifest from "../manifest.json";
import { ocrHtml } from "../../../lib/ocr";

const OL = "https://openlibrary.org";
const IA = "https://archive.org";
const UA = `tyba-official-extensions/${manifest.version} (open-library)`;
const LIMIT = 20;
const FIELDS = "key,title,author_name,cover_i,first_publish_year,language,ebook_access,editions,editions.key,editions.title,editions.language,editions.ebook_access,editions.cover_i,editions.ia";

// why: Open Library and archive.org apply the same bot rules (descriptive User-Agent, Retry-After), so one stored backoff covers both
const BACKOFF = "backoffUntil";

// why: each extension bundles its own copy; extensions share no code. Open Library speaks MARC language codes, the host BCP 47
const MARC: Record<string, string> = {
  en: "eng", fr: "fre", de: "ger", es: "spa", pt: "por", it: "ita", nl: "dut", la: "lat", ru: "rus", zh: "chi", ja: "jpn", ko: "kor", ar: "ara", el: "gre", pl: "pol",
  sv: "swe", da: "dan", nb: "nor", nn: "nor", no: "nor", fi: "fin", cs: "cze", hu: "hun", tr: "tur", he: "heb", hi: "hin", ca: "cat", ro: "rum", uk: "ukr",
};
const BCP47 = new Map<string, string>();
for (const [tag, marc] of Object.entries(MARC)) if (!BCP47.has(marc)) BCP47.set(marc, tag);

interface Edition { key?: string; title?: string; language?: string[]; ebook_access?: string; cover_i?: number; ia?: string[] }
interface Doc { key?: string; title?: string; author_name?: string[]; cover_i?: number; first_publish_year?: number; subject?: string[]; editions?: { docs?: Edition[] } }
interface Found { numFound?: number; docs?: Doc[] }

// why: readingLanguages is undefined on older hosts and may hold anything the user typed; unknown tags are skipped rather than failing the call
function marcLanguages(): string[] {
  const tags: unknown = typeof readingLanguages === "undefined" ? undefined : readingLanguages;
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    const marc = typeof t === "string" ? MARC[t.split("-")[0].toLowerCase()] : undefined;
    if (marc && !out.includes(marc)) out.push(marc);
  }
  return out;
}

// why: the ebook_access URL parameter is ignored by search.json (checked 2026-11-30); the filter only works inside q; ia:* also picks an edition with an Internet Archive scan because public alone includes Standard Ebooks and Project Gutenberg editions with no scan
function searchUrl(q: string, page: number, sort?: string, fields = FIELDS, limit = LIMIT): string {
  const query = encodeURIComponent((q ? q + " " : "") + "ebook_access:public ia:*");
  const langs = marcLanguages().map((l) => `&language=${l}`).join("");
  return `${OL}/search.json?q=${query}&fields=${fields}&limit=${limit}&page=${page}${langs}${sort ? `&sort=${sort}` : ""}`;
}

async function get<T>(url: string): Promise<T> {
  const until = Number(store.get(BACKOFF));
  if (Number.isFinite(until) && until > Date.now()) throw new Error(`Open Library asks to wait; try again in ${Math.ceil((until - Date.now()) / 1000)} s`);
  const r = await http.get(url, { headers: { "user-agent": UA, accept: "application/json" } });
  if (r.status === 429 || r.status === 503) {
    const header = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
    const secs = Math.min(Math.max(Number.parseInt(header ?? "", 10) || 60, 1), 3600);
    store.set(BACKOFF, String(Date.now() + secs * 1000));
    throw new Error(`Open Library asks to wait; try again in ${secs} s`);
  }
  if (r.status === 404) throw new Error("Open Library: not found");
  if (r.status !== 200) throw new Error(`Open Library: HTTP ${r.status}`);
  return JSON.parse(r.body) as T;
}

async function getText(url: string): Promise<string> {
  const until = Number(store.get(BACKOFF));
  if (Number.isFinite(until) && until > Date.now()) throw new Error(`Open Library asks to wait; try again in ${Math.ceil((until - Date.now()) / 1000)} s`);
  const r = await http.get(url, { headers: { "user-agent": UA, accept: "text/plain" } });
  if (r.status === 429 || r.status === 503) {
    const header = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
    const secs = Math.min(Math.max(Number.parseInt(header ?? "", 10) || 60, 1), 3600);
    store.set(BACKOFF, String(Date.now() + secs * 1000));
    throw new Error(`Open Library asks to wait; try again in ${secs} s`);
  }
  if (r.status !== 200) throw new Error(`Open Library: HTTP ${r.status}`);
  return r.body;
}

const EDITION_KEY = /^\/books\/(OL\d{1,10}M)$/;
const EDITION_ID = /^OL\d{1,10}M$/;
const OCAID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** The best matching edition of a search doc when Open Library marks it public and it has an Internet Archive scan, else null. */
function publicEdition(doc: Doc): (Edition & { id: string }) | null {
  for (const e of doc.editions?.docs ?? []) {
    const id = e.key ? EDITION_KEY.exec(e.key)?.[1] : undefined;
    const scans = Array.isArray(e.ia) ? e.ia : [];
    if (id && e.ebook_access === "public" && scans.some((v) => typeof v === "string" && OCAID.test(v))) return { ...e, id };
  }
  return null;
}

const langOf = (marc: string | undefined): string | null => (marc ? BCP47.get(marc) ?? null : null);
const cover = (id: number | undefined): string | null => (typeof id === "number" && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);
const year = (y: number | undefined): number | null => (typeof y === "number" && Number.isFinite(y) ? Date.UTC(y, 0, 1) : null);

/** A search page as items: only docs whose best edition is public; nextCursor is the next page number. */
export function listing(found: Found, page: number): Page<Item> {
  const items: Item[] = [];
  for (const doc of found.docs ?? []) {
    const e = publicEdition(doc);
    if (!e) continue;
    const name = doc.author_name?.[0];
    items.push({
      id: e.id,
      type: "book",
      title: e.title ?? doc.title ?? e.id,
      url: `${OL}/books/${e.id}`,
      thumbnail: cover(e.cover_i ?? doc.cover_i),
      // why: authors have no page here (no creator capability), so the id is the name and the host shows it unlinked
      creator: name ? { id: name, name } : null,
      publishedAtMillis: year(doc.first_publish_year),
      language: langOf(e.language?.[0]),
    });
  }
  return { items, nextCursor: page * LIMIT < (found.numFound ?? 0) ? String(page + 1) : null };
}

// why: a cursor comes back from the host as it was handed out; it is only ever a page number, checked before any request
function pageOf(cursor: string | null): number {
  if (cursor === null) return 1;
  const n = /^\d{1,4}$/.test(cursor) ? Number(cursor) : 0;
  if (n < 1) throw new Error("Open Library: bad page cursor");
  return n;
}

function checkId(id: string): string {
  if (!EDITION_ID.test(id)) throw new Error(`Open Library: bad edition id ${id}`);
  return id;
}

interface EditionRecord {
  title?: string; subtitle?: string; publish_date?: string; covers?: number[]; languages?: { key: string }[];
  description?: string | { value?: string }; ocaid?: string; works?: { key: string }[];
}

const NO_SCAN = "Open Library: this edition has no public scan";

const extension: Extension = {
  async feeds() {
    return [{ id: "popular", title: "Popular" }];
  },
  async feed(cursor) {
    const page = pageOf(cursor);
    return listing(await get<Found>(searchUrl("", page, "readinglog")), page);
  },
  async search(query, cursor) {
    const q = query.trim();
    if (!q) throw new Error("Open Library: empty search");
    const page = pageOf(cursor);
    return listing(await get<Found>(searchUrl(q, page)), page);
  },
  async detail(id) {
    checkId(id);
    const ed = await get<EditionRecord>(`${OL}/books/${id}.json`);
    const found = await get<Found>(`${OL}/search.json?q=${encodeURIComponent("edition_key:" + id)}&fields=key,author_name,subject,editions,editions.key,editions.ebook_access&limit=1`);
    const doc = found.docs?.[0];
    if (!ed.ocaid || !doc || doc.editions?.docs?.[0]?.ebook_access !== "public") throw new Error(NO_SCAN);
    const y = /\b(\d{4})\b/.exec(ed.publish_date ?? "")?.[1];
    const name = doc.author_name?.[0];
    const title = ed.title ?? doc.title ?? id;
    const description = typeof ed.description === "string" ? ed.description : ed.description?.value;
    return {
      item: {
        id,
        type: "book",
        title: ed.subtitle ? `${title}: ${ed.subtitle}` : title,
        url: `${OL}/books/${id}`,
        thumbnail: cover(ed.covers?.[0]),
        creator: name ? { id: name, name } : null,
        publishedAtMillis: y ? Date.UTC(Number(y), 0, 1) : null,
        language: langOf(ed.languages?.[0]?.key.split("/").pop()),
      },
      description: description?.trim() || null,
      category: doc.subject?.[0] ?? null,
    };
  },
  async book(id) {
    checkId(id);
    const ocaid = (await get<EditionRecord>(`${OL}/books/${id}.json`)).ocaid;
    if (!ocaid || !OCAID.test(ocaid)) throw new Error(NO_SCAN);
    const meta = await get<{ metadata?: Record<string, unknown>; files?: { name?: string; format?: string; private?: string }[] }>(`${IA}/metadata/${ocaid}`);
    if (meta.metadata?.["access-restricted-item"] === "true") throw new Error("Open Library: the scan of this edition is restricted");
    const files = meta.files ?? [];
    const headers = { "user-agent": UA };
    const epubs = files.filter((f) => f.format === "EPUB" && f.private !== "true" && f.name);
    const file = epubs.find((f) => f.name === `${ocaid}.epub`) ?? epubs[0];
    if (file?.name) return { epub: `${IA}/download/${ocaid}/${file.name.split("/").map(encodeURIComponent).join("/")}`, headers };
    // why: some public scans have no EPUB; reuse the Internet Archive cleaned OCR reader
    const text = files.find((f) => f.format === "DjVuTXT" && f.private !== "true" && f.name);
    if (text?.name) {
      const html = ocrHtml(await getText(`${IA}/download/${ocaid}/${text.name.split("/").map(encodeURIComponent).join("/")}`));
      if (html) return { html, baseUrl: `${IA}/details/${ocaid}`, headers };
    }
    throw new Error("Open Library: the scan of this edition has no EPUB or readable text");
  },
  async resolveUrl(url) {
    const edition = /^https?:\/\/(?:www\.)?openlibrary\.org\/books\/(OL\d{1,10}M)/i.exec(url.trim())?.[1];
    if (edition) return { kind: "item", id: edition.toUpperCase() };
    const work = /^https?:\/\/(?:www\.)?openlibrary\.org\/works\/(OL\d{1,10}W)/i.exec(url.trim())?.[1];
    if (!work) return null;
    const found = await get<Found>(searchUrl(`key:/works/${work.toUpperCase()}`, 1, undefined, "editions,editions.key,editions.ebook_access,editions.ia", 1));
    const e = (found.docs ?? []).map(publicEdition).find((v) => v !== null);
    return e ? { kind: "item", id: e.id } : null;
  },
};

globalThis.extension = extension;
