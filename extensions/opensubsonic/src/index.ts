import manifest from "../manifest.json";
import { md5 } from "./md5";

const PAGE = 30;
const TRACKS = "tracks";
const API_VERSION = "1.16.1";

interface SsArtistRef { id: string; name: string }
interface SsSong {
  id: string;
  title: string;
  album?: string;
  albumId?: string;
  artist?: string;
  artistId?: string;
  track?: number;
  year?: number;
  genre?: string;
  created?: string;
  duration?: number;
  bitRate?: number;
  suffix?: string;
  contentType?: string;
  coverArt?: string;
  discNumber?: number;
  isDir?: boolean;
}
interface SsAlbum {
  id: string;
  name?: string;
  title?: string;
  artist?: string;
  artistId?: string;
  year?: number;
  genre?: string;
  created?: string;
  songCount?: number;
  coverArt?: string;
  song?: SsSong[];
}
interface SsArtist { id: string; name: string; coverArt?: string; artistImageUrl?: string; album?: SsAlbum[] }
interface Reply {
  status: string;
  type?: string;
  error?: { code: number; message?: string };
  openSubsonicExtensions?: { name: string }[];
  albumList2?: { album?: SsAlbum[] };
  starred2?: { album?: SsAlbum[]; song?: SsSong[] };
  searchResult3?: { album?: SsAlbum[]; song?: SsSong[] };
  artist?: SsArtist;
  artistInfo2?: { biography?: string };
  album?: SsAlbum;
  song?: SsSong;
}
interface Config { server: string; username: string; secret: string }

// why: the host gives no way to ask for the user's login, so every call reads the settings afresh and a changed setting takes effect at once
function config(): Config {
  const server = settings.get("server")?.trim().replace(/\/+$/, "");
  const username = settings.get("username")?.trim() ?? "";
  const secret = settings.get("secret");
  if (!server || !secret) throw new Error("OpenSubsonic: set the server address and the password or API key in this extension's settings");
  if (!/^https?:\/\/[^/]/i.test(server)) throw new Error(`OpenSubsonic: the server address must start with http:// or https://, got ${server}`);
  return { server, username, secret };
}

