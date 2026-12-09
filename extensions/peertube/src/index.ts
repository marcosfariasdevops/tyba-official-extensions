import manifest from "../manifest.json";

const PAGE = 30;
// why: PeerTube licence ids 1 (CC BY), 2 (CC BY-SA) and 7 (public domain); the NC and ND licences (3-6) stay out until the repo decides on them, as in the other extensions; a video with no licence (null) is dropped
const OPEN_LICENCES = [1, 2, 7];
const USER_AGENT = `tyba-official-extensions/${manifest.version} (peertube)`;

interface PtAvatar { width?: number; fileUrl?: string; path?: string }
interface PtChannel { name: string; displayName?: string; host?: string; url?: string; description?: string | null; followersCount?: number; avatars?: PtAvatar[]; banners?: PtAvatar[] }
interface PtFile { resolution?: { id: number; label?: string }; height?: number; fileUrl?: string; size?: number }
interface PtPlaylist { type: number; playlistUrl: string; files?: PtFile[] }
interface PtVideo {
  uuid: string;
  shortUUID?: string;
  url?: string;
  name: string;
  description?: string | null;
  truncatedDescription?: string | null;
  duration?: number;
  views?: number;
  likes?: number;
  nsfw?: boolean;
  isLive?: boolean;
  publishedAt?: string;
  thumbnailPath?: string;
  licence?: { id: number; label?: string } | null;
  language?: { id: string | null; label?: string } | null;
  category?: { id: number | null; label?: string } | null;
  channel?: PtChannel;
  tags?: string[];
  support?: string | null;
  streamingPlaylists?: PtPlaylist[];
  files?: PtFile[];
}
interface PtList { total: number; data: PtVideo[] }
interface PtCaption { language: { id: string; label?: string }; automaticallyGenerated?: boolean; fileUrl?: string; captionPath?: string }

// why: every call reads the setting afresh, so a changed instance address takes effect at once; there is no default instance
function server(): string {
  const s = settings.get("server")?.trim().replace(/\/+$/, "");
  if (!s) throw new Error("PeerTube: set the instance address in this extension's settings");
  if (!/^https?:\/\/[^/]/i.test(s)) throw new Error(`PeerTube: the instance address must start with http:// or https://, got ${s}`);
  return s;
}

