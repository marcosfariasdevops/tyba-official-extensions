import manifest from "../manifest.json";

// A starting point for an extension that reads a public JSON API. Copy it with `sh scripts/new-extension.sh <id>`,
// then change the API, the manifest and the tests. docs/writing-an-extension.md explains every part.
//
// The API below is made up (api.example.org); the shapes it returns stand for any catalogue:
//   GET /v1/items?q=<text>&kind=<film|audiobook>&sort=<popular|new>&cursor=<c>  -> { items: Raw[], next: string | null }
//   GET /v1/items/<id>                                                          -> one Raw, with chapters for an audiobook
//   GET /v1/items/<id>/media?chapter=<id>                                       -> { url, hls, height }[]

const API = "https://api.example.org/v1";
// why: say who you are, so the publisher can reach you instead of blocking you
const UA = `example-library/${manifest.version} (+https://example.org/contact)`;

type Raw = Record<string, any>;

async function get<T = Raw>(path: string): Promise<T> {
  const res = await http.get(`${API}${path}`, { headers: { "user-agent": UA, accept: "application/json" } });
  if (res.status === 429) throw new Error(`Example Library: slow down, try again in ${res.headers["retry-after"] ?? "a minute"} s`);
  if (res.status !== 200) throw new Error(`Example Library: HTTP ${res.status}`);
  return JSON.parse(res.body) as T;
}

const enc = encodeURIComponent;

// ---- one source per kind of item (SourceSpec, API 1.14.0) ----
// When the manifest has `sources`, the host adds the source's id as the last argument of every call, and null when the call has no source in context.
const KIND_OF_SOURCE: Record<string, "film" | "audiobook"> = { films: "film", audiobooks: "audiobook" };
// why: an unknown or missing source reads as the first one, as the host does
const kindOf = (source?: string | null) => KIND_OF_SOURCE[source ?? "films"] ?? "film";

/**
 * Each item says its own type (Item.type): the same extension can list a film and an audiobook side by side, and the host opens each in the right player.
 * Manifest.types, SourceSpec.types and FeedSection.type only tell the host what to expect before it has an item.
 */
export function toItem(raw: Raw): Item {
  const audiobook = raw.kind === "audiobook";
  return {
    id: String(raw.id),
    type: audiobook ? "audiobook" : "video",
    title: String(raw.title),
    url: `https://example.org/items/${raw.id}`,
    creator: raw.author ? { id: String(raw.author), name: String(raw.author) } : null,
    thumbnail: raw.cover ?? null,
    durationSeconds: typeof raw.seconds === "number" ? raw.seconds : null,
    publishedAtMillis: raw.published ? Date.parse(raw.published) || null : null,
    narrators: audiobook && Array.isArray(raw.narrators) ? raw.narrators.map(String) : [],
    language: raw.language ?? null,
  };
}

export function toPage(body: { items?: Raw[]; next?: string | null }): Page<Item> {
  return { items: (body.items ?? []).map(toItem), nextCursor: body.next ?? null };
}

const SECTIONS: { id: string; title: string; sort: string }[] = [
  { id: "popular", title: "Popular", sort: "popular" },
  { id: "new", title: "New", sort: "new" },
];

const extension: Extension = {
  async search(query, cursor, source) {
    const q = query.trim();
    if (!q) return { items: [], nextCursor: null };
    return toPage(await get(`/items?q=${enc(q)}&kind=${kindOf(source)}${cursor ? `&cursor=${enc(cursor)}` : ""}`));
  },

  // Each feed says what it lists (FeedSection.type, API 1.31.0).
  async feeds(source) {
    const type = kindOf(source) === "audiobook" ? "audiobook" : "video";
    return SECTIONS.map(({ id, title }) => ({ id, title, type }));
  },

  async feed(cursor, section, source) {
    const s = SECTIONS.find((x) => x.id === (section ?? "popular"));
    if (!s) throw new Error(`Example Library: unknown feed ${section}`);
    return toPage(await get(`/items?kind=${kindOf(source)}&sort=${s.sort}${cursor ? `&cursor=${enc(cursor)}` : ""}`));
  },

  async detail(id) {
    const raw = await get(`/items/${enc(id)}`);
    const detail: Detail = { item: toItem(raw), description: raw.description ?? null, category: raw.genre ?? null };
    // An audiobook's chapters are its parts; the host then asks streams() for each part's id, never for the item's.
    if (raw.kind === "audiobook") {
      detail.parts = (raw.chapters ?? []).map((c: Raw) => ({ id: `${id}/${c.id}`, title: String(c.title), durationSeconds: c.seconds ?? null }));
      detail.partsKind = "parts";
    }
    return detail;
  },

  async streams(id) {
    // A part id is "<item>/<chapter>"; an item id has no slash.
    const slash = id.indexOf("/");
    const path = slash > 0 ? `/items/${enc(id.slice(0, slash))}/media?chapter=${enc(id.slice(slash + 1))}` : `/items/${enc(id)}/media`;
    const files = await get<Raw[]>(path);
    const wanted = Number(settings.get("quality") ?? "720");
    const streams: Stream[] = files.map((f) => ({
      url: String(f.url),
      kind: f.hls ? "hls" : f.height ? "progressive" : "audio-only",
      height: f.height ?? null,
    }));
    // Best first: the host's player picks by the user's own quality setting, but starts from the order given.
    streams.sort((a, b) => Math.abs((a.height ?? 0) - wanted) - Math.abs((b.height ?? 0) - wanted));
    if (!streams.length) throw new Error("Example Library: nothing to play");
    return { streams, playerHeaders: { "user-agent": UA } };
  },

  // A pasted link to an item opens it (API 1.17.0, no capability needed): null means "not mine".
  async resolveUrl(url) {
    const id = /^https:\/\/example\.org\/items\/([\w-]+)/.exec(url.trim())?.[1];
    return id ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
