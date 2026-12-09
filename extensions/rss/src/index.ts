import manifest from "../manifest.json";

const PAGE = 30;
const USER_AGENT = `tyba-official-extensions/${manifest.version} (rss)`;
// why: a feed is fetched again for every page, detail and stream call; a short cache keeps a browsing session to one request per feed, and no call is slower than the feed's own server
const CACHE_MS = 120_000;

interface XNode { name: string; attrs: Record<string, string>; text: string; kids: XNode[] }
interface Enclosure { url: string; type: string | null }
interface Transcript { url: string; type: string | null; language: string | null; rel: string | null }
interface Episode {
  guid: string; title: string; link: string | null; published: number | null; duration: number | null; image: string | null; description: string;
  season: string | null; number: string | null; enclosure: Enclosure; alternates: (Enclosure & { height: number | null; label: string | null })[];
  chapters: string | null; transcripts: Transcript[];
}
interface Feed { url: string; title: string; link: string | null; image: string | null; description: string; language: string | null; categories: string[]; episodes: Episode[] }

// why: feeds name the same namespace with different prefixes; every known namespace is renamed to the prefix this file uses
const NAMESPACES: [string, string][] = [["itunes.com/dtds/podcast", "itunes"], ["podcastindex.org/namespace", "podcast"], ["podcast-namespace", "podcast"], ["purl.org/rss/1.0/modules/content", "content"], ["search.yahoo.com/mrss", "media"]];
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => {
    if (n) return ENTITIES[n.toLowerCase()] ?? m;
    const cp = d ? Number(d) : Number.parseInt(h, 16);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });

// why: the sandbox has no DOMParser; this reads the RSS subset (elements, attributes, text, CDATA) and skips comments, declarations and processing instructions
const TOKEN = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+|<)/g;
const ATTR = /([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
function parseXml(xml: string): XNode {
  const prefixes: Record<string, string> = {};
  const rename = (name: string) => {
    const i = name.indexOf(":");
    const p = i < 0 ? null : prefixes[name.slice(0, i)];
    return p ? p + name.slice(i) : name;
  };
  const root: XNode = { name: "#root", attrs: {}, text: "", kids: [] };
  const stack = [root];
  for (const m of xml.replace(/^﻿/, "").matchAll(TOKEN)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      const name = rename(m[2]);
      let i = stack.length - 1;
      while (i > 0 && stack[i].name !== name) i--;
      if (i > 0) stack.length = i;
    } else if (m[3] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(ATTR)) attrs[a[1]] = decode(a[2] ?? a[3]);
      for (const [k, v] of Object.entries(attrs)) {
        if (!k.startsWith("xmlns:")) continue;
        const known = NAMESPACES.find(([frag]) => v.includes(frag));
        if (known) prefixes[k.slice(6)] = known[1];
      }
      const node: XNode = { name: rename(m[3]), attrs: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [rename(k), v])), text: "", kids: [] };
      top.kids.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.text += decode(m[6]);
  }
  return root;
}

