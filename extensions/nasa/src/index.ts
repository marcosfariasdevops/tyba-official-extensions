import manifest from "../manifest.json";
import { stripTags } from "../../../lib/plain";

// why: images-api.nasa.gov needs no key; /search lists items, /asset/{id} lists the files of one item (media and its .srt captions, which /captions/{id} only redirects to)
const API = "https://images-api.nasa.gov";
const SITE = "https://images.nasa.gov";
const UA = `tyba-official-extensions/${manifest.version} (nasa; +https://github.com/marcosfariasdevops/tyba-official-extensions)`;
const PAGE_SIZE = 50;

type Raw = Record<string, any>;

/** The names the API files its centers under, for the creator line. */
const CENTERS: Record<string, string> = {
  AFRC: "Armstrong Flight Research Center", ARC: "Ames Research Center", GRC: "Glenn Research Center", GSFC: "Goddard Space Flight Center",
  HQ: "Headquarters", JPL: "Jet Propulsion Laboratory", JSC: "Johnson Space Center", KSC: "Kennedy Space Center",
  LaRC: "Langley Research Center", MSFC: "Marshall Space Flight Center", SSC: "Stennis Space Center", MAF: "Michoud Assembly Facility",
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** Plain text of a field that may carry markup and HTML entities. */
export function plain(s: string): string {
  const decoded = s
    .replace(/<br\s*\/?>|<\/p>/gi, "\n")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  // why: strip real tags until the text stops changing ("<scr<b>ipt>" must not leave a tag behind), after the entities are decoded (&lt;script&gt; must not become one); "I <3 cats" is kept
  return stripTags(decoded)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

// why: NASA media is generally not copyrighted, but its guidelines carve out third-party material, logos and insignia; the API has no licence field, so the credits and the text decide
const THIRD_PARTY_TEXT = /©|\(c\)\s*\d{4}|copyright|\bcourtesy\b.{0,40}\b(?:of|by)\b|\bcourtesy of\b|with permission|\blicen[sc]ed\b|\bmusic (?:by|from)\b|\bstock (?:footage|photo|music)\b/i;
const THIRD_PARTY_ORG =
  /\b(?:esa|isro|jaxa|csa|roscosmos|cnes|dlr|university|universit[a-zé]\w*|institute|inc\.?|llc|ltd|corp(?:oration)?|company|records|music|getty|reuters|associated press|spacex|boeing|lockheed|northrop|blue origin|united launch alliance|ula|ussf|space force|firefly|applied physics|apl|princeton|studios?|films?|productions?|press|news)\b/i;
// why: a centre word alone proves nothing ("Kennedy Studios"); only the centre's full name, JPL or NASA itself marks a NASA body
const NASA_PART = /\bnasa\b|\bjpl\b|\bnational aeronautics\b|\bjet propulsion\b|\b(?:ames|glenn|langley|armstrong)\s+research\b|\b(?:goddard|marshall|kennedy|johnson|stennis)\s+space\b|\bmichoud assembly\b|\bwallops flight\b/i;
// why: "not subject to copyright" is NASA's own boilerplate, the opposite of a claim
const NO_CLAIM = /\b(?:not|no)\s+(?:longer\s+)?(?:subject\s+to\s+|under\s+|protected\s+by\s+)?copyright(?:ed)?\b/gi;
const LOGO = /\b(?:logo|insignia|meatball|worm)\b/i;

const creditParts = (v: unknown): string[] =>
  String(v ?? "").split(/[\/,;&]|\band\b/i).map((p) => p.trim()).filter((p) => p && !/^n\/?a$/i.test(p));

/** Why an item is left out, or null when it may be shown: third-party credit or text, or a logo or insignia. */
export function excluded(d: Raw): string | null {
  if (LOGO.test(String(d.title ?? ""))) return "it is a NASA logo or insignia";
  if (THIRD_PARTY_TEXT.test(`${d.title ?? ""}\n${d.description ?? ""}`.replace(NO_CLAIM, ""))) return "its description credits a third party";
  for (const key of ["secondary_creator", "photographer"]) {
    // why: a credit segment that names an agency, company or school and no NASA body is somebody else's work ("NASA/SpaceX" splits into two segments, so it is dropped too: NASA does not vouch for it)
    if (creditParts(d[key]).some((p) => THIRD_PARTY_ORG.test(p) && !NASA_PART.test(p))) return `the ${key.replace("_", " ")} credit names a third party`;
  }
  return null;
}

const enc = encodeURIComponent;
// why: nasa_ids hold spaces and dots ("al worden_fixed"), but never slashes or control characters
const ID = /^[^/\\?#\x00-\x1f]{1,200}$/;
const CURSOR = /^[1-9]\d{0,3}$/;
// why: a feed cursor carries the year the first page chose, so paging across 31 Dec / 1 Jan stays on one list
const FEED_CURSOR = /^((?:19|20)\d{2}):([1-9]\d{0,3})$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`NASA: bad item id ${id}`);
  return id;
}

function checkCursor(cursor: string | null): number {
  if (cursor === null) return 1;
  if (!CURSOR.test(cursor)) throw new Error("NASA: bad page cursor");
  return Number(cursor);
}

function checkFeedCursor(cursor: string | null): { year: number | null; page: number } {
  if (cursor === null) return { year: null, page: 1 };
  const held = FEED_CURSOR.exec(cursor);
  if (held) return { year: Number(held[1]), page: Number(held[2]) };
  // why: a host that still holds a page-only cursor from before the year was stored
  if (CURSOR.test(cursor)) return { year: null, page: Number(cursor) };
  throw new Error("NASA: bad page cursor");
}

const feedCursor = (year: number, page: string | null | undefined): string | null =>
  page ? `${year}:${page}` : null;

/** Strips characters the search has no use for; throws on an empty result. */
export function sanitize(query: string): string {
  const q = query.replace(/[<>"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200).trim();
  if (!q) throw new Error("NASA: empty search");
  return q;
}

/** A URL from the API's asset host: https, spaces and other characters escaped. */
export function assetUrl(href: string): string {
  const h = href.replace(/^http:/i, "https:");
  // why: decode first so an href that already holds %20 is not turned into %2520
  try {
    return encodeURI(decodeURI(h));
  } catch {
    return encodeURI(h);
  }
}

const fromMillis = (date: unknown): number | null => {
  const t = Date.parse(String(date ?? ""));
  return Number.isFinite(t) ? t : null;
};

function thumbnail(links: Raw[] | undefined): string | null {
  const imgs = (links ?? []).filter((l) => l.render === "image" && typeof l.href === "string");
  const pick = imgs.find((l) => /~medium\.jpg$/.test(l.href)) ?? imgs.find((l) => /~small\.jpg$/.test(l.href)) ?? imgs[0];
  return pick ? assetUrl(pick.href) : null;
}

function toItem(d: Raw, links?: Raw[]): Item {
  const center = String(d.center ?? "");
  return {
    id: d.nasa_id,
    type: d.media_type === "audio" ? "podcast" : "video",
    title: plain(String(d.title ?? d.nasa_id)),
    url: `${SITE}/details/${enc(d.nasa_id)}`,
    thumbnail: thumbnail(links),
    // why: there is no creator capability here, so the id is the name
    creator: { id: "NASA" + (center ? ` ${center}` : ""), name: "NASA" + (CENTERS[center] ? ` ${CENTERS[center]}` : "") },
    publishedAtMillis: fromMillis(d.date_created),
    language: "en",
  };
}

const usable = (d: Raw | undefined): d is Raw =>
  !!d && typeof d.nasa_id === "string" && ID.test(d.nasa_id) && (d.media_type === "video" || d.media_type === "audio") && excluded(d) === null;

/** A search response as a page: the shown items only (so a page may hold fewer than the page size), the next page number as the cursor. */
export function listing(body: { collection?: { items?: Raw[]; links?: Raw[] } }, page: number): Page<Item> {
  const col = body.collection ?? {};
  const rows: [Raw, Raw[] | undefined][] = [];
  for (const e of col.items ?? []) {
    const d = e.data?.[0];
    if (usable(d)) rows.push([d, e.links]);
  }
  const next = (col.links ?? []).some((l: Raw) => l.rel === "next");
  return { items: rows.map(([d, l]) => toItem(d, l)), nextCursor: next ? String(page + 1) : null };
}

async function get(url: string): Promise<any> {
  const until = Number(store.get("backoffUntil") ?? 0);
  const wait = Math.ceil((until - Date.now()) / 1000);
  if (wait > 0) throw new Error(`NASA asks to wait; try again in ${wait} s`);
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
    throw new Error(`NASA asks to wait; try again in ${secs} s`);
  }
  if (r.status === 404) throw new Error("NASA: not found");
  if (r.status !== 200) throw new Error(`NASA: HTTP ${r.status}`);
  return JSON.parse(r.body);
}

/** The search URL; extra holds the filters besides the media type and the page. */
export function searchUrl(extra: Record<string, string>, page: number, types = "video,audio"): string {
  const parts = Object.entries(extra).map(([k, v]) => `${k}=${enc(v)}`);
  return `${API}/search?${parts.join("&")}${parts.length ? "&" : ""}media_type=${enc(types)}&page_size=${PAGE_SIZE}&page=${page}`;
}

const thisYear = () => new Date().getUTCFullYear();
// why: the search API has no sort parameter (it answers "Unacceptable search parameter: sort", checked 2026-12-09), so the feeds are not "newest first": they list one year's items in the API's own order
// why: type is what each feed lists (FeedSection.type), so Browse files Videos under video and Audio under podcast
const FEEDS: Record<string, { title: string; types: string; type: ContentType }> = {
  videos: { title: "Videos", types: "video", type: "video" },
  audio: { title: "Audio", types: "audio", type: "podcast" },
};
const MAX_EMPTY_PAGES = 3;

/** Pages that the filter empties would show nothing; read on (at most MAX_EMPTY_PAGES) until one has items or there is no next page. */
async function firstShown(url: (page: number) => string, page: number): Promise<Page<Item>> {
  let out: Page<Item> = { items: [], nextCursor: null };
  for (let n = 0; n < MAX_EMPTY_PAGES; n++) {
    out = listing(await get(url(page)), page);
    if (out.items.length || !out.nextCursor) break;
    page = Number(out.nextCursor);
  }
  return out;
}

/** The search entry of a nasa_id, or throws when it is unknown or left out. */
async function itemOf(id: string): Promise<Raw> {
  const body = await get(`${API}/search?nasa_id=${enc(checkId(id))}`);
  const e = (body.collection?.items ?? []).find((x: Raw) => x.data?.[0]?.nasa_id === id);
  const d: Raw | undefined = e?.data?.[0];
  if (!d || (d.media_type !== "video" && d.media_type !== "audio")) throw new Error("NASA: not found");
  const why = excluded(d);
  if (why) throw new Error(`NASA: this item is left out because ${why}`);
  return e;
}

/** The playable files of an asset list, best first, and its captions. */
export function filesOf(hrefs: string[], audio: boolean): { streams: Stream[]; subtitles: Subtitle[] } {
  const by = (re: RegExp) => hrefs.find((h) => re.test(h));
  const streams: Stream[] = [];
  const add = (re: RegExp, s: Omit<Stream, "url">) => {
    const h = by(re);
    if (h) streams.push({ url: assetUrl(h), ...s });
  };
  if (audio) {
    add(/~128k\.mp3$/, { kind: "audio-only", mimeType: "audio/mpeg", bitrate: 128000, label: "128 kbps MP3" });
    add(/~128k\.m4a$/, { kind: "audio-only", mimeType: "audio/mp4", bitrate: 128000, label: "128 kbps AAC" });
    add(/~64k\.m4a$/, { kind: "audio-only", mimeType: "audio/mp4", bitrate: 64000, label: "64 kbps AAC" });
    add(/~orig\.mp3$/, { kind: "audio-only", mimeType: "audio/mpeg", label: "Original" });
  } else {
    for (const q of ["large", "medium", "small", "mobile"]) add(new RegExp(`~${q}\\.mp4$`), { kind: "progressive", mimeType: "video/mp4", label: q[0].toUpperCase() + q.slice(1) });
    add(/~orig\.mp4$/, { kind: "progressive", mimeType: "video/mp4", label: "Original" });
  }
  const subtitles: Subtitle[] = [];
  const srt = by(/\.srt$/i);
  const vtt = by(/\.vtt$/i);
  if (srt) subtitles.push({ url: assetUrl(srt), language: "en", label: "English", format: "srt" });
  else if (vtt) subtitles.push({ url: assetUrl(vtt), language: "en", label: "English", format: "vtt" });
  return { streams, subtitles };
}

const ITEM_LINK = /^https?:\/\/images\.nasa\.gov\/(?:details\/|details-)([^?#]+)/i;

const extension: Extension = {
  async feeds() {
    return Object.entries(FEEDS).map(([id, f]) => ({ id, title: f.title, type: f.type }));
  },
  async feed(cursor, section) {
    const { year: held, page } = checkFeedCursor(cursor);
    const f = FEEDS[section ?? "videos"] ?? FEEDS.videos;
    const of = (y: number) => (p: number) => searchUrl({ year_start: String(y), year_end: String(y) }, p, f.types);
    const stamp = (out: Page<Item>, year: number): Page<Item> => ({ items: out.items, nextCursor: feedCursor(year, out.nextCursor) });
    if (held !== null) return stamp(await firstShown(of(held), page), held);
    const year = thisYear();
    // why: early in a year the audio of this year can be missing; then the feed is last year's, and later pages keep that year
    const probe = await get(of(year)(page));
    if (probe.collection?.metadata?.total_hits === 0) return stamp(await firstShown(of(year - 1), page), year - 1);
    const out = listing(probe, page);
    const shown = out.items.length || !out.nextCursor ? out : await firstShown(of(year), Number(out.nextCursor));
    return stamp(shown, year);
  },
  async search(query, cursor) {
    const page = checkCursor(cursor);
    const q = sanitize(query);
    return firstShown((p) => searchUrl({ q }, p), page);
  },
  async detail(id) {
    const e = await itemOf(id);
    const d: Raw = e.data[0];
    const credit = [d.secondary_creator, d.photographer].map((c) => String(c ?? "").trim()).find((c) => c && !/^n\/?a$/i.test(c));
    const description = [plain(String(d.description ?? "")), credit ? `Credit: ${plain(credit)}` : ""].filter(Boolean).join("\n\n");
    return {
      item: toItem(d, e.links),
      description: description || null,
      category: Array.isArray(d.keywords) && d.keywords.length ? String(d.keywords[0]) : null,
      views: null,
    };
  },
  async streams(id) {
    const e = await itemOf(id);
    const body = await get(`${API}/asset/${enc(id)}`);
    const hrefs: string[] = (body.collection?.items ?? []).map((i: Raw) => String(i.href ?? "")).filter(Boolean);
    const { streams, subtitles } = filesOf(hrefs, e.data[0].media_type === "audio");
    if (!streams.length) throw new Error("NASA: this item has no playable file");
    return { streams, subtitles };
  },
  async resolveUrl(url) {
    const raw = ITEM_LINK.exec(url.trim())?.[1];
    if (!raw) return null;
    let id: string;
    try {
      id = decodeURIComponent(raw);
    } catch {
      return null;
    }
    return ID.test(id) ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
