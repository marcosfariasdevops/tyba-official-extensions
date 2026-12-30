# Sources for official tyba extensions

Survey date: 2026-11-27. Scope rule: official extensions may only cover (a) self-hosted servers where the user brings their own content, and (b) public-domain or openly licensed media. Nothing that scrapes commercial sites.

Verification legend: **[V]** = read on the cited page during this survey. **[S]** = taken from a search-result summary of the cited page. **[K]** = from prior knowledge, link given but page not re-read on 2026-11-27; re-check before building. Several sites (loc.gov, Jamendo docs, Digital Comic Museum, Gutenberg robot page) returned 403/404/503 to the fetch tool, so their rows are [S] or [K].

tyba content types: video, live, podcast, music, comic, book (planned, EPUB), audiobook (podcast/music shaped, with chapters).

---

## Re-check on 2026-12-09

The candidates below were re-read against their live docs and terms on 2026-12-09. The tables further down keep the first survey (2026-11-27).

### Shipped

Project Gutenberg, Standard Ebooks, Wikisource, Internet Archive (books), Open Library, Jellyfin and Plex; see the README.

### Being built

| Source | Issue | What the re-check found |
|---|---|---|
| OpenSubsonic (Navidrome, gonic, Ampache, LMS) | #32 | API key auth (`apiKeyAuthentication` extension) or salted token; Navidrome's latest release fixes ten security bugs, so name a minimum version. "LMS" here is Lightweight Music Server, not Lyrion. |
| Generic OPDS (Calibre-Web, Calibre, Komga, Kavita, Stump) | #33 | Komga serves OPDS 1.2 and 2; Calibre's OPDS 2 streams CBZ pages; Kavita puts its key in the URL; Stump is OPDS-only (no public REST). |
| PeerTube | #34 | `licenceOneOf` (1-7 = CC and public domain), `isLocal`, `nsfw`; the default licence is null, so unlabelled videos are dropped; default limit 50 requests per 10 s. The user picks the instance. |
| NASA Image and Video Library | #35 | `images-api.nasa.gov` answers without a key; NASA media is not copyrighted in the US except insignia and third-party items. |
| Wikimedia Commons | #36 | Licence from `extmetadata.LicenseShortName`; identified clients get 200 requests a minute, anonymous IPs 10 (limits phased in from 2026-03-12); descriptive User-Agent required. |
| Pepper&Carrot | #37 | Official static JSON (`0_sources/episodes.json`), CC BY 4.0, translations per episode. |
| Internet Archive films and audio | #38 | `prelinger` and `librivoxaudio`; `oldtimeradio` only per item with an open licence. IA's bot policy requires a descriptive User-Agent and 429/Retry-After backoff. |
| Owncast | #39 | Public `/api/status` and `/api/config`, HLS stream. |
| Generic podcast RSS (Castopod and any public feed) | #40 | Widens the admission rule to feeds publishers offer to any podcast app; no directory (Podcast Index forbids credentials in open-source code). |

### Waiting for the app

