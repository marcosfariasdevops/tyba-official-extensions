import manifest from "../manifest.json";

// why: Wikimedia's User-Agent policy asks every client for a name, a version and a way to reach its maintainer; identified clients get the higher rate limit
const UA = `tyba-official-extensions/${manifest.version} (wikimedia-commons; +https://github.com/marcosfariasdevops/tyba-official-extensions)`;
const HEADERS = { "user-agent": UA, accept: "application/json" };
const API = "https://commons.wikimedia.org/w/api.php";
const PAGE = 30;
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

// why: stripping once can leave a tag behind ("<scr<script>ipt>"), so strip until nothing changes, then drop any lone "<" before entities are decoded
function stripTags(html: string): string {
  let s = html.replace(/<br\s*\/?>/gi, "\n");
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/<[^>]*>/g, "");
  }
  return s.replace(/[<>]/g, "");
}

const plain = (html: string): string => decode(stripTags(html)).replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

/** Whether a Commons LicenseShortName is one this extension serves: public domain, CC0, CC BY or CC BY-SA (never NC, ND or GFDL-only). */
export function openLicense(name: string | undefined | null): boolean {
  if (!name) return false;
  // why: a dual-licensed file ("GFDL, CC BY-SA 3.0") may be used under any one of its licences, so one allowed name is enough
  return name.split(/\s*(?:,|;|\/|\bor\b|\band\b)\s*/i).some((n) => /^(public domain|pd(?:[- ].*)?|cc0(?:[- ].*)?|cc[- ]by(?:-sa)?[- ]\d.*)$/i.test(n.trim()));
}

interface Meta { value?: string | number }
interface Derivative { src: string; type: string; width?: number; height?: number; bandwidth?: number }
interface Info {
  url: string;
  mime?: string;
  mediatype?: string;
  duration?: number;
  thumburl?: string;
  descriptionurl?: string;
  extmetadata?: Record<string, Meta>;
  derivatives?: Derivative[];
}
interface ApiPage { title: string; index?: number; videoinfo?: Info[]; imageinfo?: Info[] }
interface ApiReply {
  error?: { code?: string; info?: string };
  continue?: { gsroffset?: number };
  query?: { pages?: ApiPage[] };
}

// Retry-After is seconds or an HTTP-date; anything else waits 30 s
function waitSeconds(header: string | undefined): number {
  const n = Number(header);
  if (header && Number.isFinite(n) && n > 0) return Math.min(Math.ceil(n), 3600);
  const at = header ? Date.parse(header) : NaN;
  return Number.isFinite(at) && at > Date.now() ? Math.min(Math.ceil((at - Date.now()) / 1000), 3600) : 30;
}

// why: Wikimedia asks for requests in series and a pause after 429/503 or a maxlag refusal, so every call is one request, and after a refusal none is made until Retry-After has passed
async function api(params: string): Promise<ApiReply> {
  const until = Number(store.get("backoffUntil"));
  if (until > Date.now()) throw new Error(`Wikimedia Commons asks to wait; try again in ${Math.ceil((until - Date.now()) / 1000)} s`);
  const r = await http.get(`${API}?${params}&format=json&formatversion=2&maxlag=5`, { headers: HEADERS });
  const retry = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
  const refuse = (): never => {
    const wait = waitSeconds(retry);
    store.set("backoffUntil", String(Date.now() + wait * 1000));
    throw new Error(`Wikimedia Commons asks to wait; try again in ${wait} s`);
  };
  if (r.status === 429 || r.status === 503) refuse();
  if (r.status !== 200) throw new Error(`Wikimedia Commons: HTTP ${r.status}`);
  const json = JSON.parse(r.body) as ApiReply;
  if (json.error?.code === "maxlag") refuse();
  if (json.error) throw new Error(`Wikimedia Commons: ${json.error.info ?? "error"}`);
  return json;
}

const INFO = "prop=videoinfo&viprop=url|mediatype|mime|size|extmetadata|derivatives&viurlwidth=320";