// why: the salt of the token login only has to differ per install; keeping it makes every cover and stream URL stable, so the host's image cache works
function salt(): string {
  let s = store.get("salt");
  if (!s) {
    s = Array.from({ length: 12 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    store.set("salt", s);
  }
  return s;
}

// why: a user name means password login (token t = md5(password + salt s), the password itself never leaves); no user name means the secret is an API key, which OpenSubsonic forbids sending together with u/t/s
function auth(c: Config): string {
  const common = `v=${API_VERSION}&c=tyba&f=json`;
  if (!c.username) return `apiKey=${encodeURIComponent(c.secret)}&${common}`;
  const s = salt();
  return `u=${encodeURIComponent(c.username)}&t=${md5(c.secret + s)}&s=${s}&${common}`;
}

function url(c: Config, endpoint: string, params: Record<string, string | number | undefined> = {}): string {
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return `${c.server}/rest/${endpoint}?${[...q, auth(c)].join("&")}`;
}

const ERRORS: Record<number, string> = {
  40: "the server refused the user name or password",
  41: "the server does not take token login for this user (try an API key)",
  42: "the server does not support this way of signing in",
  43: "the server got two ways of signing in at once",
  44: "the server refused the API key",
  70: "not found",
};

async function failure(c: Config, endpoint: string, code: number, message?: string): Promise<Error> {
  let hint = ERRORS[code] ?? message ?? "error";
  if (!c.username && (code === 10 || code === 40 || code === 44)) hint = "the server refused the API key: enter a user name, or paste a valid API key";
  // why: getOpenSubsonicExtensions tells an old server without API keys apart from a wrong key
  if (!c.username && (code === 10 || (code >= 40 && code <= 44))) {
    try {
      const r = await http.get(url(c, "getOpenSubsonicExtensions"));
      const names = (JSON.parse(r.body)["subsonic-response"] as Reply).openSubsonicExtensions?.map((e) => e.name) ?? [];
      if (!names.includes("apiKeyAuthentication")) hint = "this server has no API key sign-in: enter a user name and password instead";
    } catch {
      // why: the hint is a courtesy, the original error stands
    }
  }
  return new Error(`OpenSubsonic ${endpoint}: ${hint}`);
}

async function call(c: Config, endpoint: string, params: Record<string, string | number | undefined> = {}): Promise<Reply> {
  const res = await http.get(url(c, endpoint, params));
  if (res.status !== 200) throw new Error(`OpenSubsonic ${endpoint}: HTTP ${res.status}`);
  let reply: Reply;
  try {
    reply = JSON.parse(res.body)["subsonic-response"] as Reply;
  } catch {
    throw new Error(`OpenSubsonic ${endpoint}: the server did not answer with JSON; is the address a Subsonic server?`);
  }
  serverType = reply?.type ?? serverType;
  if (!reply || reply.status !== "ok") throw await failure(c, endpoint, reply?.error?.code ?? 0, reply?.error?.message);
  return reply;
}

// why: the server's address is part of every id, so a call knows which server an id belongs to (jellyfin's convention); a Subsonic id never holds a slash, the address does
const makeId = (c: Config, raw: string) => `${c.server}/${raw}`;
function rawId(c: Config, id: string): string {
  const i = id.lastIndexOf("/");
  if (i < 1) throw new Error(`OpenSubsonic: bad id ${id}`);
  if (id.slice(0, i) !== c.server) throw new Error(`OpenSubsonic: ${id} belongs to another server than the one set in the settings`);
  return id.slice(i + 1);
}

// why: every answer names the server software; Navidrome's web UI has a page for an album and an artist, any other server has no web page per item, so its link is the server's address
let serverType = "";
const webUrl = (c: Config, kind: "album" | "artist", raw?: string) => (serverType === "navidrome" && raw ? `${c.server}/app/#/${kind}/${raw}/show` : c.server);

// why: getCoverArt wants credentials like every other call, so the cover URL carries them (the same token every time, so it caches)
const cover = (c: Config, id?: string) => (id ? url(c, "getCoverArt", { id, size: 480 }) : null);

function published(x: { created?: string; year?: number }): number | null {
  const t = Date.parse(x.created ?? "");
  if (!Number.isNaN(t)) return t;
  return x.year ? Date.UTC(x.year, 0, 1) : null;
}

const creatorOf = (c: Config, x: { artist?: string; artistId?: string }): CreatorRef | null => (x.artistId && x.artist ? { id: makeId(c, x.artistId), name: x.artist } : null);

function toSong(c: Config, s: SsSong, withEntry = false): Item {
  return {
    id: makeId(c, s.id),
    type: "music",
    kind: "media",
    title: s.title,
    url: webUrl(c, "album", s.albumId),
    creator: creatorOf(c, s),
    thumbnail: cover(c, s.coverArt),
    durationSeconds: s.duration ?? null,
    publishedAtMillis: published(s),
    entry: withEntry && s.albumId ? { seriesId: makeId(c, s.albumId), seriesTitle: s.album ?? "", sectionId: TRACKS, section: null, number: s.track ?? null } : null,
  };
}

// why: an album is a series of tracks, not a playlist: a playlist() page is reachable only from a creator or a pasted link, while a series card opens from any feed or search result
function toAlbum(c: Config, a: SsAlbum): Item {
  return {
    id: makeId(c, a.id),
    type: "music",
    kind: "series",
    title: a.name ?? a.title ?? "",
    url: webUrl(c, "album", a.id),
    creator: creatorOf(c, a),
    thumbnail: cover(c, a.coverArt),
    durationSeconds: null,
    publishedAtMillis: published(a),
  };
}

// why: a folder-based server (Subsonic's getMusicDirectory) can list a directory among the songs; only playable entries are shown
const songs = (list?: SsSong[]) => (list ?? []).filter((s) => !s.isDir);

const FEEDS: FeedSection[] = [
  { id: "newest", title: "Newest albums" },
  { id: "recent", title: "Recently played" },
  { id: "random", title: "Random albums" },
  { id: "starred", title: "Starred" },
];

const feeds = async (): Promise<FeedSection[]> => FEEDS;

async function feed(cursor: string | null, section?: string | null): Promise<Page<Item>> {
  const c = config();
  const id = section ?? FEEDS[0].id;
  if (!FEEDS.some((f) => f.id === id)) throw new Error(`OpenSubsonic: no feed ${id}`);
  if (id === "starred") {
    const r = (await call(c, "getStarred2")).starred2;
    return { items: [...(r?.album ?? []).map((a) => toAlbum(c, a)), ...songs(r?.song).map((s) => toSong(c, s, true))], nextCursor: null };
  }
  const start = cursor ? Number(cursor) : 0;
  const albums = (await call(c, "getAlbumList2", { type: id, size: PAGE, offset: start })).albumList2?.album ?? [];
  // why: the server draws a new random list on every request, so a second page would repeat the first
  // why: a server may cap the page below the size asked for (Ampache does), so only an empty page ends the list
  return { items: albums.map((a) => toAlbum(c, a)), nextCursor: id !== "random" && albums.length > 0 ? String(start + albums.length) : null };
}

async function search(query: string, cursor: string | null): Promise<Page<Item>> {
  const c = config();
  // why: albums and songs page separately, and a server may return fewer than asked, so the cursor holds both offsets and only two empty lists end the search
  const [ao, so] = (cursor ?? "0:0").split(":").map(Number);
  const r = (await call(c, "search3", { query, artistCount: 0, albumCount: PAGE, albumOffset: ao, songCount: PAGE, songOffset: so })).searchResult3;
  const albums = r?.album ?? [];
  const raw = r?.song ?? [];
  return { items: [...albums.map((a) => toAlbum(c, a)), ...songs(raw).map((s) => toSong(c, s, true))], nextCursor: albums.length + raw.length > 0 ? `${ao + albums.length}:${so + raw.length}` : null };
}

async function detail(id: string): Promise<Detail> {
  const c = config();
  const s = (await call(c, "getSong", { id: rawId(c, id) })).song;
  if (!s) throw new Error(`OpenSubsonic: no song ${id}`);
  const lines = [s.album ? `Album: ${s.album}` : "", s.year ? `Year: ${s.year}` : "", s.genre ? `Genre: ${s.genre}` : ""].filter(Boolean);
  return { item: toSong(c, s, true), description: lines.length ? lines.join("\n") : null, category: s.genre ?? null };
}

async function series(id: string): Promise<Series> {
  const c = config();
  const a = (await call(c, "getAlbum", { id: rawId(c, id) })).album;
  if (!a) throw new Error(`OpenSubsonic: no album ${id}`);
  const poster = cover(c, a.coverArt);
  return {
    id,
    title: a.name ?? a.title ?? "",
    url: webUrl(c, "album", a.id),
    poster,
    genres: a.genre ? [a.genre] : [],
    year: a.year ?? null,
    creator: creatorOf(c, a),
    type: "music",
    sections: [{ id: TRACKS, title: "Tracks", number: 1, entryCount: a.songCount ?? a.song?.length ?? null, thumbnail: poster }],
    sectionLabel: "part",
    entryLabel: "track",
  };
}

async function section(seriesId: string, sectionId: string): Promise<Page<Item>> {
  const c = config();
  if (sectionId !== TRACKS) throw new Error(`OpenSubsonic: no section ${sectionId}`);
  const a = (await call(c, "getAlbum", { id: rawId(c, seriesId) })).album;
  return { items: songs(a?.song).map((s) => toSong(c, { ...s, albumId: s.albumId ?? a?.id, album: s.album ?? a?.name }, true)), nextCursor: null };
}

// why: one pass can leave a tag behind ("<scr<b>ipt>"), so strip until the text stops changing, then drop any lone angle bracket
function stripTags(t: string): string {
  let prev: string;
  do {
    prev = t;
    t = t.replace(/<[^<>]*>/g, "");
  } while (t !== prev);
  return t.replace(/[<>]/g, "").trim();
}

async function creator(id: string): Promise<Creator> {
  const c = config();
  const raw = rawId(c, id);
  const a = (await call(c, "getArtist", { id: raw })).artist;
  if (!a) throw new Error(`OpenSubsonic: no artist ${id}`);
  let bio: string | null = null;
  try {
    // why: the biography comes from the server's own lookup and is optional; servers without it answer with an error
    bio = stripTags((await call(c, "getArtistInfo2", { id: raw })).artistInfo2?.biography ?? "") || null;
  } catch {
    bio = null;
  }
  return { id, name: a.name, url: webUrl(c, "artist", raw), avatar: cover(c, a.coverArt) ?? a.artistImageUrl ?? null, description: bio };
}

async function uploads(creatorId: string, cursor: string | null): Promise<Page<Item>> {
  const c = config();
  const a = (await call(c, "getArtist", { id: rawId(c, creatorId) })).artist;
  const all = a?.album ?? [];
  const start = cursor ? Number(cursor) : 0;
  const next = start + PAGE;
  return { items: all.slice(start, next).map((x) => toAlbum(c, { ...x, artist: x.artist ?? a?.name, artistId: x.artistId ?? a?.id })), nextCursor: next < all.length ? String(next) : null };
}

const MIME: Record<string, string> = { mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav" };

async function streams(id: string): Promise<Streams> {
  const c = config();
  const raw = rawId(c, id);
  const s = (await call(c, "getSong", { id: raw })).song;
  if (!s) throw new Error(`OpenSubsonic: no song ${id}`);
  const mime = s.contentType ?? (s.suffix ? MIME[s.suffix.toLowerCase()] : undefined) ?? null;
  return {
    streams: [
      // why: format=raw asks for the file as it is; without it a server set to transcode would re-encode it
      { url: url(c, "stream", { id: raw, format: "raw" }), kind: "audio-only", mimeType: mime, bitrate: s.bitRate ? s.bitRate * 1000 : null, label: "Original" },
      // why: a fallback for a player that cannot read the original (a FLAC or Opus file); the server needs ffmpeg for it
      { url: url(c, "stream", { id: raw, format: "mp3", maxBitRate: 192 }), kind: "audio-only", mimeType: "audio/mpeg", bitrate: 192000, label: "MP3 192 kbps" },
    ],
  };
}

globalThis.extension = { search, feeds, feed, creator, uploads, detail, series, section, streams };
