import manifest from "../manifest.json";
import { stripTags } from "../../../lib/plain";

// why: the user's own Audiobookshelf server. The token is a setting; every call reads it afresh. Stream and cover URLs carry the
// token as a query, because the player and the image cache do not send the Authorization header.
const UA = `tyba-official-extensions/${manifest.version} (audiobookshelf)`;
const PAGE = 30;
const ITEM = /^[A-Za-z0-9_-]{1,80}$/;
const EPISODE = /^([A-Za-z0-9_-]{1,80})\/([A-Za-z0-9_-]{1,80})$/;
const TRACK = /^([A-Za-z0-9_-]{1,80})\/t([1-9]\d{0,4})$/;

type Raw = Record<string, any>;
interface Config { server: string; token: string }

function config(): Config {
  const server = settings.get("server")?.trim().replace(/\/+$/, "");
  const token = settings.get("token")?.trim();
  if (!server || !token) throw new Error("Audiobookshelf: set the server address and API token in this extension's settings");
  if (!/^https?:\/\/[^/]/i.test(server)) throw new Error(`Audiobookshelf: the server address must start with http:// or https://, got ${server}`);
  return { server, token };
}

const auth = (c: Config) => ({ Authorization: `Bearer ${c.token}`, "User-Agent": UA, Accept: "application/json" });

