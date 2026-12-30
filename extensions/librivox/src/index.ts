import manifest from "../manifest.json";
import { stripTags } from "../../../lib/plain";

// why: LibriVox's own catalog API needs no key. Track files live on archive.org. The Internet Archive extension
// already lists the same recordings from collection librivoxaudio; this one uses LibriVox's catalogue, narrators and search.
const API = "https://librivox.org/api/feed";
const UA = `tyba-official-extensions/${manifest.version} (librivox; +https://github.com/marcosfariasdevops/tyba-official-extensions)`;
const PAGE = 50;
const ID = /^[1-9]\d{0,7}$/;
const PART = /^([1-9]\d{0,7})\/([1-9]\d{0,9})$/;
const OFFSET = /^(?:0|[1-9]\d{0,6})$/;
const SEARCH_CURSOR = /^(t|a):(0|[1-9]\d{0,6})$/;

type Raw = Record<string, any>;

const LANG: Record<string, string> = {
  english: "en", french: "fr", german: "de", spanish: "es", portuguese: "pt", italian: "it", dutch: "nl",
  latin: "la", russian: "ru", chinese: "zh", japanese: "ja", korean: "ko", arabic: "ar", greek: "el",
  polish: "pl", swedish: "sv", danish: "da", norwegian: "nb", finnish: "fi", czech: "cs", hungarian: "hu",
  turkish: "tr", hebrew: "he", catalan: "ca", romanian: "ro", ukrainian: "uk", multilingual: "mul",
};

const enc = encodeURIComponent;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`LibriVox: bad book id ${id}`);
  return id;
}

function checkOffset(cursor: string | null): number {
  if (cursor === null) return 0;
  if (!OFFSET.test(cursor)) throw new Error("LibriVox: bad page cursor");
  return Number(cursor);
}

/** LibriVox language names as BCP 47; unknown names stay unset. */
export function bcp47Of(name: unknown): string | null {
  const v = String(name ?? "").trim().toLowerCase();
  return LANG[v] ?? null;
}

const authorName = (a: Raw): string => [a.first_name, a.last_name].map((p) => String(p ?? "").trim()).filter(Boolean).join(" ");

function authorsOf(book: Raw): string[] {
  return (Array.isArray(book.authors) ? book.authors : []).map(authorName).filter(Boolean);
}

