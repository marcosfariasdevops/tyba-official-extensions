const PAGE = 30;
const PRODUCT = "tyba";

interface PxStream { streamType: number; key?: string; codec?: string; format?: string; language?: string; languageTag?: string; languageCode?: string; displayTitle?: string; extendedDisplayTitle?: string }
interface PxPart { key: string; container?: string; Stream?: PxStream[] }
interface PxMedia { container?: string; videoResolution?: string; height?: number; Part?: PxPart[] }
interface PxTag { tag: string }
interface PxMeta {
  ratingKey: string;
  type: string;
  title: string;
  summary?: string;
  thumb?: string;
  art?: string;
  index?: number;
  parentIndex?: number;
  parentRatingKey?: string;
  parentTitle?: string;
  grandparentRatingKey?: string;
  grandparentTitle?: string;
  year?: number;
  duration?: number;
  leafCount?: number;
  originallyAvailableAt?: string;
  addedAt?: number;
  Genre?: PxTag[];
  Media?: PxMedia[];
  Chapter?: { tag?: string; startTimeOffset?: number; endTimeOffset?: number }[];
  playlistType?: string;
}
interface PxContainer { size?: number; totalSize?: number; Metadata?: PxMeta[]; Directory?: { key: string; type: string; title: string }[]; Hub?: { type: string; Metadata?: PxMeta[] }[] }
interface PxResource { provides?: string; owned?: boolean; accessToken?: string; connections?: { protocol: string; uri: string; local?: boolean; relay?: boolean }[] }

interface Target { base: string; host: string; token: string }

