import manifest from "../manifest.json";

const USER_AGENT = `tyba-official-extensions/${manifest.version} (owncast)`;
const FEED: FeedSection[] = [{ id: "live", title: "Live" }];

interface OcStatus { online: boolean; streamTitle?: string; viewerCount?: number; lastConnectTime?: string | null; versionNumber?: string }
interface OcConfig { name?: string; summary?: string; logo?: string; tags?: string[]; chatDisabled?: boolean; chatRequireAuthentication?: boolean; hideViewerCount?: boolean; nsfw?: boolean }
interface OcUser { id?: string; displayName?: string }
interface OcFrame { type?: string; id?: string; timestamp?: string; body?: string; user?: OcUser | null }

// why: one Owncast server is one channel, so its address is the only id; read afresh each call so a changed address takes effect at once. There is no default server.
function server(): string {
  const s = settings.get("server")?.trim();
  if (!s) throw new Error("Owncast: set the server address in this extension's settings");
  // why: the sandbox declares no URL class, so the origin (scheme, host, port) is cut out by hand; Owncast serves its API from the site root, so a path or query in the setting is dropped
  const m = /^(https?):\/\/([^/?#\s]+)/i.exec(s);
  if (!m) throw new Error(`Owncast: the server address must start with http:// or https://, got ${s}`);
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}`;
}
// why: like PeerTube, a server that marks itself nsfw is not served: the feed hides it and every other call refuses it
function safe(c: OcConfig) {
  if (c.nsfw === true) throw new Error("Owncast: this server is marked nsfw, so it is not served");
}
function own(base: string, id: string) {
  if (id !== base) throw new Error(`Owncast: ${id} is not ${base}, the server in the settings`);
}

async function call<T>(base: string, path: string, init: { method?: string } = {}): Promise<T> {
  const r = await http.fetch(base + path, { method: init.method ?? "GET", headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (r.status < 200 || r.status >= 300) throw new Error(`Owncast: ${base}${path.split("?")[0]} answered ${r.status}`);
  return JSON.parse(r.body) as T;
}

const abs = (base: string, u?: string | null) => (u ? (/^https?:\/\//i.test(u) ? u : base + (u.startsWith("/") ? "" : "/") + u) : null);

// why: /api/status and /api/config are the two public answers; status says whether the stream is on air, config holds the name, summary and logo
const both = (base: string) => Promise.all([call<OcStatus>(base, "/api/status"), call<OcConfig>(base, "/api/config")]);

function creatorOf(base: string, c: OcConfig): CreatorRef {
  return { id: base, name: c.name || base, avatar: abs(base, c.logo ?? "/logo") };
}

function toItem(base: string, s: OcStatus, c: OcConfig): Item {
  const name = c.name || base;
  return {
    id: base,
    type: "live",
    title: s.online ? s.streamTitle || name : `${name} (offline)`,
    url: base,
    creator: creatorOf(base, c),
    // why: Owncast renders /thumbnail.jpg from the running stream; it is a 404 while the server is offline
    thumbnail: s.online ? base + "/thumbnail.jpg" : null,
    publishedAtMillis: s.online && s.lastConnectTime ? Date.parse(s.lastConnectTime) || null : null,
  };
}

const feeds = async () => FEED;

async function feed(_cursor: string | null): Promise<Page<Item>> {
  const base = server();
  const [s, c] = await both(base);
  return { items: c.nsfw === true ? [] : [toItem(base, s, c)], nextCursor: null };
}

async function creator(id: string): Promise<Creator> {
  const base = server();
  own(base, id);
  const c = await call<OcConfig>(base, "/api/config");
  return { id, name: c.name || base, url: base, avatar: abs(base, c.logo ?? "/logo"), description: c.summary || null, tags: c.tags ?? [], tabs: ["live"] };
}

const uploads = async (): Promise<Page<Item>> => ({ items: [], nextCursor: null });
const tabItems = (creatorId: string, tab: "shorts" | "live", cursor: string | null) => {
  own(server(), creatorId);
  return tab === "live" ? feed(cursor) : Promise.resolve<Page<Item>>({ items: [], nextCursor: null });
};

async function detail(id: string): Promise<Detail> {
  const base = server();
  own(base, id);
  const [s, c] = await both(base);
  safe(c);
  const lines = [c.summary ?? "", c.tags?.length ? `Tags: ${c.tags.join(", ")}` : "", s.online ? "" : "This stream is offline."].filter(Boolean);
  return {
    item: toItem(base, s, c),
    description: lines.length ? lines.join("\n\n") : null,
    // why: Owncast leaves viewerCount out when the owner hides it or nobody watches
    views: s.online && !c.hideViewerCount ? s.viewerCount ?? null : null,
  };
}

async function streams(id: string): Promise<Streams> {
  const base = server();
  own(base, id);
  const [s, c] = await both(base);
  safe(c);
  // why: the playlist URL answers even while the stream is off, so /api/status decides
  if (!s.online) throw new Error("Owncast: this stream is offline");
  return { streams: [{ url: base + "/hls/stream.m3u8", kind: "hls", mimeType: "application/vnd.apple.mpegurl" }], live: true, playerHeaders: { "User-Agent": USER_AGENT } };
}

// why: any link on the user's own server is that server's stream
async function resolveUrl(url: string): Promise<UrlTarget | null> {
  let base: string;
  try {
    base = server();
  } catch {
    return null;
  }
  const t = url.trim().toLowerCase();
  const b = base.toLowerCase();
  return t === b || t.startsWith(b + "/") || t.startsWith(b + "?") ? { kind: "item", id: base } : null;
}

// Chat (Owncast ws API): register a guest, then open /ws?accessToken=...
let pending: string[] = [];
const tokenKey = (base: string) => `chatToken:${base}`;
async function chatToken(base: string): Promise<string> {
  const saved = store.get(tokenKey(base));
  if (saved) {
    // why: /api/chat answers 401 for a token the server no longer knows (a reset server), and then a new guest is made
    const r = await http.fetch(`${base}/api/chat?accessToken=${encodeURIComponent(saved)}`, { headers: { "User-Agent": USER_AGENT } });
    if (r.status >= 200 && r.status < 300) return saved;
    // why: only 401 and 403 mean the server no longer knows the token; any other status is a server problem and must not create a guest
    if (r.status !== 401 && r.status !== 403) throw new Error(`Owncast: ${base}/api/chat answered ${r.status}`);
  }
  const reg = await call<{ accessToken: string }>(base, "/api/chat/register", { method: "POST" });
  store.set(tokenKey(base), reg.accessToken);
  return reg.accessToken;
}

async function chat(id: string): Promise<ChatEndpoint> {
  const base = server();
  own(base, id);
  const c = await call<OcConfig>(base, "/api/config");
  safe(c);
  if (c.chatDisabled) return { unavailable: "Chat is turned off on this Owncast server" };
  // why: a server that wants a sign-in (IndieAuth) for chat cannot be joined as a guest
  if (c.chatRequireAuthentication) return { unavailable: "This Owncast server requires a sign-in to chat" };
  const token = await chatToken(base);
  // why: the host runs one runtime per chat session, so the history read here is handed to the first chatParse call
  try {
    pending = (await call<OcFrame[]>(base, `/api/chat?accessToken=${encodeURIComponent(token)}`)).map((f) => JSON.stringify(f));
  } catch {
    pending = [];
  }
  return { url: base.replace(/^http/i, "ws") + "/ws?accessToken=" + encodeURIComponent(token) };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
// why: strip tags until the text stops changing, so nested input like "<scr<script>ipt>" cannot rebuild a tag, then drop any lone < or >
function stripTags(s: string): string {
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<[^<>]*>/g, "");
  } while (s !== prev);
  return s.replace(/[<>]/g, "");
}
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

// why: the chat body is HTML; keep the text, turn custom emoji images into emotes, drop every other tag
function parts(base: string, body: string): ChatPart[] {
  const out: ChatPart[] = [];
  const push = (html: string) => {
    const text = decode(stripTags(html.replace(/<br\s*\/?>/gi, " ")));
    if (text) out.push({ text });
  };
  let last = 0;
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    push(body.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const src = /\bsrc="([^"]*)"/i.exec(m[0])?.[1];
    const alt = /\balt="([^"]*)"/i.exec(m[0])?.[1] ?? "";
    const image = abs(base, src ? decode(src) : null);
    if (image) out.push({ emote: { name: decode(alt), image } });
  }
  push(body.slice(last));
  return out;
}

async function chatParse(frames: string[]): Promise<ChatBatch> {
  const base = server();
  const messages: ChatMessage[] = [];
  const reply: string[] = [];
  const history = pending;
  pending = [];
  for (const frame of [...history, ...frames]) {
    // why: Owncast may put several JSON messages in one frame, one per line
    for (const line of frame.split("\n")) {
      if (!line.trim()) continue;
      let f: OcFrame;
      try {
        f = JSON.parse(line) as OcFrame;
      } catch {
        continue;
      }
      if (f.type === "PING") reply.push(JSON.stringify({ type: "PONG" }));
      else if (f.type === "CHAT" && f.id && f.body) {
        const p = parts(base, f.body);
        if (p.length) messages.push({ id: f.id, author: f.user?.displayName ?? "guest", parts: p, timeMillis: f.timestamp ? Date.parse(f.timestamp) || Date.now() : Date.now() });
      }
    }
  }
  return { messages, reply };
}

globalThis.extension = { feeds, feed, creator, uploads, tabItems, detail, streams, resolveUrl, chat, chatParse };