function readersOf(sections: Raw[]): string[] {
  const names: string[] = [];
  for (const s of sections) {
    for (const r of Array.isArray(s.readers) ? s.readers : []) {
      const n = String(r.display_name ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim();
      if (n && !names.includes(n)) names.push(n);
    }
  }
  return names;
}

function seconds(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function coverOf(book: Raw): string | null {
  const url = String(book.coverart_thumbnail || book.coverart_jpg || "");
  return /^https:\/\/(?:www\.)?archive\.org\//i.test(url) ? url.replace(/^http:/i, "https:") : null;
}

function listenUrl(url: unknown): string | null {
  const u = String(url ?? "").replace(/^http:/i, "https:");
  return /^https:\/\/(?:www\.)?archive\.org\/download\//i.test(u) ? u : null;
}

/** A catalogue row as an audiobook item. */
export function toItem(book: Raw): Item {
  const authors = authorsOf(book);
  const who = authors[0] ?? null;
  return {
    id: String(book.id),
    type: "audiobook",
    title: String(book.title ?? book.id).trim() || String(book.id),
    url: String(book.url_librivox || `https://librivox.org/`),
    creator: who ? { id: who, name: who } : null,
    thumbnail: coverOf(book),
    durationSeconds: seconds(book.totaltimesecs),
    language: bcp47Of(book.language),
    narrators: readersOf(Array.isArray(book.sections) ? book.sections : []),
  };
}

export function listing(body: { books?: Raw[] }, offset: number, limit: number): Page<Item> {
  const books = (body.books ?? []).filter((b) => ID.test(String(b.id ?? "")));
  return { items: books.map(toItem), nextCursor: books.length >= limit ? String(offset + books.length) : null };
}

async function get(url: string): Promise<any> {
  const until = Number(store.get("backoffUntil") ?? 0);
  const wait = Math.ceil((until - Date.now()) / 1000);
  if (wait > 0) throw new Error(`LibriVox asks to wait; try again in ${wait} s`);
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
    throw new Error(`LibriVox asks to wait; try again in ${secs} s`);
  }
  // why: the API answers 404 when a query matches nothing
  if (r.status === 404) return { books: [] };
  if (r.status !== 200) throw new Error(`LibriVox: HTTP ${r.status}`);
  return JSON.parse(r.body);
}

function catalogUrl(extra: Record<string, string>, offset: number, limit = PAGE): string {
  const parts = Object.entries({ format: "json", coverart: "1", limit: String(Math.min(limit, 500)), offset: String(offset), ...extra })
    .map(([k, v]) => `${k}=${enc(v)}`);
  return `${API}/audiobooks/?${parts.join("&")}`;
}

async function bookOf(id: string): Promise<Raw> {
  const body = await get(catalogUrl({ id: checkId(id), extended: "1" }, 0, 1));
  const book = (body.books ?? []).find((b: Raw) => String(b.id) === id);
  if (!book) throw new Error("LibriVox: not found");
  return book;
}

function sectionsOf(book: Raw): Raw[] {
  return (Array.isArray(book.sections) ? book.sections : []).filter((s: Raw) => ID.test(String(s.id ?? "")) && listenUrl(s.listen_url));
}

const extension: Extension = {
  async feeds() {
    return [{ id: "latest", title: "Latest", type: "audiobook" }];
  },
  async feed(cursor) {
    const offset = checkOffset(cursor);
    return listing(await get(catalogUrl({ sort_order: "desc" }, offset)), offset, PAGE);
  },
  async search(query, cursor) {
    const q = query.trim().slice(0, 200);
    if (!q) throw new Error("LibriVox: empty search");
    const parsed = cursor === null ? { kind: "t" as const, offset: 0 } : SEARCH_CURSOR.exec(cursor);
    if (!parsed) throw new Error("LibriVox: bad page cursor");
    const kind = Array.isArray(parsed) ? parsed[1] : parsed.kind;
    const offset = Array.isArray(parsed) ? Number(parsed[2]) : parsed.offset;
    const field = kind === "a" ? "author" : "title";
    const page = listing(await get(catalogUrl({ [field]: q }, offset)), offset, PAGE);
    if (page.items.length || offset > 0 || kind === "a") {
      return { items: page.items, nextCursor: page.nextCursor ? `${kind}:${page.nextCursor}` : null };
    }
    // why: a name often matches the author and not the title; one extra request only when the first title page is empty
    const authors = listing(await get(catalogUrl({ author: q }, 0)), 0, PAGE);
    return { items: authors.items, nextCursor: authors.nextCursor ? `a:${authors.nextCursor}` : null };
  },
  async detail(id) {
    const book = await bookOf(id);
    const sections = sectionsOf(book);
    if (!sections.length) throw new Error("LibriVox: this book has no audio files");
    const genre = Array.isArray(book.genres) && book.genres[0]?.name ? String(book.genres[0].name) : null;
    const description = stripTags(String(book.description ?? "")).replace(/\s+/g, " ").trim() || null;
    return {
      item: toItem(book),
      description,
      category: genre,
      narrators: readersOf(sections),
      parts: sections.map((s, i) => ({
        id: `${book.id}/${s.id}`,
        title: String(s.title ?? "").trim() || `Chapter ${s.section_number ?? i + 1}`,
        durationSeconds: seconds(s.playtime),
      })),
      partsKind: "parts",
    };
  },
  async streams(id) {
    const m = PART.exec(id);
    if (!m) throw new Error("LibriVox: bad chapter id");
    const book = await bookOf(m[1]);
    const section = sectionsOf(book).find((s) => String(s.id) === m[2]);
    const url = section ? listenUrl(section.listen_url) : null;
    if (!url) throw new Error("LibriVox: this chapter has no audio file");
    return { streams: [{ url, kind: "audio-only", mimeType: "audio/mpeg", label: "MP3" }], playerHeaders: { "user-agent": UA } };
  },
};

globalThis.extension = extension;
