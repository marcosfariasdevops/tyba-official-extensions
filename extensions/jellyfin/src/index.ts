import manifest from "../manifest.json";

const PAGE = 30;
const SEARCH_TYPES = "Movie,Series,Episode,MusicAlbum,Audio,MusicVideo";
const TRACKS = "tracks";
const PLAYLIST_ITEMS = "items";

interface JfRef { Id: string; Name: string }
interface JfStream { Index: number; Type: string; Codec?: string; Language?: string; DisplayTitle?: string; Title?: string; IsTextSubtitleStream?: boolean; Height?: number }
interface JfSource { Id: string; Name?: string; Container?: string; Bitrate?: number; MediaStreams?: JfStream[]; TranscodingUrl?: string }
interface JfItem {
  Id: string;
  Name: string;
  Type: string;
  Overview?: string;
  Genres?: string[];
  People?: { Name: string; Type?: string }[];
  RunTimeTicks?: number;
  PremiereDate?: string;
  DateCreated?: string;
  ProductionYear?: number;
  ImageTags?: { Primary?: string };
  BackdropImageTags?: string[];
  SeriesId?: string;
  SeriesName?: string;
  SeriesPrimaryImageTag?: string;
  SeasonId?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  Status?: string;
  ChildCount?: number;
  Album?: string;
  AlbumId?: string;
  AlbumPrimaryImageTag?: string;
  AlbumArtist?: string;
  ArtistItems?: JfRef[];
  AlbumArtists?: JfRef[];
  Chapters?: { StartPositionTicks: number; Name?: string }[];
  MediaSources?: JfSource[];
  MediaType?: string;
}
interface JfList { Items: JfItem[]; TotalRecordCount: number; StartIndex?: number }
interface JfView { Id: string; Name: string; CollectionType?: string }
interface Session { token: string; userId: string }
interface Config { server: string; username: string; password: string }

// why: the host gives no way to ask for the user's login, so every call reads the three settings afresh and a changed setting takes effect at once
function config(): Config {
  const server = settings.get("server")?.trim().replace(/\/+$/, "");
  const username = settings.get("username")?.trim();
  const password = settings.get("password");
  if (!server || !username || !password) throw new Error("Jellyfin: set the server address, user name and password in this extension's settings");
  if (!/^https?:\/\/[^/]/i.test(server)) throw new Error(`Jellyfin: the server address must start with http:// or https://, got ${server}`);
  return { server, username, password };
}

// why: Jellyfin lists this id under the user's devices, so it must survive restarts; no crypto global is assumed in the sandbox
function deviceId(): string {
  let id = store.get("deviceId");
  if (!id) {
    id = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    store.set("deviceId", id);
  }
  return id;
}

const authHeader = (token?: string) =>
  `MediaBrowser Client="tyba", Device="tyba", DeviceId="${deviceId()}", Version="${manifest.version}"${token ? `, Token="${token}"` : ""}`;

// why: only the token and user id are kept, never the password, and per server+user so changing either setting does not reuse a stranger's token
const sessionKey = (c: Config) => `auth:${c.server}|${c.username}`;

// why: feeds() fires two calls at once on a cold start; they must share one sign-in rather than open two sessions on the server
let signing: Promise<Session> | null = null;
function login(c: Config): Promise<Session> {
  signing ??= signIn(c).finally(() => { signing = null; });
  return signing;
}

async function signIn(c: Config): Promise<Session> {
  const res = await http.fetch(`${c.server}/Users/AuthenticateByName`, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ Username: c.username, Pw: c.password }),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Jellyfin: the server refused the user name or password");
  if (res.status !== 200) throw new Error(`Jellyfin: sign-in failed, HTTP ${res.status}`);
  const d = JSON.parse(res.body) as { AccessToken: string; User: { Id: string } };
  const s = { token: d.AccessToken, userId: d.User.Id };
  store.set(sessionKey(c), JSON.stringify(s));
  return s;
}

async function session(c: Config): Promise<Session> {
  const saved = store.get(sessionKey(c));
  if (saved) {
    try {
      const s = JSON.parse(saved) as Session;
      if (s.token && s.userId) return s;
    } catch {
      // why: a damaged entry only costs one new sign-in
    }
  }
  return login(c);
}

