# tyba-official-extensions

Official extensions for [tyba](https://github.com/marcosfariasdevops/tyba): sandboxed TypeScript bundles, signed with this repo's Ed25519 key and published as `index.json` (tyba ADR 0002 and 0003). tyba ships this repo pre-added (tyba ADR 0107). License: Apache-2.0.

## What belongs here

Only two kinds of source:

1. **Servers the user runs with their own content**: Jellyfin, Plex, Subsonic-family music servers, Audiobookshelf, OPDS catalogs (Calibre-Web, Komga, Kavita) and the like. The extension holds no content and points at no host of its own; the user adds their server.
2. **Public-domain or openly licensed media** from the publisher's own API or feed: Project Gutenberg, LibriVox, the public-domain collections of the Internet Archive and so on. When a source mixes licences, the extension filters to the open ones and says how in this README.

No extension scrapes a commercial site, works around a paywall, DRM or sign-in, or ignores a source's terms for automated clients. Anything else goes in a third-party repo such as `tyba-extensions`. `docs/research/sources.md` surveys the candidates and their terms.

Repo key fingerprint (checked on first use in the app): `af9c d552 a3f9 f6f7 da72 41db 3c09 b5fe`.

## Layout and commands

- `extensions/<name>/`: `manifest.json`, `src/index.ts` (bundled to `dist/index.js`), `tests/*.json` (recorded HTTP plus expected output).
- `sdk/tyba.d.ts`: the globals and models an extension sees (`http`, `html`, `store`, `grants`, `settings`).
- Prereqs: Node 22, `npm ci`, and the tyba harness (`./gradlew :harness:installDist` in a tyba checkout beside this one, or set `TYBA_HARNESS`).

```sh
sh scripts/check.sh    # typecheck, node tests, bundle, replay every recording offline
sh scripts/build.sh    # bundle every extension
```

Releases are built on GitHub Actions: a `v*` tag runs `.github/workflows/release.yml`, which signs the repo with the `EXT_REPO_KEY` secret and attaches `tyba-official-extensions-<version>.zip` (the signed repo) and one zip per extension to its GitHub release.

## Extensions

### Project Gutenberg (`gutenberg`)

Books from [Project Gutenberg](https://www.gutenberg.org), the public-domain library of some 75,000 ebooks. Needs tyba with books (API 1.34.0).

- Search, and two feeds: Popular (by downloads) and Latest (by release date). A book's page shows its author, language, release date, summary, download count and first subject. Pasted `gutenberg.org/ebooks/<n>` links open the book.
- Each book is one entry that opens in tyba's reader as the EPUB 3 with images.
- **Why it belongs here:** the catalog comes from Project Gutenberg's own OPDS feed, the one it publishes for reading apps, one request per thing the user does (no prefetching or crawling). EPUBs and covers come from PGLAF's own mirror (`gutenberg.pglaf.org`), which keeps the heavy traffic off gutenberg.org; its robot-access policy points automated clients at mirrors. Every request names the extension in its User-Agent. The books are public domain in the USA; check the law where you are before you share them. "Project Gutenberg" is a trademark, used here only to name the source.


### Jellyfin (`extensions/jellyfin`)

Serves the user's own [Jellyfin](https://jellyfin.org) server; it holds no content and points at no host of its own. Needs tyba API 1.33.0 (ADR 0121: `server`, `text` and `secret` settings; saving the server address grants its host). Recorded against Jellyfin 12.4.0.

- Settings: server address (`http://192.168.1.10:8096`), user name, password. Sign-in is `POST /Users/AuthenticateByName`; only the access token and user id are stored (per server and user), never the password. A 401 signs in again once.
- Browse: "Continue watching" (when not empty), then one section per user view (movies, shows, music, music videos, home videos, live TV), newest first.
- Search: movies, series, episodes, albums, tracks and music videos.
- Movies, episodes, videos and music videos are video items; tracks are music; live TV channels are live. A show is a series (seasons are sections, episodes the entries). An album is a series with one "Tracks" section, because only a series card opens from a feed or search result, while a playlist is reachable only from a creator or a link. Artists are creators and list their albums.
- Streams: direct play (`/Videos/{id}/stream?static=true`, `/Audio/{id}/universal`) first, then HLS (`/Videos/{id}/master.m3u8`); text subtitles as WebVTT tracks. Stream URLs carry the token as `ApiKey=`, because Jellyfin 12.4.0 rejects `api_key=` on the HLS and universal routes. Live TV channels go through `POST /Items/{id}/PlaybackInfo` (not tested: the throwaway server has no tuner).
- Ids are `<server address>/<Jellyfin item id>` (like peertube's `host/id`); an id from another server than the one in the settings is refused. Section ids are `<view type>:<view id>`. `resolveUrl` claims `<server>/web/#/details?id=` links.
- Tests: `extensions/jellyfin/tests/jellyfin.test.mjs` runs the bundle against exchanges in `tests/fixtures/` (`replay` does not cover them: the device id the extension makes at random on first run never matches a recording). Re-record with `JF_PASSWORD=... node extensions/jellyfin/tests/record.mjs` against a throwaway server; it rewrites the address, token and server id.

### Plex (`extensions/plex`)

Your own Plex Media Server: the movie, show and music libraries, continue watching, search, and playback.

- **Needs API 1.33.0** (`"minApi"`): manifest settings of type `server` and `secret` (tyba ADR 0121). The manifest declares `domains: ["plex.tv", "plex.direct"]` (every server's TLS hostname is a `plex.direct` subdomain) and `userDomains: true` for a direct server address.
- **Settings**: `token` (secret, your `X-Plex-Token`) and an optional `server` (for example `http://192.168.1.10:32400`). With a `server` the extension talks to it directly. Without one it asks plex.tv for your resources, takes the first server you own and its `*.plex.direct` HTTPS connection (local before remote, relay last), and uses the server's own access token.
- **What it serves**: feeds `Continue watching` and one per movie, show or music library; search over movies, shows, albums, episodes and tracks; a movie is a video item; a show is a series (seasons are sections, episodes are entries); an album is a music series with one `Tracks` section (an artist's albums are its `uploads`).
- **Ids** are `host/ratingKey`, the host being the server's authority (`192-168-1-10.<hash>.plex.direct:32400` or `192.168.1.10:32400`), as in the PeerTube extension. A `plex.direct` host of the same server works under the same token. Section ids are the season's ratingKey, or `tracks` for an album.
- **Playback**: direct play of the file (`Media.Part.key`) with the token, plus a transcoded HLS stream for video and an MP3 transcode for music. Subtitles are the sidecar files (`Stream` entries of `streamType` 3 that have a `key`). The token also goes out as `playerHeaders`, because the transcoder's playlists refer to each other relatively.
- **How the token is obtained today**: by hand. Sign in to Plex Web, open any item, "Get Info", "View XML", and copy `X-Plex-Token` from the URL (Plex's support article "Finding an authentication token / X-Plex-Token"). A plex.tv PIN sign-in (`POST https://plex.tv/api/v2/pins`, then the user approves at plex.tv/link) needs host UI to show the code and poll; that is a gap until tyba has one.
- **Sources used**: Plex's [Media Server API reference](https://developer.plex.tv/pms/) (token, `X-Plex-Client-Identifier` and `X-Plex-Product` headers, `X-Plex-Container-Start` and `X-Plex-Container-Size` paging, `MediaContainer.totalSize`, `/library/sections`, `/library/metadata/{id}/children`, hubs, the transcoder) and the plex.tv resources call (`https://clients.plex.tv/api/v2/resources?includeHttps=1`, documented in the same reference with `includeRelay` and `includeIPv6`; the fields `owned`, `provides`, `accessToken` and `connections[].uri|local|relay` follow that answer and python-plexapi, which also prefers local, then remote, then relay). Every server path and the answers' shapes in the tests were checked against a real Plex Media Server 1.43.5 (see `extensions/plex/tests/plex.test.mjs`). plex.tv itself was not called: its two fixtures are hand-written.
