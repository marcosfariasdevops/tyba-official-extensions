import manifest from "../manifest.json";

// why: catalog queries go to Project Gutenberg's own OPDS feed, the one it publishes for reading apps; files (EPUBs, covers)
// come from PGLAF's mirror, which keeps the heavy traffic off gutenberg.org (its robot-access policy points automated clients at mirrors)
const SITE = "https://www.gutenberg.org";
const MIRROR = "https://gutenberg.pglaf.org";
const HEADERS = { "user-agent": `tyba-official-extensions/${manifest.version} (gutenberg)`, accept: "application/atom+xml" };

export interface Link { rel: string; href: string; type: string; title: string }
export interface Entry { id: string; title: string; content: string; published: string; authors: string[]; languages: string[]; subjects: string[]; links: Link[] }
export interface Feed { entries: Entry[]; next: string | null }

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

/** An OPDS 1 Atom feed as Project Gutenberg writes it (autocat3's results.opds): its entries and its next page. */
export function parseFeed(xml: string): Feed {
  const entries: Entry[] = [];
  for (const m of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const body = m[1];
    entries.push({
      id: texts(body, "id")[0] ?? "",
      title: texts(body, "title")[0] ?? "",
      content: /<content(?:\s[^>]*)?>([\s\S]*?)<\/content>/.exec(body)?.[1] ?? "",
      published: texts(body, "published")[0] ?? "",
      authors: [...body.matchAll(/<author>([\s\S]*?)<\/author>/g)].map((a) => texts(a[1], "name")[0] ?? "").filter(Boolean),
      languages: texts(body, "dcterms:language"),
      subjects: [...body.matchAll(/<category\s[^>]*>/g)].filter((c) => attr(c[0], "scheme").endsWith("/LCSH")).map((c) => attr(c[0], "term")),
      links: links(body),
    });
  }
  const head = xml.split(/<entry[\s>]/)[0];
  const next = links(head).find((l) => l.rel === "next")?.href;
  return { entries, next: next ? absolute(next) : null };
}

const absolute = (href: string): string => (href.startsWith("/") ? SITE + href : href);
const bookId = (href: string): string | null => /^(?:https?:\/\/www\.gutenberg\.org)?\/ebooks\/(\d+)(?:\.opds)?$/.exec(href)?.[1] ?? null;
export const cover = (id: string): string => `${MIRROR}/cache/epub/${id}/pg${id}.cover.medium.jpg`;
const pageUrl = (id: string): string => `${SITE}/ebooks/${id}`;

/** "Shelley, Mary Wollstonecraft" reads as "Mary Wollstonecraft Shelley"; a name with dates or no comma stays as it is. */
export function prettyName(name: string): string {
  const m = /^([^,]+),\s*([^,]+)$/.exec(name.trim());
  return m ? `${m[2]} ${m[1]}` : name.trim();
}

// why: the author has no page of its own here (no creator capability), so the id is the name and the host shows it unlinked
const creator = (name: string | undefined): CreatorRef | null => (name ? { id: name, name } : null);

/** A search or browse page: the book entries (each a link to /ebooks/<n>.opds), never the feed's sort and navigation entries. */
export function listing(feed: Feed): Page<Item> {
  const items: Item[] = [];
  for (const e of feed.entries) {
    const id = e.links.map((l) => bookId(l.href)).find((v) => v !== null);
    if (!id) continue;
    items.push({ id, type: "book", title: e.title, url: pageUrl(id), thumbnail: cover(id), creator: creator(decode(e.content.replace(/<[^>]*>/g, "").trim()) || undefined) });
  }
  return { items, nextCursor: feed.next };
}

/** The paragraphs of an entry's XHTML content as "Caption: text" lines. */
export function paragraphs(content: string): string[] {
  return [...content.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1].replace(/<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, "")).replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ").trim());
}

const field = (lines: string[], caption: string): string | null => {
  const line = lines.find((l) => l.startsWith(`${caption}:`));
  return line ? line.slice(caption.length + 1).trim() : null;
};

/** A book's record (/ebooks/<n>.opds). When the book has images the feed lists the edition without and the one with them; the latter wins. */
export function record(id: string, feed: Feed): Detail {
  const books = feed.entries.filter((e) => e.id.startsWith(`urn:gutenberg:${id}:`));
  const e = books.find((b) => b.id.endsWith(":3")) ?? books[0];
  if (!e) throw new Error(`Project Gutenberg has no book ${id}`);
  const lines = paragraphs(e.content);
  const published = Date.parse(e.published);
  const downloads = Number(field(lines, "Downloads"));
  return {
    item: {
      id,
      type: "book",
      title: e.title,
      url: pageUrl(id),
      thumbnail: cover(id),
      creator: creator(e.authors.length ? prettyName(e.authors[0]) : undefined),
      publishedAtMillis: Number.isFinite(published) ? published : null,
      language: e.languages[0] ?? null,
    },
    description: field(lines, "Summary") ?? field(lines, "Note") ?? null,
    views: Number.isFinite(downloads) && field(lines, "Downloads") !== null ? downloads : null,
    category: e.subjects[0] ?? null,
  };
}

async function get(url: string): Promise<Feed> {
  const r = await http.get(url, { headers: HEADERS });
  if (r.status === 404) throw new Error("Project Gutenberg: not found");
  if (r.status === 429 || r.status === 503) throw new Error("Project Gutenberg is busy or down for maintenance; try again later");
  if (r.status !== 200) throw new Error(`Project Gutenberg: HTTP ${r.status}`);
  return parseFeed(r.body);
}

// why: a cursor comes back from the host as it was handed out; only Gutenberg's own search feed is ever fetched from one
function fromCursor(cursor: string): string {
  if (!cursor.startsWith(`${SITE}/ebooks/search.opds/?`)) throw new Error("Project Gutenberg: bad page cursor");
  return cursor;
}

const SORTS: Record<string, string> = { popular: "downloads", latest: "release_date" };
const ID = /^\d{1,7}$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`Project Gutenberg: bad book id ${id}`);
  return id;
}

/** A gutenberg.org or PGLAF mirror link to a book, its record or one of its files. */
export function linkedBook(url: string): string | null {
  return /^https?:\/\/(?:www\.)?(?:gutenberg\.org|gutenberg\.pglaf\.org)\/(?:ebooks|cache\/epub|files)\/(\d{1,7})(?:[/.?#]|$)/i.exec(url.trim())?.[1] ?? null;
}

const extension: Extension = {
  async feeds() {
    return [
      { id: "popular", title: "Popular" },
      { id: "latest", title: "Latest" },
    ];
  },
  async feed(cursor, section) {
    const sort = SORTS[section ?? "popular"] ?? SORTS.popular;
    return listing(await get(cursor ? fromCursor(cursor) : `${SITE}/ebooks/search.opds/?sort_order=${sort}`));
  },
  async search(query, cursor) {
    return listing(await get(cursor ? fromCursor(cursor) : `${SITE}/ebooks/search.opds/?query=${encodeURIComponent(query.trim())}`));
  },
  async detail(id) {
    return record(checkId(id), await get(`${SITE}/ebooks/${checkId(id)}.opds`));
  },
  // why: the file name is fixed by Project Gutenberg's ebookmaker (pg<n>-images-3.epub, EPUB 3 with images), so no request is spent finding it
  async book(id) {
    const n = checkId(id);
    return { epub: `${MIRROR}/cache/epub/${n}/pg${n}-images-3.epub`, headers: { "user-agent": HEADERS["user-agent"] } };
  },
  async resolveUrl(url) {
    const id = linkedBook(url);
    return id ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
