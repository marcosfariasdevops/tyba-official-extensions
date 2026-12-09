// shortcut: hand-written mirror of tyba :extension-api 1.34.0; replace with the npm SDK generated from it (ADR 0002) once that exists

declare global {
  /** API 1.26.0: "comic" is a work made of page images (manga, manhwa, webtoons, comics). API 1.34.0: "book" is a work of reflowable text. */
  type ContentType = "video" | "live" | "podcast" | "music" | "comic" | "book";
  type CreatorTab = "videos" | "shorts" | "live" | "playlists" | "community";
  type StreamKind = "progressive" | "hls" | "dash" | "video-only" | "audio-only";

  interface Page<T> { items: T[]; nextCursor?: string | null }
  interface CreatorRef { id: string; name: string; avatar?: string | null }
  interface Item {
    id: string;
    type: ContentType;
    title: string;
    url: string;
    creator?: CreatorRef | null;
    thumbnail?: string | null;
    durationSeconds?: number | null;
    publishedAtMillis?: number | null;
    membersOnly?: boolean;
    /** A short-form vertical video (API 1.19.0); hosts can hide these. */
    short?: boolean;
    /** API 1.24.0: "series" makes this a series card; its id then goes to series(id). */
    kind?: ItemKind;
    /** API 1.25.0 (API 1.24.0 called it `episode`): set when this item is one entry of a series. */
    entry?: EntryRef | null;
    /** API 1.28.0: BCP 47 tag of the item's text or audio; for a translated chapter, the translation's tag. */
    language?: string | null;
    /** API 1.28.0: who released this version (a scanlation or fansub group). */
    group?: string | null;
    /** API 1.28.0: the age rating; a rating the host does not know reads as pornographic. */
    contentRating?: ContentRating | null;
  }
  /** API 1.28.0: the four levels most catalogues use, least adult first. */
  type ContentRating = "safe" | "suggestive" | "erotica" | "pornographic";
  /** API 1.24.0: what a card stands for; an unknown kind reads as "media". */
  type ItemKind = "media" | "series";
  /** API 1.25.0 (API 1.24.0 called it EpisodeRef): where an entry sits. seriesId goes to series(), sectionId to section(); number is decimal for specials (12.5). */
  interface EntryRef { seriesId: string; seriesTitle: string; sectionId?: string | null; section?: number | null; number?: number | null }
  /** API 1.25.0 (API 1.24.0 called it Season): one section of a Series, a season, volume, arc or part; id goes to section(seriesId, id, cursor). */
  interface Section { id: string; title: string; number?: number | null; entryCount?: number | null; thumbnail?: string | null }
  /** API 1.26.0: how a comic's pages are laid out. */
  type ReadingMode = "vertical" | "paged-ltr" | "paged-rtl";
  /** API 1.30.0: a source's tag; id goes to tagged(tagId, cursor). */
  interface Tag { id: string; name: string }
  /** API 1.25.0: what series(id) returns, sections in order. ongoing: null when the source does not say. */
  interface Series {
    id: string;
    title: string;
    url: string;
    poster?: string | null;
    banner?: string | null;
    description?: string | null;
    genres?: string[];
    /** API 1.30.0: genres and tags with the ids the source lists works by; shown as chips instead of genres. */
    tags?: Tag[];
    year?: number | null;
    ongoing?: boolean | null;
    creator?: CreatorRef | null;
    type?: ContentType;
    sections: Section[];
    /** API 1.25.0: what the sections are called (season, volume, arc, part); defaults by type. */
    sectionLabel?: "season" | "volume" | "arc" | "part" | null;
    /** API 1.25.0: what the entries are called (episode, chapter, issue, track); defaults by type. */
    entryLabel?: "episode" | "chapter" | "issue" | "track" | null;
    /** API 1.26.0: the source's reading-mode hint for a comic; null lets the host pick its default. */
    readingMode?: ReadingMode | null;
    /** API 1.28.0: BCP 47 tags the entries come in. */
    languages?: string[];
    /** API 1.28.0 */
    contentRating?: ContentRating | null;
  }
  /** API 1.26.0: one page image of a chapter; width/height in pixels when known. */
  interface PageImage { url: string; width?: number | null; height?: number | null }
  /** API 1.26.0: what pages(itemId) returns; headers are sent with every image request of the chapter. */
  interface Pages { images: PageImage[]; headers?: Record<string, string> }
  /** API 1.34.0: what book(itemId) returns, exactly one of epub (an http(s) URL of an EPUB holding the whole entry) or html (the entry's text, links and images resolved against baseUrl); headers go with the EPUB and every image request. */
  interface BookContent { epub?: string | null; html?: string | null; baseUrl?: string | null; headers?: Record<string, string> }
  interface Creator {
    id: string;
    name: string;
    url: string;
    avatar?: string | null;
    banner?: string | null;
    description?: string | null;
    subscribers?: number | null;
    tabs?: CreatorTab[];
    /** API 1.22.0: the source's own tags or keywords for the channel, as it shows them; group rules match on them. */
    tags?: string[];
  }
  /** API 1.17.0: what a link names. id is what detail/streams (item), creator or playlist take; timeSeconds is the link's start time (t=), items only. */
  type UrlKind = "item" | "creator" | "playlist" | "series";
  interface UrlTarget { kind: UrlKind; id: string; timeSeconds?: number | null }
  interface PlaylistRef { id: string; title: string; url: string; thumbnail?: string | null; thumbnails?: string[]; itemCount?: number | null; creator?: CreatorRef | null }
  interface PollChoice { text: string; votePercent?: number | null; image?: string | null }
  interface Poll { choices: PollChoice[]; totalVotes?: number | null }
  interface Post {
    id: string; url: string; creator?: CreatorRef | null; text?: string; publishedAtMillis?: number | null;
    images?: string[]; likes?: number | null; comments?: number | null; video?: Item | null; poll?: Poll | null; membersOnly?: boolean;
  }
  /** API 1.18.0: a comment below the video. repliesCursor, passed as comments()'s cursor, pages its replies; byCreator: by the video's channel. */
  interface Comment {
    id: string; text: string; author?: CreatorRef | null; publishedAtMillis?: number | null; likes?: number | null;
    replies?: number | null; repliesCursor?: string | null; pinned?: boolean; byCreator?: boolean; hearted?: boolean;
  }
  interface Chapter { title: string; startSeconds: number; thumbnail?: string | null }
  /** API 1.14.0: non-empty Detail.parts make the host play streams(part.id), never streams(item.id). */
  type PartsKind = "parts" | "episodes";
  interface Part { id: string; title: string; durationSeconds?: number | null; thumbnail?: string | null }
  interface Detail {
    item: Item; description?: string | null; views?: number | null; likes?: number | null; category?: string | null; chapters?: Chapter[]; related?: Item[];
    parts?: Part[];
    partsKind?: PartsKind;
  }
  interface Stream {
    url: string;
    kind: StreamKind;
    mimeType?: string | null;
    height?: number | null;
    bitrate?: number | null;
    language?: string | null;
    /** Audio track name, e.g. "English (original)" (API 1.13.0). */
    label?: string | null;
    /** The original audio rather than a dub (API 1.13.0). */
    original?: boolean;
  }
  /** translateUrl (API 1.13.0): this track machine-translated, "{lang}" standing for one of Streams.translations. */
  interface Subtitle { url: string; language: string; label?: string | null; auto?: boolean; translateUrl?: string | null; /** API 1.14.0: the platform's own format; the host converts it. */ format?: "vtt" | "srt" | "ass" | "ttml" | "bcc" | string | null }
  interface Streams {
    streams: Stream[];
    subtitles?: Subtitle[];
    /** Language tags a Subtitle.translateUrl can produce (API 1.13.0). */
    translations?: string[];
    playerHeaders?: Record<string, string>;
    live?: boolean;
  }

  // manifest.json (not typed here) may carry "icon": "data:image/png;base64,..." since API 1.3.0: square PNG, at most 64 KiB decoded
  /** A browsable feed (API 1.5.0); its id comes back as feed()'s section. */
  interface FeedSection { id: string; title: string }

  // manifest.json "types" (API 1.31.0): the content types the extension offers; naming "book" needs minApi 1.34.0
  // manifest.json "sources" (API 1.14.0): [{id, name, icon?, capabilities?}], id [a-z][a-z0-9-]{0,31}. The host appends the source id as one extra last argument to every call (the first source when it has no context).
  type CommentPosition = "scroll" | "top" | "bottom";
  interface TimedComment { id: string; text: string; atSeconds: number; color?: string | null; author?: string | null; position?: CommentPosition }
  interface TimedComments { comments?: TimedComment[]; untilSeconds?: number | null }

  interface Extension {
    search?(query: string, cursor: string | null, source?: string | null): Promise<Page<Item>>;
    /** Since API 1.5.0 the host lists these on Browse; older hosts call feed() without a section. */
    feeds?(source?: string | null): Promise<FeedSection[]>;
    feed?(cursor: string | null, section?: string | null, source?: string | null): Promise<Page<Item>>;
    creator?(id: string, source?: string | null): Promise<Creator>;
    uploads?(creatorId: string, cursor: string | null, source?: string | null): Promise<Page<Item>>;
    detail?(id: string, source?: string | null): Promise<Detail>;
    streams?(id: string, source?: string | null): Promise<Streams>;
    tabItems?(creatorId: string, tab: "shorts" | "live", cursor: string | null, source?: string | null): Promise<Page<Item>>;
    playlists?(creatorId: string, cursor: string | null, source?: string | null): Promise<Page<PlaylistRef>>;
    playlist?(playlistId: string, cursor: string | null, source?: string | null): Promise<Page<Item>>;
    /** API 1.10.0: a link the user pasted (or a bare playlist id) -> the playlist it names, with its metadata; null when the input is not this source's. The id must be one playlist(id, cursor) accepts: the host syncs and re-syncs through it. */
    resolvePlaylist?(url: string, source?: string | null): Promise<PlaylistRef | null>;
    /** API 1.17.0, no capability: the host checks it exists. null means not this source's; a throw means it is, but failed (private, deleted). */
    resolveUrl?(url: string, source?: string | null): Promise<UrlTarget | null>;
    posts?(creatorId: string, cursor: string | null, source?: string | null): Promise<Page<Post>>;
    /** API 1.9.0: live items only; one runtime per chat session, so state set in chat() is visible to chatParse(). */
    chat?(id: string, source?: string | null): Promise<ChatEndpoint>;
    chatParse?(frames: string[], source?: string | null): Promise<ChatBatch>;
    /** API 1.14.0 (capability "timed-comments", minApi 1.14.0): comments in [fromSeconds, untilSeconds); id is the played part's id. */
    timedComments?(id: string, fromSeconds: number, source?: string | null): Promise<TimedComments>;
    /** API 1.18.0, no capability: the host checks it exists. cursor null is the first page; a Comment.repliesCursor pages that comment's replies. */
    comments?(id: string, cursor: string | null, source?: string | null): Promise<Page<Comment>>;
    /** API 1.20.0, no capability: the host checks it exists. What the source would complete the typed text to, best first; the host asks for 2+ characters after a pause, waits 3 s, shows at most 8 across sources. A throw shows nothing. */
    suggestions?(query: string, source?: string | null): Promise<string[]>;
    /** API 1.24.0, no capability: the host checks it exists. The series page; entries come from section(). */
    series?(id: string, source?: string | null): Promise<Series>;
    /** API 1.30.0, no capability: the host checks it exists. The works listed under a tag, as series cards. */
    tagged?(tagId: string, cursor: string | null, source?: string | null): Promise<Page<Item>>;
    /** API 1.25.0 (API 1.24.0 called it season): the section's entries in play order, each an Item with entry set. */
    section?(seriesId: string, sectionId: string, cursor: string | null, source?: string | null): Promise<Page<Item>>;
    /** API 1.26.0, no capability: the host checks it exists. A comic chapter's page images in reading order. */
    pages?(itemId: string, source?: string | null): Promise<Pages>;
    /** API 1.34.0, no capability: called only when the manifest's minApi is 1.34.0 or later. A book entry's text. */
    book?(itemId: string, source?: string | null): Promise<BookContent>;
  }

  /** Live chat (API 1.9.0, manifest capability "chat", minApi 1.9.0): the host opens `url` (wss, host in `domains`), sends `send`, and feeds received text frames to chatParse. */
  // unavailable = chat is declared but switched off; the host shows the reason and opens no socket
  /** binary (API 1.14.0): every received frame reaches chatParse base64-encoded, every send/reply entry is base64 sent as a binary frame. */
  interface ChatEndpoint { url?: string; send?: string[]; unavailable?: string; binary?: boolean }
  interface ChatBadge { name: string; image?: string | null }
  interface ChatEmote { name: string; image: string }
  type ChatPart = { text: string } | { emote: ChatEmote };
  interface ChatMessage { id: string; author: string; color?: string | null; badges?: ChatBadge[]; parts: ChatPart[]; timeMillis: number }
  /** `reply` frames are sent back on the socket (e.g. PONG). */
  interface ChatBatch { messages?: ChatMessage[]; reply?: string[] }

  interface HttpResponse { url: string; status: number; headers: Record<string, string>; body: string }
  interface HttpOptions { method?: string; headers?: Record<string, string>; body?: string | null; /** API 1.14.0: the response body is base64 of the raw bytes. */ binary?: boolean }
  interface HtmlNode { text: string; html: string; attrs: Record<string, string> }

  const http: {
    fetch(url: string, opts?: HttpOptions): Promise<HttpResponse>;
    get(url: string, opts?: Omit<HttpOptions, "method" | "body">): Promise<HttpResponse>;
  };
  const html: { select(source: string, css: string): HtmlNode[] };
  const store: { get(key: string): string | null; set(key: string, value: string | null): void };
  const grants: { readonly domains: readonly string[] };
  // manifest.json "settings" (API 1.33.0 adds the types "server" (an http(s) URL; saving it grants its host), "text" and "secret")
  // API 1.11.0: the user's pick for a key the manifest's settings declare, null when unset; undefined on older hosts
  const settings: { get(key: string): string | null };
  // API 1.23.0: the language for titles and descriptions, "original" or a BCP 47 tag; undefined on older hosts
  const contentLanguage: string | undefined;

  // API 1.28.0: the user's reading languages (BCP 47, in their order); undefined on older hosts
  const readingLanguages: readonly string[] | undefined;
  // API 1.28.0: the ratings the user allows, least adult first; undefined on older hosts
  const contentRatings: readonly ContentRating[] | undefined;
  // manifest.json (API 1.28.0): "languages": BCP 47 tags the source covers; "nsfw": true for an adult source (SourceSpec.languages and .nsfw override per source)

  var extension: Extension;
}

export {};