const meta = (info: Info, key: string): string => {
  const v = info.extmetadata?.[key]?.value;
  return v === undefined || v === null ? "" : plain(String(v));
};
const infoOf = (p: ApiPage): Info | undefined => p.videoinfo?.[0] ?? p.imageinfo?.[0];
const fileName = (title: string): string => title.replace(/^File:/i, "");
const pageUrl = (name: string): string => "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(name.replace(/ /g, "_")).replace(/%2C/g, ",").replace(/%3A/g, ":").replace(/%28/g, "(").replace(/%29/g, ")");

function dateOf(info: Info): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(meta(info, "DateTimeOriginal") || meta(info, "DateTime"));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** An Item for a Commons file, or null when it is neither video nor audio or its licence is not an open one. */
export function toItem(p: ApiPage): Item | null {
  const info = infoOf(p);
  if (!info || (info.mediatype !== "VIDEO" && info.mediatype !== "AUDIO")) return null;
  if (!openLicense(meta(info, "LicenseShortName"))) return null;
  const name = fileName(p.title);
  const artist = meta(info, "Artist");
  return {
    id: name,
    type: info.mediatype === "VIDEO" ? "video" : "music",
    title: meta(info, "ObjectName") || name.replace(/\.[^.]+$/, ""),
    url: info.descriptionurl ?? pageUrl(name),
    thumbnail: info.thumburl ?? null,
    durationSeconds: typeof info.duration === "number" ? Math.round(info.duration) : null,
    publishedAtMillis: dateOf(info),
    creator: artist ? { id: artist, name: artist } : null,
  };
}

const items = (pages: ApiPage[]): Item[] =>
  [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map(toItem).filter((i): i is Item => i !== null);

function offsetOf(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  if (!/^\d{1,5}$/.test(cursor)) throw new Error("Wikimedia Commons: bad page cursor");
  return Number(cursor);
}

async function find(query: string, cursor: string | null | undefined, sort = ""): Promise<Page<Item>> {
  const reply = await api(`action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${PAGE}&gsroffset=${offsetOf(cursor)}${sort}&${INFO}`);
  const next = reply.continue?.gsroffset;
  return { items: items(reply.query?.pages ?? []), nextCursor: typeof next === "number" ? String(next) : null };
}

// why: type is what each feed lists (FeedSection.type), so Browse files New videos under video and New audio under music
const FEEDS: Record<string, { title: string; query: string; type: ContentType }> = {
  video: { title: "New videos", query: "filetype:video", type: "video" },
  audio: { title: "New audio", query: "filetype:audio", type: "music" },
};

function checkName(name: string): boolean {
  return name.length > 0 && name.length <= 240 && !/[[\]{}|#<>\x00-\x1f\x7f]/.test(name) && /\.[A-Za-z0-9]{2,5}$/.test(name);
}

async function load(id: string): Promise<{ page: ApiPage; info: Info }> {
  if (!checkName(id)) throw new Error(`Wikimedia Commons: bad id ${id}`);
  const reply = await api(`action=query&titles=${encodeURIComponent("File:" + id)}&redirects=1&${INFO}`);
  const page = reply.query?.pages?.[0];
  const info = page && infoOf(page);
  if (!page || !info || info.url === undefined) throw new Error("Wikimedia Commons: not found");
  if (!openLicense(meta(info, "LicenseShortName")) || (info.mediatype !== "VIDEO" && info.mediatype !== "AUDIO")) {
    throw new Error("Wikimedia Commons: this file is not under an open licence this extension serves");
  }
  return { page, info };
}

const langOf = (tag: string): string => tag.toLowerCase().split("-")[0];

/** The description text: when Commons holds one block per language, the block in the user's reading language, else English, else the first. */
function describe(info: Info): string {
  const raw = String(info.extmetadata?.ImageDescription?.value ?? "");
  const blocks = [...raw.matchAll(/<div\s[^>]*\blang="([^"]+)"[^>]*>([\s\S]*?)<\/div>/gi)].map((m) => ({ lang: langOf(m[1]), text: plain(m[2]) })).filter((b) => b.text);
  if (blocks.length < 2) return plain(raw);
  let wanted: readonly string[] = [];
  try {
    if (typeof readingLanguages !== "undefined" && readingLanguages) wanted = readingLanguages.map(langOf);
  } catch {
    // why: an older host has no readingLanguages; English covers it
  }
  const pick = [...wanted, "en"].map((l) => blocks.find((b) => b.lang === l)).find((b) => b);
  return (pick ?? blocks[0]).text;
}

/** The credit line a licence asks for: author, licence, source. */
export function attribution(info: Info): string {
  const artist = meta(info, "Artist");
  const licence = meta(info, "LicenseShortName");
  const url = meta(info, "LicenseUrl");
  // why: CC BY asks for a link to the source; when the file has no credit line, its Commons page is the source
  const credit = meta(info, "Credit") || (info.descriptionurl ?? "");
  return [artist && `By ${artist}`, licence && `Licence: ${licence}${url ? ` (${url})` : ""}`, credit && `Source: ${credit}`].filter(Boolean).join("\n");
}

async function detail(id: string): Promise<Detail> {
  const { page, info } = await load(id);
  const item = toItem(page)!;
  const text = describe(info);
  return { item, description: [text, attribution(info)].filter(Boolean).join("\n\n"), category: null };
}

const mimeOf = (type: string): string => type.split(";")[0].trim();

async function streams(id: string): Promise<Streams> {
  const { info } = await load(id);
  const audio = info.mediatype === "AUDIO";
  const kind: StreamKind = audio ? "audio-only" : "progressive";
  const out: Stream[] = (info.derivatives ?? [])
    .map((d) => ({ url: d.src, kind, mimeType: mimeOf(d.type), height: audio ? null : (d.height ?? null), bitrate: d.bandwidth ?? null }))
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0));
  // why: the original is the best quality but may be a format a player lacks, so it comes after the transcodes
  if (!out.some((s) => s.url === info.url)) out.push({ url: info.url, kind, mimeType: info.mime ?? null, height: null });
  return { streams: out, playerHeaders: { "user-agent": UA } };
}