const authority = (url: string) => /^https?:\/\/([^/?#]+)/i.exec(url)?.[1] ?? "";

function clientId(): string {
  let id = store.get("plex.cid");
  if (!id) {
    id = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    store.set("plex.cid", id);
  }
  return id;
}

const identity = (token: string): Record<string, string> => ({
  accept: "application/json",
  "X-Plex-Token": token,
  "X-Plex-Client-Identifier": clientId(),
  "X-Plex-Product": PRODUCT,
});

// why: plex.tv hands out the server's token and its plex.direct addresses; a direct URL in the settings skips that round trip
async function discover(userToken: string): Promise<Target> {
  const res = await http.get("https://clients.plex.tv/api/v2/resources?includeHttps=1", { headers: identity(userToken) });
  if (res.status === 401) throw new Error("plex: plex.tv rejected the token");
  if (res.status !== 200) throw new Error(`plex: plex.tv resources: HTTP ${res.status}`);
  const server = (JSON.parse(res.body) as PxResource[]).find((r) => r.owned && (r.provides ?? "").split(",").includes("server"));
  if (!server) throw new Error("plex: no server of yours on plex.tv; set a server address in the settings");
  // why: local before remote and direct before relay; plex.direct hostnames are the only ones with a valid certificate
  const rank = (c: { local?: boolean; relay?: boolean }) => (c.relay ? 2 : c.local ? 0 : 1);
  const conn = (server.connections ?? [])
    .filter((c) => c.protocol === "https" && authority(c.uri).split(":")[0].endsWith(".plex.direct"))
    .sort((a, b) => rank(a) - rank(b))[0];
  if (!conn) throw new Error("plex: your server has no plex.direct connection");
  const host = authority(conn.uri);
  return { base: `https://${host}`, host, token: server.accessToken ?? userToken };
}

async function target(): Promise<Target> {
  const token = settings.get("token");
  if (!token) throw new Error("plex: set your Plex token in the extension settings");
  const direct = (settings.get("server") ?? "").trim().replace(/\/+$/, "");
  if (direct) {
    const host = authority(direct);
    if (!host) throw new Error(`plex: bad server address: ${direct}`);
    return { base: direct, host, token };
  }
  const key = `${token}|`;
  const cached = store.get("plex.target");
  if (cached) {
    const c = JSON.parse(cached) as { key: string; at: number; t: Target };
    if (c.key === key && Date.now() - c.at < 600_000) return c.t;
  }
  const t = await discover(token);
  store.set("plex.target", JSON.stringify({ key, at: Date.now(), t }));
  return t;
}

// why: an id carries the host it came from; a plex.direct host of the same server (another connection) still works with the same token
async function at(hostPart: string): Promise<Target> {
  const t = await target();
  if (hostPart === t.host) return t;
  if (hostPart.split(":")[0].endsWith(".plex.direct")) return { ...t, base: `https://${hostPart}`, host: hostPart };
  throw new Error(`plex: server not configured: ${hostPart}`);
}

function splitId(id: string): [string, string] {
  const i = id.indexOf("/");
  if (i < 1) throw new Error(`bad id: ${id}`);
  return [id.slice(0, i), id.slice(i + 1)];
}

async function api(t: Target, path: string, start?: number): Promise<PxContainer> {
  const headers = identity(t.token);
  if (start !== undefined) {
    headers["X-Plex-Container-Start"] = String(start);
    headers["X-Plex-Container-Size"] = String(PAGE);
  }
  const res = await http.get(`${t.base}${path}`, { headers });
  if (res.status === 401) throw new Error("plex: the server rejected the token");
  if (res.status !== 200) throw new Error(`plex: ${path}: HTTP ${res.status}`);
  return (JSON.parse(res.body) as { MediaContainer: PxContainer }).MediaContainer;
}

async function paged(t: Target, path: string, cursor: string | null): Promise<{ metas: PxMeta[]; next: string | null }> {
  const start = cursor ? Number(cursor) : 0;
  const mc = await api(t, path, start);
  const metas = mc.Metadata ?? [];
  const total = mc.totalSize ?? mc.size ?? metas.length;
  return { metas, next: metas.length > 0 && start + metas.length < total ? String(start + metas.length) : null };
}

const tokenQuery = (t: Target) => `X-Plex-Token=${encodeURIComponent(t.token)}`;

function image(t: Target, path?: string): string | null {
  if (!path) return null;
  return `${t.base}/photo/:/transcode?width=480&height=720&minSize=1&upscale=1&url=${encodeURIComponent(path)}&${tokenQuery(t)}`;
}

const isMusic = (m: PxMeta) => m.type === "track" || m.type === "album" || m.type === "artist";
const isSeries = (m: PxMeta) => m.type === "show" || m.type === "album" || m.type === "playlist";

function published(m: PxMeta): number | null {
  if (m.originallyAvailableAt) return Date.parse(m.originallyAvailableAt);
  // why: a film's card shows this year, and the day it was added is not its year
  if (m.type === "movie") return m.year ? Date.UTC(m.year, 0, 1) : null;
  return m.addedAt ? m.addedAt * 1000 : null;
}

function item(t: Target, m: PxMeta): Item {
  const out: Item = {
    id: `${t.host}/${m.ratingKey}`,
    type: isMusic(m) || m.playlistType === "audio" ? "music" : "video",
    title: m.title,
    url: `${t.base}/library/metadata/${m.ratingKey}`,
    thumbnail: image(t, m.thumb),
    durationSeconds: m.duration ? Math.round(m.duration / 1000) : null,
    publishedAtMillis: published(m),
  };
  if (isSeries(m)) out.kind = "series";
  // why: a movie is a whole film, so the host can open its page; episodes and clips stay ordinary media
  else if (m.type === "movie") out.kind = "work";
  if (m.type === "track" || m.type === "album") {
    const artist = m.type === "track" ? m.grandparentRatingKey : m.parentRatingKey;
    const name = m.type === "track" ? m.grandparentTitle : m.parentTitle;
    if (artist && name) out.creator = { id: `${t.host}/${artist}`, name };
  }
  if (m.type === "episode" && m.grandparentRatingKey) {
    out.entry = { seriesId: `${t.host}/${m.grandparentRatingKey}`, seriesTitle: m.grandparentTitle ?? "", sectionId: m.parentRatingKey ?? null, section: m.parentIndex ?? null, number: m.index ?? null };
  }
  if (m.type === "track" && m.parentRatingKey) {
    out.entry = { seriesId: `${t.host}/${m.parentRatingKey}`, seriesTitle: m.parentTitle ?? "", sectionId: TRACKS, section: 1, number: m.index ?? null };
  }
  return out;
}

// why: an album has no seasons; its one section lists the tracks
const TRACKS = "tracks";
const BROWSABLE = new Set(["movie", "show", "artist"]);
const CONTINUE = "continue";
const NEXT = "next";
const PLAYLISTS = "playlists";
const LIB = "lib:";

async function metadata(t: Target, rk: string): Promise<PxMeta> {
  const m = (await api(t, `/library/metadata/${encodeURIComponent(rk)}?includeChapters=1`)).Metadata?.[0];
  if (!m) throw new Error(`plex: no item ${rk}`);
  return m;
}

const MIME: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mkv: "video/x-matroska", webm: "video/webm", avi: "video/x-msvideo", mov: "video/quicktime",
  mp3: "audio/mpeg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", opus: "audio/ogg", wav: "audio/wav",
};

globalThis.extension = {
  async feeds() {
    const t = await target();
    const dirs = (await api(t, "/library/sections")).Directory ?? [];
    // why: a music library lists music, every other one video (FeedSection.type), so Browse files each library under its tab
    const head = [{ id: CONTINUE, title: "Continue watching", type: "video" as const }, { id: NEXT, title: "Next up", type: "video" as const }, { id: PLAYLISTS, title: "Playlists" }];
    return [...head, ...dirs.filter((d) => BROWSABLE.has(d.type)).map((d) => ({ id: LIB + d.key, title: d.title, type: d.type === "artist" ? ("music" as const) : ("video" as const) }))];
  },

  async feed(cursor, section) {
    const t = await target();
    const id = section ?? CONTINUE;
    if (id === CONTINUE) {
      // why: continueWatching/items is the newer list; onDeck answers on servers that lack it
      const p = await paged(t, "/hubs/continueWatching/items", cursor).catch(() => paged(t, "/library/onDeck", cursor));
      return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
    }
    if (id === NEXT) {
      const p = await paged(t, "/library/onDeck", cursor);
      return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
    }
    if (id === PLAYLISTS) {
      const p = await paged(t, "/playlists", cursor);
      return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
    }
    if (!id.startsWith(LIB)) throw new Error(`plex: no feed ${id}`);
    const key = id.slice(LIB.length);
    const type = ((await api(t, "/library/sections")).Directory ?? []).find((d) => d.key === key)?.type;
    if (!type || !BROWSABLE.has(type)) throw new Error(`plex: no library ${key}`);
    // why: a music library lists artists on /all; the albums are what play
    const p = await paged(t, `/library/sections/${encodeURIComponent(key)}/${type === "artist" ? "albums" : "all"}`, cursor);
    return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
  },

  async search(query, cursor) {
    const t = await target();
    const start = cursor ? Number(cursor) : 0;
    // why: /hubs/search has no start offset; ask for enough hits to cover this page, then slice
    const hubs = (await api(t, `/hubs/search?query=${encodeURIComponent(query)}&limit=${start + PAGE}`)).Hub ?? [];
    const wanted = new Set(["movie", "show", "album", "episode", "track", "playlist"]);
    const all = hubs.filter((h) => wanted.has(h.type)).flatMap((h) => h.Metadata ?? []);
    const items = all.slice(start, start + PAGE).map((m) => item(t, m));
    return { items, nextCursor: all.length > start + PAGE ? String(start + PAGE) : null };
  },

  async detail(id) {
    const [host, rk] = splitId(id);
    const t = await at(host);
    const m = await metadata(t, rk);
    const chapters = (m.Chapter ?? []).map((ch) => ({ title: ch.tag ?? "", startSeconds: Math.round((ch.startTimeOffset ?? 0) / 1000) }));
    const out: Detail = { item: item(t, m), description: m.summary || null, category: m.Genre?.[0]?.tag ?? null, chapters: chapters.length > 1 ? chapters : [] };
    // why: year and genres sit on Detail for a work (API 2.8.0); an older host ignores fields it does not know
    if (m.type === "movie") {
      out.year = m.year ?? null;
      out.genres = (m.Genre ?? []).map((g) => g.tag);
    }
    const similar = await api(t, `/library/metadata/${encodeURIComponent(rk)}/similar`).catch(() => ({ Metadata: [] }));
    const related = (similar.Metadata ?? []).map((x) => item(t, x));
    if (related.length) out.related = related;
    return out;
  },

  async series(id) {
    const [host, rk] = splitId(id);
    const t = await at(host);
    const m = await metadata(t, rk);
    const music = m.type === "album" || m.playlistType === "audio";
    if (!isSeries(m)) throw new Error(`plex: ${m.title} is not a series`);
    const base = {
      id,
      title: m.title,
      url: `${t.base}/library/metadata/${rk}`,
      poster: image(t, m.thumb),
      banner: m.art ? `${t.base}/photo/:/transcode?width=1280&height=720&minSize=1&url=${encodeURIComponent(m.art)}&${tokenQuery(t)}` : null,
      description: m.summary || null,
      genres: (m.Genre ?? []).map((g) => g.tag),
      year: m.year ?? null,
    };
    if (m.type === "playlist") {
      return { ...base, type: music ? "music" : "video", sections: [{ id: TRACKS, title: "Items", entryCount: m.leafCount ?? null }], entryLabel: music ? "track" : "episode" };
    }
    if (music) {
      const creator = m.parentRatingKey && m.parentTitle ? { id: `${t.host}/${m.parentRatingKey}`, name: m.parentTitle } : null;
      return { ...base, type: "music", creator, sections: [{ id: TRACKS, title: "Tracks", entryCount: m.leafCount ?? null }], entryLabel: "track" };
    }
    const seasons = (await api(t, `/library/metadata/${encodeURIComponent(rk)}/children`)).Metadata ?? [];
    const sections = seasons.map((s) => ({ id: s.ratingKey, title: s.title, number: s.index ?? null, entryCount: s.leafCount ?? null, thumbnail: image(t, s.thumb) }));
    return { ...base, type: "video", sections, sectionLabel: "season", entryLabel: "episode" };
  },

  async section(seriesId, sectionId, cursor) {
    const [host, rk] = splitId(seriesId);
    const t = await at(host);
    const path = sectionId === TRACKS
      ? ((await metadata(t, rk)).type === "playlist" ? `/playlists/${encodeURIComponent(rk)}/items` : `/library/metadata/${encodeURIComponent(rk)}/children`)
      : `/library/metadata/${encodeURIComponent(sectionId)}/children`;
    const p = await paged(t, path, cursor);
    return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
  },

  async creator(id) {
    const [host, rk] = splitId(id);
    const t = await at(host);
    const m = await metadata(t, rk);
    return { id, name: m.title, url: `${t.base}/library/metadata/${rk}`, avatar: image(t, m.thumb), description: m.summary || null };
  },

  async uploads(creatorId, cursor) {
    const [host, rk] = splitId(creatorId);
    const t = await at(host);
    const p = await paged(t, `/library/metadata/${encodeURIComponent(rk)}/children`, cursor);
    return { items: p.metas.map((m) => item(t, m)), nextCursor: p.next };
  },

  async streams(id) {
    const [host, rk] = splitId(id);
    const t = await at(host);
    const m = await metadata(t, rk);
    const medias = m.Media ?? [];
    const audio = isMusic(m);
    const streams: Stream[] = [];
    for (const media of medias) {
      const part = media.Part?.[0];
      if (!part) continue;
      const container = part.container ?? media.container ?? "";
      streams.push({
        url: `${t.base}${part.key}?${tokenQuery(t)}`,
        kind: audio ? "audio-only" : "progressive",
        mimeType: MIME[container] ?? null,
        height: media.height ?? null,
        label: audio ? container.toUpperCase() : [media.videoResolution, container].filter(Boolean).join(" "),
      });
    }
    if (streams.length === 0) throw new Error(`plex: ${m.title} has no playable file`);
    const path = encodeURIComponent(`/library/metadata/${rk}`);
    const common = `path=${path}&mediaIndex=0&partIndex=0&offset=0&directPlay=0&X-Plex-Platform=tyba&X-Plex-Client-Identifier=${clientId()}&session=tyba-${Date.now().toString(36)}&${tokenQuery(t)}`;
    if (audio) {
      streams.push({ url: `${t.base}/music/:/transcode/universal/start.mp3?${common}&protocol=http&directStream=0&maxAudioBitrate=192`, kind: "audio-only", mimeType: "audio/mpeg", label: "MP3 192 kbps" });
    } else {
      // why: the transcoder's playlists reference each other relatively, so the token also rides along as a player header
      streams.push({ url: `${t.base}/video/:/transcode/universal/start.m3u8?${common}&protocol=hls&directStream=1&fastSeek=1&maxVideoBitrate=8000`, kind: "hls", mimeType: "application/vnd.apple.mpegurl", label: "Transcoded" });
    }
    // why: only sidecar subtitles have a key; embedded ones are burned or muxed by the transcoder
    const subtitles = (medias[0]?.Part?.[0]?.Stream ?? [])
      .filter((s) => s.streamType === 3 && s.key)
      .map((s) => ({
        url: `${t.base}${s.key}?${tokenQuery(t)}`,
        language: s.languageTag ?? s.languageCode ?? "und",
        label: s.extendedDisplayTitle ?? s.displayTitle ?? s.language ?? null,
        format: s.format ?? s.codec ?? null,
      }));
    return { streams, subtitles, playerHeaders: { "X-Plex-Token": t.token, "X-Plex-Client-Identifier": clientId() } };
  },
};