async function call<T>(base: string, path: string): Promise<T> {
  const r = await http.get(base + path, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (r.status === 429) {
    const wait = r.headers["retry-after"] ?? r.headers["Retry-After"];
    throw new Error(`PeerTube: ${base} is rate limiting requests (50 per 10 s)${wait ? `, retry in ${wait} s` : ""}`);
  }
  if (r.status < 200 || r.status >= 300) throw new Error(`PeerTube: ${base}${path.split("?")[0]} answered ${r.status}`);
  return JSON.parse(r.body) as T;
}

// why: the id carries the instance address (like jellyfin's), so a call knows which host an id belongs to; an id from another instance than the one in the settings is refused
const makeId = (base: string, raw: string) => `${base}/${raw}`;
function rawId(base: string, id: string): string {
  if (!id.startsWith(base + "/")) throw new Error(`PeerTube: ${id} is not on ${base}, the instance in the settings`);
  return id.slice(base.length + 1);
}

// why: always on: only CC licences and CC0, only videos the instance itself hosts, never nsfw; the instance's own default would list everything
const FILTER = OPEN_LICENCES.map((n) => `licenceOneOf=${n}`).join("&") + "&isLocal=true&nsfw=false";

const abs = (base: string, u?: string | null) => (u ? (/^https?:\/\//i.test(u) ? u : base + u) : null);
const biggest = (base: string, a?: PtAvatar[]) => {
  const best = [...(a ?? [])].sort((x, y) => (y.width ?? 0) - (x.width ?? 0))[0];
  return abs(base, best?.fileUrl ?? best?.path);
};
const isOpen = (v: PtVideo) => !!v.licence && OPEN_LICENCES.includes(v.licence.id) && v.nsfw !== true;

function toItem(base: string, v: PtVideo): Item {
  const ch = v.channel;
  return {
    id: makeId(base, v.uuid),
    type: v.isLive ? "live" : "video",
    title: v.name,
    url: v.url ?? `${base}/w/${v.shortUUID ?? v.uuid}`,
    creator: ch ? { id: makeId(base, ch.name), name: ch.displayName ?? ch.name, avatar: biggest(base, ch.avatars) } : null,
    thumbnail: abs(base, v.thumbnailPath),
    durationSeconds: v.isLive ? null : v.duration ?? null,
    publishedAtMillis: v.publishedAt ? Date.parse(v.publishedAt) || null : null,
    language: v.language?.id ?? null,
  };
}

// why: the filter can drop every video of a page (an instance ignoring a query parameter); keep paging, a few pages at most, so the user never gets an empty page that still has a cursor
const MAX_PAGES = 3;
async function list(path: string, cursor: string | null): Promise<Page<Item>> {
  const base = server();
  let start = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
  const sep = path.includes("?") ? "&" : "?";
  for (let page = 1; ; page++) {
    const r = await call<PtList>(base, `${path}${sep}count=${PAGE}&start=${start}&${FILTER}`);
    start += r.data.length;
    const nextCursor = r.data.length > 0 && start < r.total ? String(start) : null;
    const items = r.data.filter(isOpen).map((v) => toItem(base, v));
    if (items.length > 0 || !nextCursor || page === MAX_PAGES) return { items, nextCursor };
  }
}

const FEEDS: FeedSection[] = [
  { id: "recent", title: "Recently added" },
  { id: "trending", title: "Trending" },
  { id: "live", title: "Live now" },
];
const feeds = async () => FEEDS;

function feed(cursor: string | null, section?: string | null) {
  switch (section ?? "recent") {
    case "trending": return list("/api/v1/videos?sort=-trending", cursor);
    case "live": return list("/api/v1/videos?sort=-publishedAt&isLive=true", cursor);
    default: return list("/api/v1/videos?sort=-publishedAt", cursor);
  }
}

const search = (query: string, cursor: string | null) =>
  list(`/api/v1/search/videos?searchTarget=local&search=${encodeURIComponent(query.trim())}`, cursor);

async function creator(id: string): Promise<Creator> {
  const base = server();
  const name = rawId(base, id);
  const c = await call<PtChannel>(base, `/api/v1/video-channels/${encodeURIComponent(name)}`);
  return {
    id,
    name: c.displayName ?? c.name,
    url: c.url ?? `${base}/c/${name}`,
    avatar: biggest(base, c.avatars),
    banner: biggest(base, c.banners),
    description: c.description ?? null,
    subscribers: c.followersCount ?? null,
    tabs: ["videos", "live"],
  };
}

const channelVideos = async (creatorId: string, extra: string, cursor: string | null) => {
  const base = server();
  return list(`/api/v1/video-channels/${encodeURIComponent(rawId(base, creatorId))}/videos?sort=-publishedAt&${extra}`, cursor);
};
const uploads = (creatorId: string, cursor: string | null) => channelVideos(creatorId, "isLive=false", cursor);
const tabItems = (creatorId: string, _tab: "shorts" | "live", cursor: string | null) =>
  _tab === "live" ? channelVideos(creatorId, "isLive=true", cursor) : Promise.resolve<Page<Item>>({ items: [], nextCursor: null });

// why: a video fetched by id is checked like a listed one: an instance may serve a video with no licence or a non-open one by id
async function getVideo(base: string, id: string): Promise<PtVideo> {
  const v = await call<PtVideo>(base, `/api/v1/videos/${encodeURIComponent(rawId(base, id))}`);
  if (!isOpen(v)) throw new Error(`PeerTube: "${v.name}" has no Creative Commons or public-domain licence (or is marked sensitive), so it is not served`);
  return v;
}

async function detail(id: string): Promise<Detail> {
  const base = server();
  // why: unlike the list, the detail answer carries the whole description (checked on framatube.org: 643 characters against 250 truncated), so no second request
  const v = await getVideo(base, id);
  const lines = [v.description ?? v.truncatedDescription ?? "", v.licence?.label ? `Licence: ${v.licence.label}` : "", v.support ? `Support: ${v.support}` : "", v.tags?.length ? `Tags: ${v.tags.join(", ")}` : ""].filter(Boolean);
  return {
    item: toItem(base, v),
    description: lines.length ? lines.join("\n\n") : null,
    views: v.views ?? null,
    likes: v.likes ?? null,
    category: v.category?.label ?? null,
  };
}

async function streams(id: string): Promise<Streams> {
  const base = server();
  const v = await getVideo(base, id);
  const out: Stream[] = [];
  // why: type 1 is HLS and an instance keeps one HLS playlist per video (its master playlist lists every resolution), so one stream is enough
  const hls = (v.streamingPlaylists ?? []).find((p) => p.type === 1 && p.playlistUrl);
  if (hls) out.push({ url: hls.playlistUrl, kind: "hls", mimeType: "application/vnd.apple.mpegurl" });
  // why: web video files are plain MP4s a player can fall back to; an instance with only HLS has none, and a live stream never has any
  for (const f of [...(v.files ?? [])].sort((a, b) => (b.resolution?.id ?? 0) - (a.resolution?.id ?? 0))) {
    if (!f.fileUrl) continue;
    const audio = f.resolution?.id === 0;
    out.push({ url: f.fileUrl, kind: audio ? "audio-only" : "progressive", mimeType: audio ? "audio/mp4" : "video/mp4", height: audio ? null : f.height ?? null, label: f.resolution?.label ?? null });
  }
  if (out.length === 0) throw new Error("PeerTube: the instance offers no stream for this video");
  const subtitles: Subtitle[] = [];
  if (!v.isLive) {
    try {
      const caps = await call<{ data: PtCaption[] }>(base, `/api/v1/videos/${encodeURIComponent(v.uuid)}/captions`);
      for (const c of caps.data) {
        const url = abs(base, c.fileUrl ?? c.captionPath);
        if (url) subtitles.push({ url, language: c.language.id, label: c.language.label ?? null, auto: c.automaticallyGenerated === true, format: "vtt" });
      }
    } catch {
      // why: captions are optional; the video plays without them
    }
  }
  return { streams: out, subtitles, live: v.isLive === true };
}

// why: only links to the user's own instance are claimed; /w/<id> and /videos/watch/<id> name a video, /c/<name> and /video-channels/<name> a channel
async function resolveUrl(url: string): Promise<UrlTarget | null> {
  let base: string;
  try {
    base = server();
  } catch {
    return null;
  }
  const t = url.trim();
  if (!t.toLowerCase().startsWith(base.toLowerCase() + "/")) return null;
  const path = t.slice(base.length);
  // why: /w/p/<id> is a playlist, which this extension does not serve
  const vm = /^\/(?:w\/(?!p\/)|videos\/watch\/)([^/?#]+)/.exec(path);
  if (vm) {
    // why: a short id is not the id the rest of the extension uses, so ask the instance for the uuid
    const v = await getVideo(base, makeId(base, decodeURIComponent(vm[1])));
    return { kind: "item", id: makeId(base, v.uuid) };
  }
  const cm = /^\/(?:c|video-channels)\/([^/?#]+)/.exec(path);
  if (cm) return { kind: "creator", id: makeId(base, decodeURIComponent(cm[1])) };
  return null;
}

globalThis.extension = { search, feeds, feed, creator, uploads, tabItems, detail, streams, resolveUrl };