/** A Commons file link (desktop, mobile or index.php?title=) as an item id. */
export function linkedFile(url: string): string | null {
  const m = /^https?:\/\/commons(?:\.m)?\.wikimedia\.org\/(?:wiki\/([^?#]*)|w\/index\.php\?([^#]*))/i.exec(url.trim());
  if (!m) return null;
  let raw = m[1];
  if (raw === undefined) raw = (m[2].split("&").find((kv) => kv.startsWith("title=")) ?? "").slice(6).replace(/\+/g, " ");
  let title: string;
  try {
    title = decodeURIComponent(raw).replace(/_/g, " ").trim();
  } catch {
    return null;
  }
  const name = title.replace(/^File:/i, "");
  return name !== title && checkName(name) ? name : null;
}

const extension: Extension = {
  async search(query, cursor) {
    // why: the query is passed to CirrusSearch as typed, not escaped: the licence filter runs on the results, so a search operator cannot let a non-free file through
    const q = query.trim();
    return q ? find(`${q} filetype:audio|video`, cursor) : { items: [], nextCursor: null };
  },
  async feeds() {
    return Object.entries(FEEDS).map(([id, f]) => ({ id, title: f.title, type: f.type }));
  },
  async feed(cursor, section) {
    const f = FEEDS[section ?? "video"];
    if (!f) throw new Error("Wikimedia Commons: unknown feed");
    return find(f.query, cursor, "&gsrsort=create_timestamp_desc");
  },
  async detail(id) {
    return detail(id);
  },
  async streams(id) {
    return streams(id);
  },
  async resolveUrl(url) {
    const id = linkedFile(url);
    return id ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