const kid = (n: XNode, name: string) => n.kids.find((k) => k.name === name);
// itunes:category nests its subcategory inside it
const descendants = (n: XNode, name: string): XNode[] => n.kids.flatMap((k) => (k.name === name ? [k, ...descendants(k, name)] : []));
const kids = (n: XNode, name: string) => n.kids.filter((k) => k.name === name);
const txt = (n: XNode, name: string) => kid(n, name)?.text.trim() || null;
const hostOf = (u: string) => /^https?:\/\/([^/?#]+)/i.exec(u)?.[1] ?? u;
const url = (s?: string | null) => (s && /^https?:\/\//i.test(s.trim()) ? s.trim() : null);

// why: descriptions are HTML in CDATA (or escaped markup); the host shows plain text, so paragraphs and line breaks become newlines and every other tag goes
function plain(s: string): string {
  let t = s.replace(/<(?:br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, "\n").replace(/<li\b[^>]*>/gi, "- ");
  // why: one pass leaves a tag that the removal itself assembles ("<scr<b>ipt>"); strip until the text stops changing, then drop any lone angle bracket
  for (let prev = ""; prev !== t; ) {
    prev = t;
    t = t.replace(/<[^>]*>/g, "");
  }
  return decode(t.replace(/[<>]/g, ""))
    .replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// itunes:duration is seconds, MM:SS or HH:MM:SS
function seconds(s: string | null): number | null {
  if (!s) return null;
  const parts = s.trim().split(":").map(Number);
  if (parts.length > 3 || parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  const n = parts.reduce((acc, p) => acc * 60 + p, 0);
  return n > 0 ? Math.round(n) : null;
}

function parseFeed(feedUrl: string, xml: string): Feed {
  const channel = kid(kid(parseXml(xml), "rss") ?? { name: "", attrs: {}, text: "", kids: [] }, "channel");
  if (!channel) throw new Error("RSS: " + feedUrl + " is not an RSS 2.0 feed (no rss/channel element)");
  const image = (n: XNode) => url(kid(n, "itunes:image")?.attrs.href) ?? url(txt(kid(n, "image") ?? { name: "", attrs: {}, text: "", kids: [] }, "url")) ?? url(kid(n, "media:thumbnail")?.attrs.url);
  const episodes: Episode[] = [];
  for (const it of kids(channel, "item")) {
    const enc = kid(it, "enclosure");
    const encUrl = url(enc?.attrs.url);
    if (!enc || !encUrl) continue; // an entry without an enclosure has nothing to play
    const title = txt(it, "title") ?? txt(it, "itunes:title") ?? "Untitled";
    const link = url(txt(it, "link"));
    const guid = txt(it, "guid") ?? encUrl;
    const date = txt(it, "pubDate");
    const chapters = kid(it, "podcast:chapters");
    episodes.push({
      guid,
      title,
      link,
      published: date ? Date.parse(date) || null : null,
      duration: seconds(txt(it, "itunes:duration")),
      image: image(it),
      description: plain(txt(it, "content:encoded") ?? txt(it, "description") ?? txt(it, "itunes:summary") ?? txt(it, "itunes:subtitle") ?? ""),
      season: txt(it, "itunes:season"),
      number: txt(it, "itunes:episode"),
      enclosure: { url: encUrl, type: enc.attrs.type?.trim() || null },
      alternates: kids(it, "podcast:alternateEnclosure").flatMap((a) => {
        const src = url(kid(a, "podcast:source")?.attrs.uri);
        return src ? [{ url: src, type: a.attrs.type?.trim() || null, height: Number(a.attrs.height) || null, label: a.attrs.title ?? null }] : [];
      }),
      chapters: chapters && /json/i.test(chapters.attrs.type ?? "json") ? url(chapters.attrs.url) : null,
      transcripts: kids(it, "podcast:transcript").flatMap((t) => {
        const u = url(t.attrs.url);
        return u ? [{ url: u, type: t.attrs.type?.trim() || null, language: t.attrs.language ?? null, rel: t.attrs.rel ?? null }] : [];
      }),
    });
  }
  return {
    url: feedUrl,
    title: txt(channel, "title") ?? txt(channel, "itunes:title") ?? hostOf(feedUrl),
    link: url(txt(channel, "link")),
    image: image(channel),
    description: plain(txt(channel, "description") ?? txt(channel, "itunes:summary") ?? ""),
    language: txt(channel, "language"),
    categories: [...new Set(descendants(channel, "itunes:category").map((c) => c.attrs.text).filter(Boolean))],
    episodes,
  };
}

// why: the first feed is a "server" setting, so saving it grants its host; more feeds go in one text line, and their hosts need a grant of their own (tyba ADR 0005)
function feedUrls(): string[] {
  const list = [settings.get("feed"), ...(settings.get("more") ?? "").split(/[\s,]+/)].map((s) => s?.trim()).filter((s): s is string => !!s);
  for (const u of list) if (!/^https?:\/\/[^/\s]/i.test(u)) throw new Error("RSS: " + u + " is not a feed address; it must start with http:// or https://");
  const unique = [...new Set(list)];
  if (unique.length === 0) throw new Error("RSS: add the address of a podcast feed in this extension's settings");
  return unique;
}
function configured(id: string): string {
  if (!feedUrls().includes(id)) throw new Error("RSS: " + id + " is not one of the feeds in this extension's settings");
  return id;
}

const cache = new Map<string, { at: number; feed: Feed }>();
async function load(feedUrl: string): Promise<Feed> {
  const hit = cache.get(feedUrl);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.feed;
  const r = await http.get(feedUrl, { headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5" } });
  if (r.status === 429) {
    const wait = r.headers["retry-after"] ?? r.headers["Retry-After"];
    throw new Error("RSS: " + feedUrl + " is rate limiting requests" + (wait ? ", retry in " + wait + " s" : ""));
  }
  if (r.status < 200 || r.status >= 300) throw new Error("RSS: " + feedUrl + " answered " + r.status);
  const feed = parseFeed(feedUrl, r.body);
  cache.set(feedUrl, { at: Date.now(), feed });
  return feed;
}

// why: an id is "<feed address>|<encoded guid>"; the encoded guid has no "|", so the last one splits it
const makeId = (f: Feed, e: Episode) => f.url + "|" + encodeURIComponent(e.guid);
function splitId(id: string): [string, string] {
  const i = id.lastIndexOf("|");
  if (i < 0) throw new Error("RSS: " + id + " is not an episode id");
  return [configured(id.slice(0, i)), decodeURIComponent(id.slice(i + 1))];
}

const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(?:[?#]|$)/i;
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv)(?:[?#]|$)/i;
const HLS = /mpegurl|\.m3u8(?:[?#]|$)/i;
function kindOf(e: Enclosure): StreamKind | null {
  const t = (e.type ?? "").toLowerCase();
  if (HLS.test(t) || HLS.test(e.url)) return "hls";
  if (t.startsWith("video/") || (!t.startsWith("audio/") && VIDEO_EXT.test(e.url))) return "progressive";
  if (t.startsWith("audio/") || AUDIO_EXT.test(e.url)) return "audio-only";
  // why: an enclosure with no or an odd type is most often audio; a plainly non-media type (pdf, image) is not offered
  return t === "" || t === "application/octet-stream" ? "audio-only" : null;
}

function toItem(f: Feed, e: Episode): Item {
  return {
    id: makeId(f, e),
    type: kindOf(e.enclosure) === "progressive" ? "video" : "podcast",
    title: e.title,
    url: e.link ?? e.enclosure.url,
    creator: { id: f.url, name: f.title, avatar: f.image },
    thumbnail: e.image ?? f.image,
    durationSeconds: e.duration,
    publishedAtMillis: e.published,
    language: f.language,
  };
}

const byDate = (a: Episode, b: Episode) => (b.published ?? -Infinity) - (a.published ?? -Infinity);
function slice(items: Item[], cursor: string | null): Page<Item> {
  const start = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
  return { items: items.slice(start, start + PAGE), nextCursor: start + PAGE < items.length ? String(start + PAGE) : null };
}

async function feeds(): Promise<FeedSection[]> {
  const urls = feedUrls();
  const sections = await Promise.all(urls.map(async (u) => ({ id: u, title: await load(u).then((f) => f.title, () => hostOf(u)) })));
  return urls.length > 1 ? [{ id: "latest", title: "Latest episodes" }, ...sections] : sections;
}

async function feed(cursor: string | null, section?: string | null): Promise<Page<Item>> {
  const urls = feedUrls();
  if (section && section !== "latest") return uploads(configured(section), cursor);
  const results = await Promise.allSettled(urls.map(load));
  const loaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  // why: one unreachable feed (an ungranted host, a server down) must not blank the others; with none left the first error is the answer
  if (loaded.length === 0) throw (results[0] as PromiseRejectedResult).reason;
  const all = loaded.flatMap((f) => f.episodes.map((e) => ({ f, e }))).sort((a, b) => byDate(a.e, b.e));
  return slice(all.map(({ f, e }) => toItem(f, e)), cursor);
}

async function creator(id: string): Promise<Creator> {
  const f = await load(configured(id));
  return { id: f.url, name: f.title, url: f.link ?? f.url, avatar: f.image, description: f.description || null, tabs: ["videos"], tags: f.categories };
}

async function uploads(creatorId: string, cursor: string | null): Promise<Page<Item>> {
  const f = await load(configured(creatorId));
  return slice([...f.episodes].sort(byDate).map((e) => toItem(f, e)), cursor);
}

async function find(id: string): Promise<[Feed, Episode]> {
  const [u, guid] = splitId(id);
  const f = await load(u);
  const e = f.episodes.find((x) => x.guid === guid);
  if (!e) throw new Error("RSS: " + f.title + " no longer lists this episode");
  return [f, e];
}

async function detail(id: string): Promise<Detail> {
  const [f, e] = await find(id);
  const label = [e.season ? "Season " + e.season : "", e.number ? "Episode " + e.number : ""].filter(Boolean).join(", ");
  const description = [label, e.description].filter(Boolean).join("\n\n");
  const out: Detail = { item: toItem(f, e), description: description || null, category: f.categories[0] ?? null };
  if (e.chapters) {
    try {
      const r = await http.get(e.chapters, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
      if (r.status >= 200 && r.status < 300) {
        const list = (JSON.parse(r.body) as { chapters?: { startTime?: number; title?: string; img?: string; toc?: boolean }[] }).chapters ?? [];
        const chapters = list.filter((c) => typeof c.startTime === "number" && c.title && c.toc !== false)
          .map((c) => ({ title: c.title as string, startSeconds: c.startTime as number, thumbnail: url(c.img) }));
        if (chapters.length) out.chapters = chapters;
      }
    } catch {
      // why: chapters are optional, and their host may not be one the user granted; the episode opens without them
    }
  }
  return out;
}

const SUBTITLE_FORMATS: [RegExp, "vtt" | "srt"][] = [[/vtt/i, "vtt"], [/srt|subrip/i, "srt"]];
async function streams(id: string): Promise<Streams> {
  const [f, e] = await find(id);
  const out: Stream[] = [];
  for (const enc of [e.enclosure, ...e.alternates]) {
    const kind = kindOf(enc);
    if (!kind || out.some((s) => s.url === enc.url)) continue;
    out.push({ url: enc.url, kind, mimeType: enc.type, height: "height" in enc ? (enc as { height: number | null }).height : null });
  }
  if (out.length === 0) throw new Error("RSS: the enclosure of this episode (" + (e.enclosure.type ?? "no type") + ") is not audio or video");
  // why: only the formats the host converts (WebVTT, SRT) become subtitles; HTML, JSON and plain-text transcripts have no timing the player can use
  const subtitles: Subtitle[] = e.transcripts.flatMap((t) => {
    const fmt = SUBTITLE_FORMATS.find(([re]) => re.test((t.type ?? "") + " " + t.url.split("?")[0]))?.[1];
    return fmt ? [{ url: t.url, language: t.language ?? f.language ?? "und", label: "Transcript", format: fmt }] : [];
  });
  return { streams: out, subtitles, playerHeaders: { "User-Agent": USER_AGENT } };
}

// why: the extension serves only the feeds in its settings, so only a link to one of them is claimed
async function resolveUrl(link: string): Promise<UrlTarget | null> {
  let urls: string[];
  try {
    urls = feedUrls();
  } catch {
    return null;
  }
  const t = link.trim().replace(/\/+$/, "").toLowerCase();
  const hit = urls.find((u) => u.replace(/\/+$/, "").toLowerCase() === t);
  return hit ? { kind: "creator", id: hit } : null;
}

globalThis.extension = { feeds, feed, creator, uploads, detail, streams, resolveUrl };