/** `{uid}` in the path stands for the signed-in user's id. A 401 means the token was revoked or expired: sign in once more and retry once. */
async function call<T>(c: Config, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const send = (s: Session) =>
    http.fetch(`${c.server}${path.replace("{uid}", s.userId)}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: authHeader(s.token), Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : null,
    });
  let res = await send(await session(c));
  if (res.status === 401) res = await send(await login(c));
  if (res.status !== 200) throw new Error(`Jellyfin ${path.split("?")[0]}: HTTP ${res.status}`);
  return JSON.parse(res.body) as T;
}

// why: the server's address is part of every id, so a call knows which host an id belongs to (peertube's host/id convention); the address itself holds slashes, the item id never does
const makeId = (c: Config, raw: string) => `${c.server}/${raw}`;
function rawId(c: Config, id: string): string {
  const i = id.lastIndexOf("/");
  if (i < 1) throw new Error(`Jellyfin: bad id ${id}`);
  if (id.slice(0, i) !== c.server) throw new Error(`Jellyfin: ${id} belongs to another server than the one set in the settings`);
  return id.slice(i + 1);
}

const webUrl = (c: Config, raw: string) => `${c.server}/web/#/details?id=${raw}`;

// why: the image endpoints are open, so thumbnails carry no token; an episode or track without art of its own shows its series' or album's
function thumb(c: Config, it: JfItem): string | null {
  const [id, tag] = it.ImageTags?.Primary
    ? [it.Id, it.ImageTags.Primary]
    : it.AlbumPrimaryImageTag && it.AlbumId
      ? [it.AlbumId, it.AlbumPrimaryImageTag]
      : it.SeriesPrimaryImageTag && it.SeriesId
        ? [it.SeriesId, it.SeriesPrimaryImageTag]
        : [null, null];
  return id ? `${c.server}/Items/${id}/Images/Primary?maxWidth=480&tag=${tag}` : null;
}

const seconds = (ticks?: number) => (ticks ? Math.round(ticks / 1e7) : null);

function published(it: JfItem): number | null {
  // why: a film's card shows this year, and the day it was added is not its year
  const t = Date.parse(it.PremiereDate ?? (it.Type === "Movie" ? "" : it.DateCreated ?? ""));
  if (!Number.isNaN(t)) return t;
  return it.ProductionYear ? Date.UTC(it.ProductionYear, 0, 1) : null;
}

function creatorOf(c: Config, it: JfItem): CreatorRef | null {
  const a = it.ArtistItems?.[0] ?? it.AlbumArtists?.[0];
  return a ? { id: makeId(c, a.Id), name: a.Name } : null;
}

function entryOf(c: Config, it: JfItem): EntryRef | null {
  if (it.Type === "Episode" && it.SeriesId) {
    return { seriesId: makeId(c, it.SeriesId), seriesTitle: it.SeriesName ?? "", sectionId: it.SeasonId ?? null, section: it.ParentIndexNumber ?? null, number: it.IndexNumber ?? null };
  }
  if (it.Type === "Audio" && it.AlbumId) {
    return { seriesId: makeId(c, it.AlbumId), seriesTitle: it.Album ?? "", sectionId: TRACKS, section: null, number: it.IndexNumber ?? null };
  }
  return null;
}

/** null for a type this extension does not show (folders, seasons, playlists, collections). */
function toItem(c: Config, it: JfItem, withEntry = false): Item | null {
  let type: ContentType;
  let kind: ItemKind = "media";
  switch (it.Type) {
    // why: a Movie is a whole film, so the host can open its page; episodes, home videos and music videos stay ordinary media
    case "Movie": type = "video"; kind = "work"; break;
    case "Episode": case "Video": case "MusicVideo": type = "video"; break;
    case "Series": type = "video"; kind = "series"; break;
    case "Audio": type = "music"; break;
    // why: an album is a series of tracks, not a playlist: a playlist() page is reachable only from a creator or a pasted link, while a series card opens from any feed or search result
    case "MusicAlbum": type = "music"; kind = "series"; break;
    // why: a playlist opens as a series so a feed card can reach it; playlist() is only reachable from a creator or a link
    case "Playlist": type = it.MediaType === "Audio" ? "music" : "video"; kind = "series"; break;
    case "TvChannel": case "LiveTvChannel": type = "live"; break;
    default: return null;
  }
  return {
    id: makeId(c, it.Id),
    type,
    kind,
    title: it.Name,
    url: webUrl(c, it.Id),
    creator: type === "music" ? creatorOf(c, it) : null,
    thumbnail: thumb(c, it),
    durationSeconds: type === "live" || kind === "series" ? null : seconds(it.RunTimeTicks),
    publishedAtMillis: published(it),
    entry: withEntry ? entryOf(c, it) : null,
  };
}

function pageOf(c: Config, d: JfList, start: number, withEntry = false): Page<Item> {
  const items = d.Items.map((it) => toItem(c, it, withEntry)).filter((x): x is Item => x !== null);
  const next = start + d.Items.length;
  return { items, nextCursor: d.Items.length > 0 && next < d.TotalRecordCount ? String(next) : null };
}

async function listItems(c: Config, query: string, cursor: string | null, withEntry = false): Promise<Page<Item>> {
  const start = cursor ? Number(cursor) : 0;
  const d = await call<JfList>(c, `${query}${query.includes("?") ? "&" : "?"}startIndex=${start}&limit=${PAGE}`);
  return pageOf(c, d, start, withEntry);
}

const getItem = (c: Config, raw: string) => call<JfItem>(c, `/Items/${raw}?userId={uid}`);

// why: a view's type decides what its cards are; Jellyfin has no "latest series" without listing recursively
const VIEW_TYPES: Record<string, string> = { movies: "Movie", tvshows: "Series", music: "MusicAlbum", musicvideos: "MusicVideo", homevideos: "Video" };

const RESUME = "resume";
const NEXT = "nextup";
const PLAYLISTS = "playlists";

async function feeds(): Promise<FeedSection[]> {
  const c = config();
  const [views, resume, next, playlists] = await Promise.all([
    call<{ Items: JfView[] }>(c, "/UserViews?userId={uid}"),
    call<JfList>(c, "/UserItems/Resume?userId={uid}&mediaTypes=Video,Audio&limit=1"),
    call<JfList>(c, "/Shows/NextUp?userId={uid}&limit=1").catch(() => ({ Items: [], TotalRecordCount: 0 })),
    call<JfList>(c, "/Items?userId={uid}&recursive=true&includeItemTypes=Playlist&limit=1").catch(() => ({ Items: [], TotalRecordCount: 0 })),
  ]);
  const sections = views.Items.map((v) => ({ id: `${v.CollectionType ?? "mixed"}:${v.Id}`, title: v.Name }));
  const head: FeedSection[] = [];
  if (resume.TotalRecordCount > 0) head.push({ id: RESUME, title: "Continue watching" });
  if (next.TotalRecordCount > 0) head.push({ id: NEXT, title: "Next up" });
  if (playlists.TotalRecordCount > 0) head.push({ id: PLAYLISTS, title: "Playlists" });
  return [...head, ...sections];
}

async function feed(cursor: string | null, section?: string | null): Promise<Page<Item>> {
  const c = config();
  const id = section ?? (await feeds())[0]?.id;
  if (!id) return { items: [], nextCursor: null };
  if (id === RESUME) return listItems(c, "/UserItems/Resume?userId={uid}&mediaTypes=Video,Audio", cursor);
  if (id === NEXT) return listItems(c, "/Shows/NextUp?userId={uid}", cursor);
  if (id === PLAYLISTS) return listItems(c, "/Items?userId={uid}&recursive=true&includeItemTypes=Playlist&sortBy=SortName", cursor);
  const i = id.indexOf(":");
  if (i < 1) throw new Error(`jellyfin: no feed ${id}`);
  const type = id.slice(0, i);
  const view = id.slice(i + 1);
  if (type === "livetv") return listItems(c, "/LiveTv/Channels?userId={uid}", cursor);
  const include = VIEW_TYPES[type];
  const scope = include ? `&recursive=true&includeItemTypes=${include}` : "";
  return listItems(c, `/Items?userId={uid}&parentId=${view}${scope}&sortBy=DateCreated&sortOrder=Descending`, cursor);
}

function describe(it: JfItem): string | null {
  const who = (type: string, max: number) => (it.People ?? []).filter((p) => p.Type === type).slice(0, max).map((p) => p.Name).join(", ");
  // why: a film's page shows Detail.year and Detail.genres itself
  const film = it.Type === "Movie";
  const lines = [
    it.Overview ?? "",
    !film && it.ProductionYear ? `Year: ${it.ProductionYear}` : "",
    !film && it.Genres?.length ? `Genres: ${it.Genres.join(", ")}` : "",
    who("Director", 5) && `Director: ${who("Director", 5)}`,
    who("Actor", 10) && `Cast: ${who("Actor", 10)}`,
  ].filter(Boolean);
  return lines.length ? lines.join("\n\n") : null;
}

async function detail(id: string): Promise<Detail> {
  const c = config();
  const it = await getItem(c, rawId(c, id));
  const item = toItem(c, it, true);
  if (!item) throw new Error(`Jellyfin: ${it.Type} items are not supported`);
  const chapters = (it.Chapters ?? []).map((ch) => ({ title: ch.Name ?? "", startSeconds: Math.round(ch.StartPositionTicks / 1e7) }));
  const out: Detail = { item, description: describe(it), category: it.Genres?.length ? it.Genres.join(" / ") : null, chapters: chapters.length > 1 ? chapters : [] };
  // why: year and genres sit on Detail for a work (API 2.8.0); an older host ignores fields it does not know
  if (it.Type === "Movie") {
    out.year = it.ProductionYear ?? null;
    out.genres = it.Genres ?? [];
  }
  const similar = await call<JfList>(c, `/Items/${rawId(c, id)}/Similar?userId={uid}&limit=12`).catch(() => ({ Items: [], TotalRecordCount: 0 }));
  const related = similar.Items.map((x) => toItem(c, x)).filter((x): x is Item => x !== null);
  if (related.length) out.related = related;
  return out;
}

async function series(id: string): Promise<Series> {
  const c = config();
  const raw = rawId(c, id);
  const it = await getItem(c, raw);
  const base = {
    id,
    title: it.Name,
    url: webUrl(c, raw),
    poster: thumb(c, it),
    description: it.Overview ?? null,
    genres: it.Genres ?? [],
    year: it.ProductionYear ?? null,
  };
  if (it.Type === "MusicAlbum") {
    return {
      ...base,
      creator: creatorOf(c, it),
      type: "music",
      sections: [{ id: TRACKS, title: "Tracks", number: 1, entryCount: it.ChildCount ?? null, thumbnail: base.poster }],
      sectionLabel: "part",
      entryLabel: "track",
    };
  }
  if (it.Type === "Playlist") {
    const music = it.MediaType === "Audio";
    return {
      ...base,
      type: music ? "music" : "video",
      sections: [{ id: PLAYLIST_ITEMS, title: "Items", number: 1, entryCount: it.ChildCount ?? null, thumbnail: base.poster }],
      sectionLabel: "part",
      entryLabel: music ? "track" : "episode",
    };
  }
  const seasons = await call<JfList>(c, `/Shows/${raw}/Seasons?userId={uid}`);
  return {
    ...base,
    banner: it.BackdropImageTags?.length ? `${c.server}/Items/${raw}/Images/Backdrop?maxWidth=1280&tag=${it.BackdropImageTags[0]}` : null,
    // why: "Continuing" and "Ended" are the only statuses Jellyfin gives; anything else says nothing
    ongoing: it.Status === "Continuing" ? true : it.Status === "Ended" ? false : null,
    type: "video",
    sections: seasons.Items.map((s) => ({ id: s.Id, title: s.Name, number: s.IndexNumber ?? null, entryCount: s.ChildCount ?? null, thumbnail: thumb(c, s) ?? base.poster })),
    sectionLabel: "season",
    entryLabel: "episode",
  };
}

async function section(seriesId: string, sectionId: string, cursor: string | null): Promise<Page<Item>> {
  const c = config();
  const raw = rawId(c, seriesId);
  if (sectionId === TRACKS) {
    return listItems(c, `/Items?userId={uid}&parentId=${raw}&includeItemTypes=Audio&sortBy=ParentIndexNumber,IndexNumber,SortName`, cursor, true);
  }
  if (sectionId === PLAYLIST_ITEMS) {
    return listItems(c, `/Playlists/${raw}/Items?userId={uid}`, cursor, true);
  }
  return listItems(c, `/Shows/${raw}/Episodes?userId={uid}&seasonId=${sectionId}`, cursor, true);
}

const search = (query: string, cursor: string | null) =>
  listItems(config(), `/Items?userId={uid}&searchTerm=${encodeURIComponent(query)}&recursive=true&includeItemTypes=${SEARCH_TYPES}`, cursor);

async function creator(id: string): Promise<Creator> {
  const c = config();
  const raw = rawId(c, id);
  const a = await getItem(c, raw);
  return { id, name: a.Name, url: webUrl(c, raw), avatar: thumb(c, a), description: a.Overview ?? null };
}

const uploads = (creatorId: string, cursor: string | null) => {
  const c = config();
  return listItems(c, `/Items?userId={uid}&artistIds=${rawId(c, creatorId)}&recursive=true&includeItemTypes=MusicAlbum&sortBy=SortName`, cursor);
};

const MIME: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mkv: "video/x-matroska", matroska: "video/x-matroska", webm: "video/webm", mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg", wav: "audio/wav", aac: "audio/aac", m4a: "audio/mp4" };
// why: Jellyfin reports a container as ffprobe's list ("mov,mp4,m4a,3gp,3g2,mj2"); the first name that maps to a MIME type is the file's
const mimeOf = (container?: string) => container?.split(",").map((x) => MIME[x]).find(Boolean) ?? null;

// why: Jellyfin names subtitle languages with ISO 639-2 codes; the host wants BCP 47
const LANG: Record<string, string> = { eng: "en", por: "pt", spa: "es", fra: "fr", fre: "fr", deu: "de", ger: "de", ita: "it", jpn: "ja", kor: "ko", zho: "zh", chi: "zh", rus: "ru", nld: "nl", dut: "nl", pol: "pl", swe: "sv", tur: "tr", ara: "ar", hin: "hi" };

async function liveStreams(c: Config, raw: string): Promise<Streams> {
  const info = await call<{ MediaSources?: JfSource[] }>(c, `/Items/${raw}/PlaybackInfo?userId={uid}&autoOpenLiveStream=true`, {
    method: "POST",
    body: { DeviceProfile: { TranscodingProfiles: [{ Container: "ts", Type: "Video", VideoCodec: "h264", AudioCodec: "aac", Protocol: "hls", Context: "Streaming" }] } },
  });
  const url = info.MediaSources?.[0]?.TranscodingUrl;
  if (!url) throw new Error("Jellyfin: the server offers no stream for this channel");
  return { streams: [{ url: `${c.server}${url}`, kind: "hls", mimeType: "application/vnd.apple.mpegurl" }], live: true };
}

async function streams(id: string): Promise<Streams> {
  const c = config();
  const raw = rawId(c, id);
  const it = await getItem(c, raw);
  if (it.Type === "TvChannel" || it.Type === "LiveTvChannel") return liveStreams(c, raw);
  const sources = it.MediaSources ?? [];
  if (sources.length === 0) throw new Error("Jellyfin: the server lists no media for this item");
  // why: read after the item call, which signs in again if the saved token had expired
  const { token, userId } = await session(c);
  const key = `ApiKey=${token}`;
  const out: Stream[] = [];
  for (const ms of sources) {
    const label = sources.length > 1 ? ms.Name ?? null : null;
    const mime = mimeOf(ms.Container);
    if (it.Type === "Audio") {
      out.push({ url: `${c.server}/Audio/${raw}/universal?userId=${userId}&deviceId=${deviceId()}&container=${ms.Container ?? "mp3"}&${key}`, kind: "audio-only", mimeType: mime, bitrate: ms.Bitrate ?? null, label });
      continue;
    }
    const height = ms.MediaStreams?.find((s) => s.Type === "Video")?.Height ?? null;
    out.push({ url: `${c.server}/Videos/${raw}/stream?static=true&mediaSourceId=${ms.Id}&${key}`, kind: "progressive", mimeType: mime, height, bitrate: ms.Bitrate ?? null, label });
    out.push({ url: `${c.server}/Videos/${raw}/master.m3u8?mediaSourceId=${ms.Id}&${key}`, kind: "hls", mimeType: "application/vnd.apple.mpegurl", label });
  }
  const first = sources[0];
  const subtitles: Subtitle[] = (first.MediaStreams ?? [])
    .filter((s) => s.Type === "Subtitle" && s.IsTextSubtitleStream === true)
    .map((s) => ({
      url: `${c.server}/Videos/${raw}/${first.Id}/Subtitles/${s.Index}/0/Stream.vtt?${key}`,
      language: s.Language ? LANG[s.Language] ?? s.Language : "und",
      label: s.DisplayTitle ?? s.Title ?? null,
      format: "vtt",
    }));
  return { streams: out, subtitles };
}

// why: only links to the user's own server are claimed; a link to any other host, or without the settings filled in, is simply not this source's
async function resolveUrl(url: string): Promise<UrlTarget | null> {
  let c: Config;
  try {
    c = config();
  } catch {
    return null;
  }
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith(`${c.server.toLowerCase()}/`)) return null;
  const m = /#!?\/?details\?(?:[^&]*&)*?id=([0-9a-fA-F]{32})/.exec(trimmed);
  if (!m) return null;
  const it = await getItem(c, m[1].toLowerCase());
  const target = toItem(c, it);
  if (!target) return null;
  return { kind: target.kind === "series" ? "series" : "item", id: target.id };
}

async function playlist(playlistId: string, cursor: string | null): Promise<Page<Item>> {
  const c = config();
  return listItems(c, `/Playlists/${rawId(c, playlistId)}/Items?userId={uid}`, cursor, true);
}

globalThis.extension = { search, feeds, feed, creator, uploads, detail, series, section, streams, resolveUrl, playlist };