async function call<T = Raw>(c: Config, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await http.fetch(c.server + path, {
    method: init.method ?? "GET",
    headers: { ...auth(c), ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : null,
  });
  if (r.status === 401) throw new Error("Audiobookshelf: the API token was refused");
  if (r.status === 404) throw new Error("Audiobookshelf: not found");
  if (r.status < 200 || r.status >= 300) throw new Error(`Audiobookshelf: HTTP ${r.status}`);
  // why: some writes answer the plain text "OK" rather than JSON
  if (!r.body || r.body === "OK") return {} as T;
  return JSON.parse(r.body) as T;
}

const mediaUrl = (c: Config, path: string) => `${c.server}${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(c.token)}`;
const coverUrl = (c: Config, id: string, coverPath: unknown) => (coverPath ? mediaUrl(c, `/api/items/${id}/cover`) : null);

function metaOf(item: Raw): Raw {
  return item.media?.metadata ?? {};
}

function narratorsOf(item: Raw): string[] {
  const m = metaOf(item);
  if (Array.isArray(m.narrators) && m.narrators.length) return m.narrators.map(String);
  return m.narratorName ? String(m.narratorName).split(/,\s*/).filter(Boolean) : [];
}

function authorOf(item: Raw): CreatorRef | null {
  const m = metaOf(item);
  const name = m.authorName || m.authors?.[0]?.name || (item.mediaType === "podcast" ? m.title : null);
  return name ? { id: String(name), name: String(name) } : null;
}

function seconds(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A library item as a tyba item. Podcasts are series cards; books with audio are audiobooks. */
export function toItem(c: Config, item: Raw): Item | null {
  if (!ITEM.test(String(item.id ?? ""))) return null;
  const m = metaOf(item);
  const podcast = item.mediaType === "podcast";
  const audio = Number(item.media?.numAudioFiles ?? item.media?.numTracks ?? 0) > 0 || Number(item.media?.duration ?? 0) > 0;
  if (!podcast && !audio) return null;
  const out: Item = {
    id: String(item.id),
    type: podcast ? "podcast" : "audiobook",
    title: String(m.title ?? item.id),
    url: `${c.server}/item/${item.id}`,
    creator: authorOf(item),
    thumbnail: coverUrl(c, String(item.id), item.media?.coverPath),
    durationSeconds: seconds(item.media?.duration),
    publishedAtMillis: Number(item.addedAt) || null,
    language: m.language ?? null,
    narrators: podcast ? [] : narratorsOf(item),
  };
  if (podcast) out.kind = "series";
  return out;
}

function tracksOf(item: Raw): Raw[] {
  return (Array.isArray(item.media?.tracks) ? item.media.tracks : []).filter((t: Raw) => t.contentUrl);
}

function episodeItem(c: Config, show: Raw, ep: Raw): Item {
  return {
    id: `${show.id}/${ep.id}`,
    type: "podcast",
    title: String(ep.title ?? ep.id),
    url: `${c.server}/item/${show.id}`,
    creator: { id: String(show.id), name: String(metaOf(show).title ?? show.id) },
    thumbnail: coverUrl(c, String(show.id), show.media?.coverPath),
    durationSeconds: seconds(ep.duration),
    publishedAtMillis: Number(ep.publishedAt) || null,
    entry: { seriesId: String(show.id), seriesTitle: String(metaOf(show).title ?? show.id) },
  };
}

async function libraries(c: Config): Promise<Raw[]> {
  return (await call<{ libraries?: Raw[] }>(c, "/api/libraries")).libraries ?? [];
}

async function libraryItems(c: Config, libraryId: string, cursor: string | null): Promise<Page<Item>> {
  const page = cursor ? Number(cursor) : 0;
  if (!Number.isInteger(page) || page < 0) throw new Error("Audiobookshelf: bad page cursor");
  const body = await call<{ results?: Raw[]; total?: number }>(c, `/api/libraries/${libraryId}/items?limit=${PAGE}&page=${page}&sort=addedAt&desc=1&minified=1`);
  const items = (body.results ?? []).map((it) => toItem(c, it)).filter((it): it is Item => it !== null);
  const next = (page + 1) * PAGE < Number(body.total ?? 0) ? String(page + 1) : null;
  return { items, nextCursor: next };
}

async function itemOf(c: Config, id: string): Promise<Raw> {
  if (!ITEM.test(id)) throw new Error(`Audiobookshelf: bad item id ${id}`);
  return call(c, `/api/items/${id}?expanded=1`);
}

function partAt(tracks: Raw[], currentTime: number): { partId: string; positionSeconds: number } | null {
  if (!tracks.length) return null;
  let hit = tracks[0];
  for (const t of tracks) {
    if (currentTime + 0.05 >= Number(t.startOffset ?? 0)) hit = t;
  }
  return { partId: `t${hit.index}`, positionSeconds: Math.max(0, currentTime - Number(hit.startOffset ?? 0)) };
}

const extension: Extension = {
  async feeds() {
    const c = config();
    const libs = await libraries(c);
    const sections: FeedSection[] = [{ id: "continue", title: "Continue listening", type: "audiobook" }];
    for (const lib of libs) {
      sections.push({
        id: `lib:${lib.id}`,
        title: String(lib.name ?? lib.id),
        type: lib.mediaType === "podcast" ? "podcast" : "audiobook",
      });
    }
    return sections;
  },

  async feed(cursor, section) {
    const c = config();
    const id = section ?? "continue";
    if (id === "continue") {
      const libs = await libraries(c);
      const items: Item[] = [];
      for (const lib of libs) {
        const shelves = await call<Raw[]>(c, `/api/libraries/${lib.id}/personalized`);
        const shelf = (Array.isArray(shelves) ? shelves : []).find((s) => s.id === "continue-listening" || s.id === "continue-listening-podcast");
        for (const ent of shelf?.entities ?? []) {
          const item = toItem(c, ent.libraryItem ?? ent);
          if (item && !items.some((x) => x.id === item.id)) items.push(item);
        }
      }
      return { items, nextCursor: null };
    }
    if (!id.startsWith("lib:")) throw new Error(`Audiobookshelf: unknown feed ${id}`);
    return libraryItems(c, id.slice(4), cursor);
  },

  async search(query, cursor) {
    const c = config();
    const q = query.trim();
    if (!q) return { items: [], nextCursor: null };
    if (cursor) throw new Error("Audiobookshelf: search is one page");
    const libs = await libraries(c);
    const items: Item[] = [];
    for (const lib of libs) {
      const body = await call<Raw>(c, `/api/libraries/${lib.id}/search?q=${encodeURIComponent(q)}`);
      const rows = [...(body.book ?? []), ...(body.podcast ?? [])];
      for (const row of rows) {
        const item = toItem(c, row.libraryItem ?? row);
        if (item) items.push(item);
      }
    }
    return { items, nextCursor: null };
  },

  async series(id) {
    const c = config();
    const show = await itemOf(c, id);
    if (show.mediaType !== "podcast") throw new Error("Audiobookshelf: not a podcast");
    return {
      id,
      title: String(metaOf(show).title ?? id),
      url: `${c.server}/item/${id}`,
      poster: coverUrl(c, id, show.media?.coverPath),
      description: stripTags(String(metaOf(show).description ?? "")).trim() || null,
      type: "podcast",
      sections: [{ id: "episodes", title: "Episodes", entryCount: (show.media?.episodes ?? []).length }],
      entryLabel: "episode",
    };
  },

  async section(seriesId, sectionId, cursor) {
    if (sectionId !== "episodes") throw new Error(`Audiobookshelf: no section ${sectionId}`);
    const c = config();
    const show = await itemOf(c, seriesId);
    const episodes = [...(show.media?.episodes ?? [])].sort((a: Raw, b: Raw) => Number(b.publishedAt ?? 0) - Number(a.publishedAt ?? 0));
    const start = cursor ? Number(cursor) : 0;
    const slice = episodes.slice(start, start + PAGE).map((ep: Raw) => episodeItem(c, show, ep));
    return { items: slice, nextCursor: start + PAGE < episodes.length ? String(start + PAGE) : null };
  },

  async detail(id) {
    const c = config();
    const ep = EPISODE.exec(id);
    if (ep) {
      const show = await itemOf(c, ep[1]);
      const episode = (show.media?.episodes ?? []).find((e: Raw) => String(e.id) === ep[2]);
      if (!episode) throw new Error("Audiobookshelf: not found");
      return { item: episodeItem(c, show, episode), description: stripTags(String(episode.description ?? "")).trim() || null };
    }
    const item = await itemOf(c, id);
    const card = toItem(c, item);
    if (!card) throw new Error("Audiobookshelf: this item has no audio");
    const detail: Detail = {
      item: card,
      description: stripTags(String(metaOf(item).description ?? metaOf(item).descriptionPlain ?? "")).trim() || null,
      category: Array.isArray(metaOf(item).genres) && metaOf(item).genres[0] ? String(metaOf(item).genres[0]) : null,
      narrators: narratorsOf(item),
    };
    if (item.mediaType !== "podcast") {
      const tracks = tracksOf(item);
      if (!tracks.length) throw new Error("Audiobookshelf: this book has no audio files");
      detail.parts = tracks.map((t) => ({ id: `${id}/t${t.index}`, title: String(t.title ?? `Track ${t.index}`), durationSeconds: seconds(t.duration) }));
      detail.partsKind = "parts";
    }
    return detail;
  },

  async streams(id) {
    const c = config();
    const track = TRACK.exec(id);
    const ep = EPISODE.exec(id);
    if (track) {
      const session = await call<Raw>(c, `/api/items/${track[1]}/play`, { method: "POST", body: { deviceInfo: { clientName: "tyba", clientVersion: manifest.version }, forceDirectPlay: true, supportedMimeTypes: ["audio/mpeg", "audio/mp4", "audio/flac", "audio/ogg"] } });
      const hit = (session.audioTracks ?? []).find((t: Raw) => String(t.index) === track[2]);
      if (!hit?.contentUrl) throw new Error("Audiobookshelf: this chapter has no audio file");
      return { streams: [{ url: mediaUrl(c, String(hit.contentUrl)), kind: "audio-only", mimeType: hit.mimeType ?? "audio/mpeg" }], playerHeaders: auth(c) };
    }
    if (ep) {
      const session = await call<Raw>(c, `/api/items/${ep[1]}/play/${ep[2]}`, { method: "POST", body: { deviceInfo: { clientName: "tyba", clientVersion: manifest.version }, forceDirectPlay: true, supportedMimeTypes: ["audio/mpeg", "audio/mp4", "audio/flac", "audio/ogg"] } });
      const streams = (session.audioTracks ?? []).map((t: Raw) => ({ url: mediaUrl(c, String(t.contentUrl)), kind: "audio-only" as const, mimeType: t.mimeType ?? "audio/mpeg" }));
      if (!streams.length) throw new Error("Audiobookshelf: this episode has no audio file");
      return { streams, playerHeaders: auth(c) };
    }
    throw new Error("Audiobookshelf: play a chapter or an episode");
  },

  async progress(itemId) {
    const c = config();
    if (!ITEM.test(itemId)) return null;
    try {
      const p = await call<Raw>(c, `/api/me/progress/${itemId}`);
      const item = await itemOf(c, itemId);
      const at = partAt(tracksOf(item), Number(p.currentTime ?? 0));
      return {
        partId: at ? `${itemId}/${at.partId}` : null,
        positionSeconds: at?.positionSeconds ?? Number(p.currentTime ?? 0),
        updatedAtMillis: Number(p.lastUpdate) || Date.now(),
      };
    } catch (e) {
      if (e instanceof Error && /not found/.test(e.message)) return null;
      throw e;
    }
  },

  async setProgress(itemId, partId, positionSeconds, finished) {
    const c = config();
    const item = await itemOf(c, itemId);
    const tracks = tracksOf(item);
    const track = TRACK.exec(partId);
    const hit = track ? tracks.find((t) => String(t.index) === track[2]) : tracks[0];
    if (!hit) throw new Error("Audiobookshelf: bad chapter id");
    const duration = Number(item.media?.duration ?? 0);
    const currentTime = finished ? Number(hit.startOffset ?? 0) + Number(hit.duration ?? 0) : Number(hit.startOffset ?? 0) + Math.max(0, positionSeconds);
    const done = Boolean(finished && duration > 0 && currentTime + 0.5 >= duration);
    // why: sending isFinished false on a finished book makes the server zero currentTime; omit it unless the whole book is done
    const body: Raw = { duration, currentTime, progress: duration > 0 ? Math.min(1, currentTime / duration) : 0 };
    if (done) body.isFinished = true;
    await call(c, `/api/me/progress/${itemId}`, { method: "PATCH", body });
  },
};

globalThis.extension = extension;
