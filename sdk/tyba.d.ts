// shortcut: hand-written mirror of tyba :extension-api 2.7.0 (extension-api/src/commonMain/kotlin/Api.kt); replace with the npm SDK generated from it (ADR 0002) once that exists
// How to read it: "API x.y.z" says when the host added a field or call. A 2.x host refuses a manifest whose minApi is 1.x, so every manifest says "minApi": "2.0.0" (or newer) and has an "audience"; within 2.x a field the host does not know is ignored.
// Every call of an extension is optional; the manifest's capabilities and minApi say which ones the host may ask for (docs/writing-an-extension.md).

declare global {
  /**
   * What an item is, and so which Browse tab, player or reader opens it. API 1.26.0: "comic" is a work made of page images (manga, manhwa, webtoons, comics).
   * API 1.34.0: "book" is a work of reflowable text. API 1.35.0: "audiobook" is a book read aloud: its chapters are Detail.parts, played as one continuous work.
   * Declare it per item in Item.type; Manifest.types, SourceSpec.types and FeedSection.type (API 1.31.0) only tell the host what to list before it has an item.
   * An unknown name reads as "video" on an older host.
   */
  type ContentType = "video" | "live" | "podcast" | "music" | "comic" | "book" | "audiobook";
  type CreatorTab = "videos" | "shorts" | "live" | "playlists" | "community";
  type StreamKind = "progressive" | "hls" | "dash" | "video-only" | "audio-only";

  interface Page<T> { items: T[]; nextCursor?: string | null }
  /** API 1.16.0: one size of an image; width and height in pixels when known. */
  interface SizedImage { url: string; width?: number | null; height?: number | null }
  /** avatars (API 1.16.0): sizes of avatar; the host picks one by the user's setting. */
  interface CreatorRef { id: string; name: string; avatar?: string | null; avatars?: SizedImage[] }
  /** API 1.38.0: one distinct thumbnail of an item (an A/B-tested image, a service's alternative); images are its resolutions. */
  interface ThumbnailVariant { id: string; images?: SizedImage[]; label?: string | null }
  /** API 1.29.0: the counts a source shows for an item; null is a count it does not show. */
  interface ItemStats { views?: number | null; likes?: number | null; comments?: number | null }
  interface Item {
    id: string;
    type: ContentType;
    title: string;
    url: string;
    creator?: CreatorRef | null;
    /** API 1.37.0: every channel the source credits (a collaboration's co-authors), the primary creator among them; empty means use creator. */
    creators?: CreatorRef[];
    thumbnail?: string | null;
    /** API 1.16.0: sizes of thumbnail. Empty: thumbnail is used. */
    thumbnails?: SizedImage[];
    /** API 1.38.0: every distinct thumbnail the source offers; empty means thumbnail and thumbnails are all there is. */
    thumbnailVariants?: ThumbnailVariant[];
    durationSeconds?: number | null;
    publishedAtMillis?: number | null;
    membersOnly?: boolean;
    /** A short-form vertical video (API 1.19.0); hosts can hide these. */
    short?: boolean;
    /** API 1.24.0: "series" makes this a series card; its id then goes to series(id). API 2.8.0: "work" is a whole work in one item, such as a film; its id still goes to detail(id) and streams(id). */
    kind?: ItemKind;
    /** API 1.25.0 (API 1.24.0 called it `episode`): set when this item is one entry of a series. */
    entry?: EntryRef | null;
    /** API 1.28.0: BCP 47 tag of the item's text or audio; for a translated chapter, the translation's tag. */
    language?: string | null;
    /** API 1.28.0: who released this version (a scanlation or fansub group). */
    group?: string | null;
    /** API 1.28.0: the age rating; a rating the host does not know reads as pornographic. Unrated: the series' rating for an entry listed in a series section (API 2.0.0), else the source audience's default (safe, suggestive or erotica). */
    contentRating?: ContentRating | null;
    /** API 1.29.0 */
    stats?: ItemStats | null;
    /** API 1.29.0: why the source lists the item but cannot open it ("" means no reason given); the host keeps it in the list, marks it and never opens it. Null or absent: it opens. */
    unavailable?: string | null;
    /** API 1.35.0: who reads an audiobook aloud, shown next to its author (creator). */
    narrators?: string[];
    /** API 2.1.0: the title as the creator wrote it, set when title is a translation. */
    originalTitle?: string | null;
    /** API 2.1.0: BCP 47 tag of the original title and description. */
    originalLanguage?: string | null;
    /** API 2.1.0: BCP 47 tag of title as sent. */
    textLanguage?: string | null;
    /** API 2.1.0: for a music item; an unknown kind reads as "track". */
    releaseKind?: "album" | "ep" | "single" | "track" | null;
  }
  /** API 1.28.0: the four levels most catalogues use, least adult first. */
  type ContentRating = "safe" | "suggestive" | "erotica" | "pornographic";
  /** API 1.24.0: what a card stands for; an unknown kind reads as "media". API 2.8.0: "work" is a whole work, such as a film. */
  type ItemKind = "media" | "series" | "work";
  /** API 1.25.0 (API 1.24.0 called it EpisodeRef): where an entry sits. seriesId goes to series(), sectionId to section(); number is decimal for specials (12.5). */
  interface EntryRef { seriesId: string; seriesTitle: string; sectionId?: string | null; section?: number | null; number?: number | null }
  /** API 1.25.0 (API 1.24.0 called it Season): one section of a Series, a season, volume, arc or part; id goes to section(seriesId, id, cursor). */
  interface Section { id: string; title: string; number?: number | null; entryCount?: number | null; thumbnail?: string | null }
  /** API 1.26.0: how a comic's pages are laid out. */
  type ReadingMode = "vertical" | "paged-ltr" | "paged-rtl";
  /** API 1.30.0: a source's tag; id goes to tagged(tagId, cursor). */
  interface Tag { id: string; name: string }
  /** API 1.27.0: a work's or channel's ids in other catalogues, scheme to id. Known schemes: youtube, twitch, mal, anilist, tmdb, tvdb, imdb, mangaupdates, isbn, wikidata. */
  type ExternalIds = Record<string, string>;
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
    /** API 1.27.0 */
    externalIds?: ExternalIds;
    /** API 1.28.0: BCP 47 tags the entries come in. */
    languages?: string[];
    /** API 1.28.0. From API 2.0.0 the host gives it to every entry of the series' sections that has no contentRating of its own, before the source audience's default. */
    contentRating?: ContentRating | null;
    /** API 2.2.0: the series' own title and description before translation, as on Item and Detail; originalLanguage is independent of languages. */
    originalTitle?: string | null;
    originalLanguage?: string | null;
    textLanguage?: string | null;
    originalDescription?: string | null;
    /** API 2.2.0: the tags localizedSeriesText can translate into, in the source's order. */
    textLanguages?: string[];
  }
  /** API 2.1.0: what localizedText and (API 2.2.0) localizedSeriesText return. */
  interface LocalizedText { title: string; description?: string | null }
  /** API 2.4.0: rebuilds a scrambled page on a width x height canvas. Each rect copies sw x sh pixels from (sx, sy) of the downloaded image to (dx, dy); together they cover the canvas exactly once. An empty rects keeps the pixels in place. xorKey: a repeating XOR mask removed before decoding, hex ("hex:" optional) or "base64:...". */
  interface PageDescramble { width: number; height: number; rects?: { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number }[]; xorKey?: string | null }
  /** API 1.26.0: one page image of a chapter; width/height in pixels when known. */
  interface PageImage { url: string; width?: number | null; height?: number | null; /** API 2.4.0: an extension that needs it says "minApi": "2.4.0". */ descramble?: PageDescramble | null }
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
    /** API 1.16.0: sizes of avatar and banner. */
    avatars?: SizedImage[];
    banners?: SizedImage[];
    /** API 1.27.0 */
    externalIds?: ExternalIds;
  }
  /** API 1.17.0: what a link names (API 1.36.0: or an @handle, see resolveHandle). id is what detail/streams (item), creator, playlist or series take; timeSeconds is the link's start time (t=), items only. An unknown kind reads as a link the host cannot open. */
  type UrlKind = "item" | "creator" | "playlist" | "series";
  interface UrlTarget { kind: UrlKind; id: string; timeSeconds?: number | null }
  interface PlaylistRef { id: string; title: string; url: string; thumbnail?: string | null; thumbnails?: string[]; itemCount?: number | null; creator?: CreatorRef | null }
  interface PollChoice { text: string; votePercent?: number | null; image?: string | null }
  interface Poll { choices: PollChoice[]; totalVotes?: number | null }
  interface Post {
    id: string; url: string; creator?: CreatorRef | null; /** API 1.37.0 */ creators?: CreatorRef[]; text?: string; publishedAtMillis?: number | null;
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
    /** API 1.35.0: who reads an audiobook aloud; empty: the host shows Item.narrators. */
    narrators?: string[];
    /** API 2.1.0: the description as the creator wrote it. */
    originalDescription?: string | null;
    /** API 2.1.0: the tags localizedText can translate into, in the source's order. */
    textLanguages?: string[];
    /** API 2.8.0: the year a work (kind "work") came out. */
    year?: number | null;
    /** API 2.8.0: the names of a work's genres. */
    genres?: string[];
  }
  /** API 1.35.0: what progress(itemId) returns, where the source last saw the listening of an audiobook. partId is a Part.id; updatedAtMillis is the source's own write time of this progress and must change whenever the progress does; finishedPartIds are the chapters heard to the end. */
  interface ListeningProgress { partId?: string | null; positionSeconds?: number; updatedAtMillis?: number; finishedPartIds?: string[] }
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
  /** API 2.6.0: what the player will do with the answer of streams(). maxHeight: the tallest picture that will play, null for no cap; failedUrls: addresses of this item that did not play. */
  interface PlaybackHint { maxHeight: number | null; audioLanguage: string | null; subtitleLanguages: string[]; failedUrls: string[] }
  /** API 1.32.0 added "recap". */
  type SegmentCategory = "sponsor" | "intro" | "outro" | "selfpromo" | "interaction" | "preview" | "filler" | "recap";
  interface Segment { startSeconds: number; endSeconds: number; category: SegmentCategory }

  // manifest.json (not typed here) may carry "icon": "data:image/png;base64,..." since API 1.3.0: square PNG, at most 64 KiB decoded
  /** A browsable feed (API 1.5.0); its id comes back as feed()'s section. type (API 1.31.0): what the section's items are, so one source can list a type per feed; absent or unknown, the host infers it. */
  interface FeedSection { id: string; title: string; type?: ContentType | null }

  // ---- manifest.json ----
  /** A manifest.json "settings" entry. type "region" | "choice" | "toggle" (options for choice) are older; API 1.33.0 adds "server" (an http(s) URL, needs userDomains; saving it grants its host), "text" (one line) and "secret" (masked, stored on the device, no default). The extension reads a value with settings.get(key) and never writes it. */
  interface SettingSpec { key: string; type: "region" | "choice" | "toggle" | "server" | "text" | "secret" | (string & {}); title?: string; hint?: string; options?: { value: string; title: string }[]; default?: string }
  type Capability = "search" | "feed" | "creator" | "detail" | "streams" | "live" | "segments" | "chat" | "timed-comments" | "progress" | "webview";
  /**
   * One of several sources an extension offers (API 1.14.0), shown as its own entry in Browse, search and filters. id: [a-z][a-z0-9-]{0,31}, unique in the manifest.
   * The host appends the source id as one extra last argument to every call (the first source when it has no context).
   * capabilities is a subset of the manifest's, empty means all of them. types, languages, audience and commentSorts override the manifest's for this source; null uses the manifest's.
   */
  interface SourceSpec { id: string; name: string; icon?: string; capabilities?: Capability[]; commentSorts?: string[]; languages?: string[]; types?: ContentType[]; audience?: Audience }
  /**
   * API 2.0.0: who a source is for, required on the manifest (SourceSpec.audience overrides it per source). An audience the host does not know reads as "adult".
   * general: no adult works; unrated items count as safe. mixed: a general source that also hosts adult works, rated per item; unrated items count as suggestive and the app labels it "Mixed content".
   * adult: mostly adult works; unrated items count as erotica, and the source is listed only when the user's age limit allows erotica and SFW mode is off. Replaces nsfw (API 1.28.0, removed in 2.0.0).
   */
  type Audience = "general" | "mixed" | "adult";
  /**
   * manifest.json. The signature covers it, so a repo cannot widen domains without signing again.
   * minApi: "2.0.0" or newer; a 2.x host refuses a 1.x one ("update the extension"). audience (API 2.0.0, required): see Audience; a manifest without it is refused.
   * domains: the hosts the extension may reach, each also covering its subdomains; empty is allowed only with userDomains, when the user adds hosts or enters a "server" setting.
   * types (API 1.31.0): the content types offered, empty when unsaid. languages (API 1.28.0): BCP 47 tags the source publishes in.   * strings: per language tag, English text to translated text, for the texts the host shows (section titles, setting labels, source names). idSpace: extensions with the same one share item ids.
   * icon: data:image/png;base64,..., square, at most 64 KiB decoded (API 1.3.0). origin: informative, "From name" with a link (a port of another project).
   * webViewUrl (API 1.39.0): where the interactive sign-in window starts, a host in domains; default the first domain.
   */
  interface Manifest {
    id: string; name: string; version: string; minApi: string; domains: string[]; capabilities: Capability[];
    userDomains?: boolean; segmentSources?: string[]; icon?: string; idSpace?: string; settings?: SettingSpec[]; commentSorts?: string[];
    strings?: Record<string, Record<string, string>>; sources?: SourceSpec[]; languages?: string[]; types?: ContentType[];
    origin?: { name: string; url?: string }; webViewUrl?: string; audience: Audience;
  }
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
    /** API 1.14.0 (capability "timed-comments"): comments in [fromSeconds, untilSeconds); id is the played part's id. */
    timedComments?(id: string, fromSeconds: number, source?: string | null): Promise<TimedComments>;
    /** API 1.18.0, no capability: the host checks it exists. cursor null is the first page; a Comment.repliesCursor pages that comment's replies. API 1.21.0: sort is passed (before source) only when the manifest's commentSorts lists orders, "top" being the source's ranking and "newest" the latest first. */
    comments?(id: string, cursor: string | null, sort?: "top" | "newest" | null, source?: string | null): Promise<Page<Comment>>;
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
    /** API 1.34.0, no capability: called whenever the bundle exports it. A book entry's text. */
    book?(itemId: string, source?: string | null): Promise<BookContent>;
    /** Capability "segments": the parts of another source's item that may be skipped. from is one of the manifest's segmentSources. */
    segments?(from: string, itemId: string, url: string, source?: string | null): Promise<Segment[]>;
    /** API 2.1.0, no capability: the item's title and description in that language; null when there is none. Called when the user asks for another language. */
    localizedText?(itemId: string, language: string, source?: string | null): Promise<LocalizedText | null>;
    /** API 2.2.0: the same for a series. */
    localizedSeriesText?(seriesId: string, language: string, source?: string | null): Promise<LocalizedText | null>;
    /** API 1.36.0, no capability: the host checks it exists. An @handle tapped in a description, comment or post -> the channel, item, playlist or series it names; null means not this source's. Without an answer the host opens Browse search for the handle. */
    resolveHandle?(handle: string, source?: string | null): Promise<UrlTarget | null>;
    /** API 1.35.0, capability "progress", called only when setProgress exists too. Where the source last saw the listening of an audiobook; null when it has no place for it. */
    progress?(itemId: string, source?: string | null): Promise<ListeningProgress | null>;
    /** API 1.35.0, capability "progress". Pushes where the listening stands: the chapter (a Part.id), the seconds into it, and finished when it was heard to the end. The host calls it at most once a minute while playing, and on pause, stop, a chapter's end and a heard mark; a failure never blocks playback. */
    setProgress?(itemId: string, partId: string, positionSeconds: number, finished: boolean, source?: string | null): Promise<void>;
  }

  /** Live chat (API 1.9.0, manifest capability "chat"): the host opens `url` (wss, host in `domains`), sends `send`, and feeds received text frames to chatParse. */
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
  interface HttpOptions { method?: string; headers?: Record<string, string>; body?: string | null; /** API 2.5.0: fails this one request when no whole answer arrived in time; an older app ignores it. */ timeoutMillis?: number; /** API 1.14.0: the response body is base64 of the raw bytes. */ binary?: boolean }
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

  // API 2.1.0: the BCP 47 tags the user reads; empty or undefined when the host does not say
  const keptLanguages: readonly string[] | undefined;
  // API 2.6.0: set only while streams() runs, null otherwise and for a download. An older app has no such global, so read it as globalThis.playback.
  var playback: PlaybackHint | null | undefined;

  // ---- WebView (API 1.39.0) ----
  // Only exists when the manifest declares the capability "webview" (test `typeof webview !== "undefined"`), and only where the device has a WebView engine (Android WebView, WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS); load() throws otherwise.
  // Every layer holds to the manifest's domains plus the user's grants: the page URL, every redirect, every sub-resource and every cookie. A redirect or an intercepted request off the list is dropped, and the page is capped at 8 MiB of HTML and 500 intercepted requests.
  // The cookies and the User-Agent a page earns (a Cloudflare clearance, a sign-in) are kept per extension on the device, never synced or backed up, and http.fetch sends them to the host they belong to, so load() once and then call http.get for the rest.
  // A source that needs a person to sign in shows a sign-in window from the extension's settings page, starting at the manifest's webViewUrl.
  /** What webview.load takes. waitForSelector: a CSS selector to wait for before reading the page. script: JavaScript run in the page after that, its string result in scriptResult. intercept: URL patterns (a case-insensitive substring, or /regex/ or /regex/i) of sub-resource requests to report, such as a ".m3u8" a player asks for. timeoutMillis: capped by the host's call timeout. */
  interface WebViewOptions { headers?: Record<string, string>; waitForSelector?: string | null; script?: string | null; intercept?: string[]; timeoutMillis?: number | null; /** API 2.3.0: also capture the bodies of the fetch and XHR responses that match intercept. */ captureResponseBody?: boolean; /** API 2.7.0: JavaScript run in the top frame before the page's own scripts, in the hidden browser only and never in the sign-in window; at most 65536 characters. */ initScript?: string | null }
  /** API 2.3.0 adds the response fields; responseBodyTruncated: the body reached a host cap. */
  interface InterceptedRequest { url: string; method?: string; headers?: Record<string, string>; responseStatus?: number | null; responseBody?: string | null; responseBodyTruncated?: boolean; /** API 2.7.0, with captureResponseBody: the response headers the page could read, never set-cookie. */ responseHeaders?: Record<string, string> }
  /** url: where the page ended up, after redirects. html: its DOM when it was read. userAgent: what the engine sent. */
  interface WebViewResult { url: string; html: string; scriptResult?: string | null; intercepted: InterceptedRequest[]; userAgent?: string | null; /** API 2.7.0: why script threw or rejected, so scriptResult is null. */ scriptError?: string | null }
  interface WebViewCookie { name: string; value: string; domain: string; path?: string; expiresAtMillis?: number | null; secure?: boolean; httpOnly?: boolean }
  const webview: {
    load(url: string, opts?: WebViewOptions): Promise<WebViewResult>;
    /** The cookies this extension holds for a URL's host. */
    cookies(url: string): WebViewCookie[];
    userAgent(): string | null;
    /** Forgets every cookie and the User-Agent this extension holds. */
    clearCookies(): void;
  };
  // manifest.json: "languages" (API 1.28.0): BCP 47 tags the source covers; "audience" (API 2.0.0, required): "general", "mixed" or "adult" (SourceSpec.languages and .audience override per source)

  var extension: Extension;
}

export {};
