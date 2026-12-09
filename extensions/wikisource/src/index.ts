import manifest from "../manifest.json";

// why: Wikimedia's User-Agent policy asks every client for a name, a version and a way to reach its maintainer
const UA = `tyba-official-extensions/${manifest.version} (wikisource; +https://github.com/marcosfariasdevops/tyba-official-extensions)`;
const HEADERS = { "user-agent": UA, accept: "application/json" };
const EXPORT = "https://ws-export.wmcloud.org/";

// why: the open Wikisource editions in the sitematrix on 2026-11-30; an id or a cursor naming any other host never gets a request
const WIKIS = "ar as az ban bcl be bg bn br bs ca cs cy da de el en eo es et eu fa fi fo fr gl gu he hi hr hu hy id is it ja jv ka kn ko la li lij lt mad min mk ml mr ms my nan nap nl no or pa pl pms pt ro ru sa sah sk sl sr su sv ta tcy te th tl tr uk ur vec vi wa yi zh".split(" ");
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const plain = (html: string): string => decode(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

/** The Wikisource edition a BCP 47 tag belongs to ("pt-BR" is "pt", "nn" is "no"), or null when there is none. */
export function wikiOf(tag: string): string | null {
  const primary = tag.toLowerCase().replace(/_/g, "-").split("-")[0];
  const wiki = primary === "nb" || primary === "nn" ? "no" : primary;
  return WIKIS.includes(wiki) ? wiki : null;
}

/** The wikis to query, in the user's reading-language order; English when none of them has an edition. */
function wikis(): string[] {
  let tags: readonly string[] = [];
  try {
    if (typeof readingLanguages !== "undefined" && readingLanguages) tags = readingLanguages;
  } catch {
    // why: an older host has no readingLanguages; the English fallback below covers it
  }
  const found = [...new Set(tags.map(wikiOf).filter((w): w is string => w !== null))];
  return found.length ? found : ["en"];
}

// why: the sitematrix says "no" for Norwegian, while BCP 47 says "nb" (Bokmal) for what the edition mostly holds
const bcp47 = (wiki: string): string => (wiki === "no" ? "nb" : wiki);

/** The reader URL of a page: spaces as underscores, slashes and colons kept as they read in a link. */
export function pageUrl(wiki: string, title: string): string {
  return `https://${wiki}.wikisource.org/wiki/` + encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":");
}

function waitSeconds(header: string | undefined): number {
  const h = (header ?? "").trim();
  if (/^\d+$/.test(h)) return Number(h);
  const date = Date.parse(h);
  return Number.isFinite(date) ? Math.max(1, Math.ceil((date - Date.now()) / 1000)) : 60;
}

interface ApiPage { title: string; index?: number; thumbnail?: { source: string }; pageprops?: { disambiguation?: unknown } }
interface ApiReply {
  error?: { info?: string };
  continue?: { gsroffset?: number };
  query?: { pages?: ApiPage[] };
  parse?: { title: string; text: string; displaytitle?: string; properties?: Record<string, string> };
}

// why: Wikimedia asks for low concurrency and a pause after 429/503, so every call is one request, and after a refusal none is made until Retry-After has passed
async function api(wiki: string, params: string): Promise<ApiReply> {
  if (!WIKIS.includes(wiki)) throw new Error("Wikisource: bad wiki");
  const until = Number(store.get("backoffUntil"));
  if (until > Date.now()) throw new Error(`Wikisource asks to wait; try again in ${Math.ceil((until - Date.now()) / 1000)} s`);
  const r = await http.get(`https://${wiki}.wikisource.org/w/api.php?${params}&format=json&formatversion=2`, { headers: HEADERS });
  if (r.status === 429 || r.status === 503) {
    const wait = waitSeconds(Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1]);
    store.set("backoffUntil", String(Date.now() + wait * 1000));
    throw new Error(`Wikisource asks to wait; try again in ${wait} s`);
  }
  if (r.status === 404) throw new Error("Wikisource: not found");
  if (r.status !== 200) throw new Error(`Wikisource: HTTP ${r.status}`);
  const json = JSON.parse(r.body) as ApiReply;
  if (json.error) throw new Error(`Wikisource: ${json.error.info ?? "error"}`);
  return json;
}

const root = (title: string): string => title.split("/")[0];

/** One page of search results from one wiki: the works (subpages folded into their root), never disambiguation pages. */
export function works(wiki: string, pages: ApiPage[]): Item[] {
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const p of [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    if (p.pageprops && p.pageprops.disambiguation !== undefined) continue;
    const title = root(p.title);
    if (seen.has(title)) continue;
    seen.add(title);
    items.push({
      id: `${wiki}:${title}`,
      type: "book",
      title,
      url: pageUrl(wiki, title),
      // why: a subpage's picture belongs to the subpage (one chapter), not to the work it folds into
      thumbnail: title === p.title ? (p.thumbnail?.source ?? null) : null,
      language: bcp47(wiki),
      creator: null,
    });
  }
  return items;
}