LibriVox (#30) uses the catalog API (`limit` capped at 500; 429 possible). The Internet Archive extension already lists the same recordings from `librivoxaudio`; the LibriVox extension adds the publisher's search, Latest feed and narrators. Audiobookshelf (#31) is the user's own server (Bearer token, libraries, play sessions, progress).

### Needs a decision

- Non-commercial licences: xkcd (CC BY-NC 2.5), Jamendo (API free for non-commercial use only, no caching or offline, per-app `client_id`), the Internet Archive's Live Music Archive (`etree`, non-commercial, permission per band). "Openly licensed" usually excludes NC.
- A key the user brings: Europeana (`wskey`), Jamendo, Smithsonian (api.data.gov), Podcast Index (its terms forbid embedding credentials in open-source projects).
- Third-party content on the user's server or directory: Tube Archivist (downloaded YouTube videos), Radio Browser (broadcast streams).
- Emby: terms are silent on the API and it duplicates the Jellyfin extension; at most a flavour of it.
- Openverse (anonymous 1,000 requests a day, "made with Openverse" credit), ccMixter (filter by `lic=`), Library of Congress (Cloudflare challenge to bot clients, 20 requests a minute), Gallica (changing API, tight quotas), Blender open movies (no API, a fixed list).

### Out

Free Music Archive (API shut down), Feedbooks (closed in 2024), Digital Comic Museum and Comic Book Plus (no API, automated access blocked), HathiTrust (EPUB for members only), Musopen (no documented API), Kodi (a player, not a source), Smithsonian video and audio (media filter returns nothing).

---

## Part A. Self-hosted servers (user brings content)

All of these need a user-supplied base URL (often `http://192.168.x.y:port`, sometimes self-signed https) and credentials. None is a fixed public host (PeerTube and Owncast instances are public hosts the user picks).

### A.1 API families (one extension, several servers)

| Family | Servers | One extension covers | Notes |
|---|---|---|---|
| Jellyfin API / Emby API | Jellyfin, Emby | video, music, (live TV, books on Jellyfin) | Jellyfin forked from Emby; REST shapes are similar (`/Users/AuthenticateByName`, `/Items`, `/Videos/{id}/stream`) but they diverge on newer endpoints. Treat as one extension with a flavour switch, test both. |
| Subsonic / OpenSubsonic | Navidrome, Ampache (Subsonic mode), Gonic, Airsonic-Advanced, Koel (partial via plugin, no), Funkwhale (Subsonic API) | music, podcast (Subsonic podcast calls) | OpenSubsonic is the maintained spec with extensions. Ampache and Funkwhale expose it too, so one Subsonic extension gets 4+ servers. |
| OPDS 1.2 / 2.0 | Calibre-Web, Calibre content server, Kavita, Komga, Stump, Audiobookshelf (no, own API), Gutenberg, Standard Ebooks | book, comic | One OPDS extension covers all the above plus Part B book feeds. Komga/Kavita/Stump also have richer native APIs (progress sync, page streaming). |

### A.2 Candidates

| Candidate | Serves | tyba type | API style and docs | Auth | Host | Licence / terms | Maturity | Priority |
|---|---|---|---|---|---|---|---|---|
| Jellyfin | Movies, shows, music, live TV, books | video, music, live | REST/OpenAPI, [api.jellyfin.org](https://api.jellyfin.org/) [K] | user login (`AuthenticateByName`) returns token; or API key | LAN, user URL, usually http, port 8096 | Server GPL-2; the user's own content, so no content licence issue [K]. Free software, no ToS on clients | Very high, the main FOSS media server | **P1**: biggest self-hosted audience; video+music+live in one |
| Emby | Same | video, music, live | REST, [dev.emby.media](https://dev.emby.media/) [K] | user login token or API key | LAN, port 8096 | Proprietary server; some features (Emby Premiere) gated; API open for clients [K] | High | **P2**: ship as flavour of the Jellyfin extension |
| Plex | Movies, shows, music, live | video, music | REST/XML+JSON, [developer.plex.tv](https://developer.plex.tv/pms/) [K] | plex.tv sign-in, PIN flow, X-Plex-Token; local server accepts token | LAN or relay via plex.tv, port 32400, https via `plex.direct` | Proprietary; client ID registration with plex.tv; their ToS covers use of the plex.tv service [K, check] | Very high | **P2**: big audience but token needs plex.tv account, and plex.tv terms need a legal read |
| Navidrome / OpenSubsonic servers | Music, podcasts | music, podcast | Subsonic REST, [opensubsonic.netlify.app/docs](https://opensubsonic.netlify.app/docs/) [K] | username + salted token (`t`,`s`) or API key (OpenSubsonic ext) | LAN, port 4533 | GPL-3 server, user content [K] | High | **P1**: simplest API, covers 4+ servers |
| Funkwhale | Music, podcasts, federated | music, podcast | REST + Subsonic compat, [docs.funkwhale.audio](https://docs.funkwhale.audio/) [K] | OAuth2 app token or user login | Pod URL (public or LAN) | AGPL; pods host user-uploaded and CC music [K] | Medium, slowed | **P3**: reachable via Subsonic extension |
| Ampache | Music, video, podcast | music, podcast | Ampache API (JSON) + Subsonic, [ampache.org/api](https://ampache.org/api/) [K] | API key or user/pass handshake | LAN | AGPL [K] | Medium | **P3**: via Subsonic mode |
| Koel | Music, podcast | music | REST, [docs.koel.dev](https://docs.koel.dev/) [K] | user token (login returns API token) | LAN | MIT/AGPL community; Plus edition paid [K] | Medium | **P3**: no stable public API contract |
| Audiobookshelf | Audiobooks, podcasts, ebooks | audiobook, podcast, book | REST + socket, [api.audiobookshelf.org](https://api.audiobookshelf.org/) [K] | user login returns token; API tokens | LAN, port 13378 | GPL-3 [K] | High among self-hosters | **P1**: only server with real audiobook chapters and progress sync; needs the audiobook host gap |
| Kavita | Comics, manga, books | comic, book | REST/OpenAPI + OPDS, [wiki.kavitareader.com](https://wiki.kavitareader.com/) [K] | per-user API key (OPDS) or JWT login | LAN, port 5000 | GPL-3 [K] | High | **P1**: via OPDS first, native API later |
| Komga | Comics, manga, books | comic, book | REST (OpenAPI) + OPDS 1/2, [komga.org/docs](https://komga.org/docs/) [K] | HTTP Basic, session or API key | LAN, port 25600 | MIT [K] | High | **P1**: via OPDS first |
| Stump | Comics, books | comic, book | REST + OPDS, [stumpapp.dev](https://www.stumpapp.dev/) [K] | user login/session | LAN | MIT [K] | Young | **P3**: via OPDS |
| Calibre-Web / Calibre content server | Ebooks | book | OPDS 1.x, [calibre-web wiki](https://github.com/janeczku/calibre-web/wiki) and [Calibre server manual](https://manual.calibre-ebook.com/server.html) [K] | HTTP Basic / Digest or none | LAN, ports 8083 / 8080 | GPL; user books [K] | Very high (Calibre) | **P1**: the standard home-library source; via OPDS |
| Generic OPDS catalogs | Any catalog | book, comic | Atom/XML 1.x, JSON 2.0, [opds.io](https://opds.io/) [K] | none, Basic, or API key in URL | any | Per-catalog | Standard | **P1**: the extension that unlocks Gutenberg and Standard Ebooks too |
| Tube Archivist | YouTube archive the user downloaded | video | REST, [docs.tubearchivist.com/api](https://docs.tubearchivist.com/api/) [K] | token (`Authorization: Token`) | LAN | GPL-3; content is the user's own downloads, which are still third-party copyright material. Official extension is fine because we only read the user's own server, but docs must say so | Medium | **P2**: legitimate self-hosted source; low code cost |
| PeerTube (own or any instance) | Federated video, live | video, live | REST/OpenAPI, [docs.joinpeertube.org/api-rest-reference.html](https://docs.joinpeertube.org/api-rest-reference.html) [K] | none for public videos; OAuth2 password grant for user data | Instance URL chosen by user, https | AGPL; each video carries a CC/other licence field (filter with `licence` query param) [K] | High in the fediverse | **P1**: user-chosen instance, public API, HLS, live; no key |
| Owncast | One streamer's live stream | live | REST (`/api/status`, `/api/config`) + HLS, [owncast.online/docs/api](https://owncast.online/docs/api/) [K] | none for viewers | Instance URL, usually https | MIT [K] | Medium | **P2**: trivially small (HLS URL + status) |
| Podgrab / podcast self-hosting (Podgrab, AudioBookShelf, Navidrome) | Locally downloaded podcast files | podcast | Podgrab: only RSS feed output and a small REST API, [github.com/akhilrex/podgrab](https://github.com/akhilrex/podgrab) [K]; archived/unmaintained | none or Basic | LAN | GPL-3 | Low (stale) | **P3**: not worth it; Audiobookshelf and RSS cover podcasts |
| Immich | Personal photos and video | video | REST, [immich.app/docs/api](https://immich.app/docs/api/) [K] | API key | LAN | AGPL | High, but photo-first | **P3**: out of scope for a media-consumption app; only personal videos |

Notes on A:
- Self-hosted content licence is the user's responsibility, so these are in scope under rule (a). Tube Archivist is the one to caveat in docs.
- Plex/Emby are proprietary servers but the client API is intended for third-party clients.

---

## Part B. Public-domain and openly licensed sources

| Candidate | Serves | tyba type | API and docs | Auth | Host | Content licence and API terms | Filtering needed | Maturity | Priority |
|---|---|---|---|---|---|---|---|---|---|
| Project Gutenberg | ~75k public-domain (US) ebooks | book | OPDS feed from [gutenberg.org/ebooks/search.opds/](https://www.gutenberg.org/ebooks/search.opds/); catalog dumps ([offline catalogs](https://www.gutenberg.org/ebooks/offline_catalogs.html)); third-party [Gutendex](https://gutendex.com/) JSON API | none | Fixed public host | PG ebooks are public domain in the US; trademark rules apply to the "Project Gutenberg" name ([permission](https://gutenberg.org/policy/permission.html)). **Terms say automated tools can get an IP temporarily or permanently blocked** ([terms](https://gutenberg.org/policy/terms_of_use.html)); the robot page shows a 2 s wait and prefers mirrors/rsync ([robot access](https://gutenberg.org/policy/robot_access.html), [mirroring](https://gutenberg.org/help/mirroring.html)) [S] | No: all public domain (US). Some non-US copyright caveats | Very high | **P1**: biggest free book library; but use the catalog dump + a mirror host, not live scraping per user; Gutendex is a third party service, so do not depend on it |
| Standard Ebooks | Polished PD ebooks (~1k) | book | OPDS 1.2 and 2.0 at [standardebooks.org/feeds/opds](https://standardebooks.org/feeds/opds) | **Only New Releases feeds are open; the other feeds, including OPDS, are a Patrons Circle benefit** (email as user, blank password) [V: [feeds](https://standardebooks.org/feeds)] | Fixed public host | Their work is CC0; underlying texts PD [V]. Bulk downloads on a separate page ([bulk-downloads](https://standardebooks.org/bulk-downloads)) not read | n/a | Medium, high quality | **P2**: great content but OPDS is gated by patron membership; ship as generic OPDS preset where the user enters their own patron email |
| Wikisource | Transcribed PD texts | book | MediaWiki Action API / REST, [mediawiki.org/wiki/API](https://www.mediawiki.org/wiki/API:Main_page); ePub export via `/wiki/Special:Book` / `?action=...` [K] | none (auth gives higher limits) | Fixed public host | Texts PD or CC BY-SA depending on edition. Wikimedia APIs require identifying User-Agent and are rate limited, 3 or fewer concurrent requests, new 2026 limits ([access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy), [rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)) [S] | Mixed licence per page (transcriptions vary) | High | **P3**: text export to EPUB is awkward; Gutenberg covers more |
| Internet Archive | PD films, Prelinger, OTR radio, LibriVox mirror, texts, music, comics | video, music, podcast, book, comic | [Search (advancedsearch)](https://archive.org/advancedsearch.php), [Metadata API](https://archive.org/developers/md-read.html), [Python lib docs](https://archive.org/services/docs/api/internetarchive/) | none for read; S3 keys for write only | Fixed public host | **Automated clients must send a descriptive User-Agent (tool, version), honour 429 and Retry-After, use backoff** [V: [bots](https://archive.org/developers/bots.html)]. Items carry per-item rights; `licenseurl` / `rights` metadata vary | **Yes, necessary.** IA mixes copyrighted and PD. Filter with collection queries (`collection:(prelinger OR classic_tv OR feature_films OR oldtimeradio OR librivoxaudio)`) and `licenseurl:(*publicdomain* OR *creativecommons*)` and drop items with `access-restricted-item:true` (borrowable lending items) [K, field names from [metadata schema](https://archive.org/developers/metadata-schema/index.html)] | Very high | **P1**: single extension with curated collections serves video, radio, audiobook, text |
| LibriVox | PD audiobooks read by volunteers | audiobook (podcast shaped) | [librivox.org/api/info](https://librivox.org/api/info): audiobooks, audiotracks, authors; JSON/XML; limit max 500 [V] | none [V] | Fixed public host | Recordings are public domain dedicated by readers ([librivox.org/pages/public-domain](https://librivox.org/pages/public-domain/) [K]). API has no ToS page, asks for delay between requests and may add 429 limits [V] | None | High | **P1**: free API, no key, genuine PD audiobooks with per-chapter tracks |
| Musopen | PD classical recordings | music | No documented public API [K]; site browse only | account for downloads | Fixed public host | Musopen releases are PD/CC, but I found no official API terms; scraping HTML would breach the "official" rule | n/a | Medium | **P3**: skip unless an API appears; many recordings also on Internet Archive |
| Free Music Archive | CC music | music | Old public API was shut down; the current About page mentions a rebuild and an "Apps" page but documents no API [V: [about](https://freemusicarchive.org/about)] | unknown | Fixed public host | Mixed CC licences incl. NC and ND; operated by Tribe of Noise since 2019 [V] | Yes, per-track licence | Medium | **P3**: no usable API today |
| Wikimedia Commons | Free images, video, audio | video, music | Action API ([mediawiki.org](https://www.mediawiki.org/wiki/API:Main_page)), imageinfo with `extmetadata` | none | Fixed public host | Files are free licences (PD, CC BY, CC BY-SA); attribution required for most; User-Agent and rate limit rules as above [S] | Yes, the licence is per file; filter to `LicenseShortName` and allow only PD/CC0/CC-BY(-SA) | Very high | **P2**: good for PD video/audio but flat discovery model |
| NASA Image and Video Library | NASA video, audio, images | video, music (audio) | [images-api.nasa.gov docs](https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf) [K]; key info at [api.nasa.gov](https://api.nasa.gov/) [V: key portal] | none for the Images API [K]; api.nasa.gov key for other NASA APIs | Fixed public host | NASA media is generally not copyrighted, with exceptions for logos and third-party content ([media usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) [K]) | Minor: flag items with third-party credit | High | **P2**: clean, keyless, real video |
| Library of Congress | Free-to-use sets: films, sound, books, maps | video, music, book | [loc.gov JSON API](https://www.loc.gov/apis/) (`?fo=json`); free-to-use sets at [loc.gov/free-to-use](https://www.loc.gov/free-to-use/) [K] (loc.gov returned 403 to our fetch tool) | none | Fixed public host | Rights vary by item; free-to-use sets are curated as PD/no known restriction [K]. Rate limits documented on the API page, not read | Yes: use the free-to-use set filter | High | **P2**: good sound/film collections; verify limits |
| Europeana | European cultural heritage, incl. film, audio, books | video, music, book | [Search API](https://europeana.atlassian.net/wiki/spaces/EF/pages/2385739812/Search+API+Documentation), `reusability=open` filter [K; the page confirms a Reusability section, content truncated] | API key (free; registration recommended) [V] | Fixed public host | Metadata CC0; item rights per record (`edm:rights`) | **Yes**: `reusability=open`, rights URIs `publicdomain` / CC | High | **P3**: key per app and mixed rights; do later |
| Digital Comic Museum | Golden-age PD comics (CBZ) | comic | **No official API found**; HTML site with download pages; a forum thread mentions database dumps [S: [search results](https://digitalcomicmuseum.com/)]. Terms page 403 to our fetcher, content not read | free registration required for downloads | Fixed public host | Site says comics are individually researched as PD. No machine-access terms read, so scraping is **not** safe to assume [S] | n/a | Medium | **P3 / blocked**: ask the volunteers for a feed; until then not buildable under our rules. Comic Book Plus was not checked and is likewise HTML only [K] |
| Open Library | Catalog of all books, plus IA scans | book | [openlibrary.org/developers/api](https://openlibrary.org/developers/api) [K] | none; User-Agent with contact requested [K] | Fixed public host | Catalog data CC0; most scans are **lending only** (controlled digital lending needs an IA account) | **Yes**: only `ebook_access=public` editions (public domain) | High | **P3**: filter to `public`; overlaps Gutenberg and IA |
| Blender open movies | Sintel, Big Buck Bunny, etc. (CC BY) | video | No API; fixed list at [blender.org/about/projects](https://www.blender.org/about/projects/) and [studio.blender.org](https://studio.blender.org/) [K] | none | Fixed public host | CC BY 3.0/4.0, attribution required [K] | n/a | High (small) | **P2**: hardcoded catalog; good demo content, near zero code |
| Jamendo | CC music (600k+ tracks) | music | [Jamendo API v3](https://developer.jamendo.com/v3.0/docs), JSON | **`client_id` per app**; OAuth2 for user methods [S] | Fixed public host | **API free for non-commercial use only; other uses need a licence from Jamendo sales; accounts and client IDs may be deleted without warning** ([API terms](https://devportal.jamendo.com/api_terms_of_use)) [S]. Tracks are CC, many NC or ND; use of an NC licence in a free app is OK, in commercial apps not. Rate limit: unclear (third parties cite 35k requests per month per client) [S] | Yes: per-track `license_ccurl`; the `ccnc=false` etc. filters [K] | High | **P2**: needs tyba project to hold its own client_id and be non-commercial, or users enter their own key; legal read first |
| ccMixter | CC remixes and samples | music | Query API at [ccmixter.org/query-api](http://ccmixter.org/query-api) [K], JSON | none | Fixed public host | CC BY / CC BY-NC mix; per-track licence | Yes, per-track licence | Low/medium | **P3**: niche |
| Podcast Index | Open podcast directory (millions of feeds) | podcast | [podcastindex-org.github.io/docs-api](https://podcastindex-org.github.io/docs-api/) (REST/JSON) | **API key + secret per app**, request headers `X-Auth-Key`, `X-Auth-Date`, `Authorization` (SHA-1), `User-Agent` [S] | Fixed public host | Directory data is open; the feeds listed are **mixed, mostly copyrighted podcasts the publishers distribute free via RSS** (not PD). Terms page not read [S] | Not a licence filter; it is a directory of publisher-supplied RSS. Fits only if "podcasts via their own public RSS" counts as in scope. Policy decision needed | High | **P2**: legitimate open directory, but the content is not openly licensed, so it conflicts with scope rule (b); ADR needed. Plain RSS URL entry is the safe path |

Surprises and flags:
- **Standard Ebooks OPDS is patron-gated**, not open [V].
- **Project Gutenberg terms threaten IP blocks for automated tools**, so a naive client fleet hitting it live is a risk; use catalog dumps and mirrors [S].
- **Jamendo API is non-commercial only, with a per-app client_id and no warning-account deletion** [S].
- **Digital Comic Museum has no API or documented terms we could read**: do not scrape.
- **Free Music Archive has no current documented API** [V].
- **Internet Archive requires a descriptive User-Agent for all automated requests** and honours 429 [V]. A single shared tyba User-Agent must be set.
- **Podcast Index is not openly licensed content**; scope decision required.
- **Wikimedia introduced new rate limits in 2026** and asks clients to authenticate and keep concurrency at 3 or fewer [S].

---

## Recommended roadmap

| Wave | Extensions | Why |
|---|---|---|
| 0 (host work) | Text/secret settings, LAN/http grants, book type, audiobook chapters (see gaps) | Blocks most of waves 1-2 |
| 1 | Subsonic/OpenSubsonic (music, podcast); Jellyfin(+Emby flavour); LibriVox; Internet Archive (curated PD collections); PeerTube; Blender open movies | Existing content types (video, music, podcast), no host book type needed; LibriVox and Blender give demo content without a server |
| 2 | OPDS family (Calibre-Web, Komga, Kavita, Stump, generic), Gutenberg and Standard Ebooks presets; Audiobookshelf; Owncast | Needs the book type + EPUB/CBZ reading and audiobook chapters |
| 3 | NASA, Library of Congress, Wikimedia Commons, Tube Archivist, Plex | Fixed-host catalogs and heavier auth; each needs a terms check |
| 4 / conditional | Jamendo (legal read), Europeana, Open Library (`public` only), Podcast Index (scope ADR), Funkwhale/Ampache/Koel (via Subsonic), Musopen, FMA, ccMixter, Wikisource, Digital Comic Museum (only if a feed is granted) | Low value, unclear terms or no API |

## Host API gaps tyba needs

| Gap | Needed by |
|---|---|
| Per-extension text settings (server URL) and secret settings (password, token, API key), stored encrypted | every Part A server; Jamendo, Podcast Index, Europeana keys |
| Network grants for LAN: `http` (cleartext), private IP ranges, explicit ports, user-supplied host at runtime rather than a fixed manifest host; optional accept of self-signed TLS | all of Part A; Owncast and PeerTube on custom hosts |
| Auth flows in host: user login returning token (Jellyfin/Emby/Audiobookshelf/Komga), Subsonic salted-token helper (MD5), HTTP Basic/Digest, plex.tv PIN flow, OAuth2 (Funkwhale, Plex) | A.2 |
| Custom request headers per extension, including a mandatory identifying `User-Agent` | Internet Archive, Wikimedia, Open Library, Podcast Index (SHA-1 auth headers) |
| Rate limiting and 429/Retry-After handling in the host HTTP client | Internet Archive, LibriVox, Gutenberg, Wikimedia, Jamendo |
| Book content type with EPUB reader (and CBZ/PDF for comics), reading progress | Gutenberg, Standard Ebooks, OPDS family, Kavita, Komga, Stump, Calibre-Web, Audiobookshelf ebooks |
| Audiobook model: chapters/tracks, resume position, progress sync | Audiobookshelf, LibriVox, IA audiobooks |
| OPDS support (1.2 Atom and 2.0 JSON): either a host-provided OPDS parser or an extension helper; facets, search, pagination, acquisition links | OPDS family |
| Per-item licence and attribution fields in the model, plus a visible attribution UI | Wikimedia Commons, Jamendo, Blender (CC BY), Europeana |
| Content filter / allow-list of licences per extension (public domain, CC) enforced in the extension and checked at review | Internet Archive, Commons, Europeana, Open Library, Jamendo |
| HLS and live stream playback with status polling | PeerTube, Owncast, Jellyfin live TV |
| Dependence guard: do not rely on third-party mirrors (Gutendex) as the only path | Gutenberg |

Everything marked [K] or [S] should be re-verified against the live terms pages before an extension ships.