// why: a cursor comes back from the host as it was handed out; it only ever names an edition the user reads and a plain offset
function fromCursor(cursor: string | null | undefined): { wiki: string; offset: number } {
  const order = wikis();
  if (!cursor) return { wiki: order[0], offset: 0 };
  const m = /^([a-z-]{2,8}):(\d{1,5})$/.exec(cursor);
  if (!m || !order.includes(m[1])) throw new Error("Wikisource: bad page cursor");
  return { wiki: m[1], offset: Number(m[2]) };
}

async function search(query: string, cursor: string | null | undefined): Promise<Page<Item>> {
  const { wiki, offset } = fromCursor(cursor);
  const order = wikis();
  const following = order[order.indexOf(wiki) + 1];
  const q = query.trim();
  const reply: ApiReply = q
    ? await api(wiki, `action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=0&gsrlimit=20&gsroffset=${offset}&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=320&ppprop=disambiguation`)
    : {};
  const next = reply.continue?.gsroffset;
  return {
    items: works(wiki, reply.query?.pages ?? []),
    nextCursor: typeof next === "number" ? `${wiki}:${next}` : following ? `${following}:0` : null,
  };
}

function checkTitle(title: string): boolean {
  return title.length > 0 && title.length <= 255 && !/[[\]{}|#<>\x00-\x1f\x7f]/.test(title);
}

function parseId(id: string): { wiki: string; title: string } {
  const at = id.indexOf(":");
  const wiki = id.slice(0, at);
  const title = id.slice(at + 1);
  if (at < 1 || !WIKIS.includes(wiki) || !checkTitle(title)) throw new Error(`Wikisource: bad id ${id}`);
  return { wiki, title };
}

/** The text of the first element whose id or class is ws-<name>, the microformat WS Export reads; nested tags of the same name are counted. */
export function microformat(html: string, name: string): string | null {
  const open = new RegExp(`<(\\w+)\\s[^>]*\\b(?:id|class)\\s*=\\s*"(?:[^"]*\\s)?ws-${name}(?:\\s[^"]*)?"[^>]*>`).exec(html);
  if (!open) return null;
  const tag = open[1];
  const start = open.index + open[0].length;
  const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  tags.lastIndex = start;
  let depth = 1;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return plain(html.slice(start, m.index)) || null;
  }
  return null;
}

async function detail(id: string): Promise<Detail> {
  const { wiki, title } = parseId(id);
  const reply = await api(wiki, `action=parse&page=${encodeURIComponent(title)}&prop=text|properties|displaytitle&section=0&redirects=1&disablelimitreport=1`);
  const p = reply.parse;
  if (!p) throw new Error("Wikisource: not found");
  const author = microformat(p.text, "author");
  const year = /\d{3,4}/.exec(microformat(p.text, "year") ?? "")?.[0];
  const file = p.properties?.page_image_free;
  return {
    item: {
      id,
      type: "book",
      title: microformat(p.text, "title") ?? (plain(p.displaytitle ?? "") || title),
      url: pageUrl(wiki, p.title),
      thumbnail: file ? `https://${wiki}.wikisource.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=320` : null,
      creator: author ? { id: author, name: author } : null,
      publishedAtMillis: year ? Date.UTC(Number(year), 0, 1) : null,
      language: bcp47(wiki),
    },
    description: null,
    category: null,
  };
}

/** A reader link to a work (desktop, mobile or index.php?title=) as an item id; pages in a namespace (Author:, Index:, Special:) are not works.
 * A namespace prefix is never followed by a space, which is how "Hamlet: Prince of Denmark" stays a work. */
export function linkedWork(url: string): string | null {
  const m = /^https?:\/\/([a-z-]{2,8})(?:\.m)?\.wikisource\.org\/(?:wiki\/([^?#]*)|w\/index\.php\?([^#]*))/i.exec(url.trim());
  if (!m) return null;
  const wiki = m[1].toLowerCase();
  let raw = m[2];
  if (raw === undefined) raw = (m[3].split("&").find((kv) => kv.startsWith("title=")) ?? "").slice(6).replace(/\+/g, " ");
  let title: string;
  try {
    title = decodeURIComponent(raw).replace(/_/g, " ").trim();
  } catch {
    return null;
  }
  if (!WIKIS.includes(wiki) || !checkTitle(title) || /^[^ :]+:(?! )/.test(title)) return null;
  return `${wiki}:${title}`;
}

const extension: Extension = {
  async search(query, cursor) {
    return search(query, cursor);
  },
  async detail(id) {
    return detail(id);
  },
  // why: WS Export builds the EPUB when it is asked for, from the page title alone, so no request is spent here
  async book(id) {
    const { wiki, title } = parseId(id);
    return { epub: `${EXPORT}?lang=${wiki}&page=${encodeURIComponent(title)}&format=epub`, headers: { "user-agent": UA } };
  },
  async resolveUrl(url) {
    const id = linkedWork(url);
    return id ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
