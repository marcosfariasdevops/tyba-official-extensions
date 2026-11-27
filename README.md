# tyba-official-extensions

Official extensions for [tyba](https://gitlab.com/marcosFariasDev/tyba): sandboxed TypeScript bundles, signed with this repo's Ed25519 key and published as `index.json` (tyba ADR 0002 and 0003). tyba ships this repo pre-added (tyba ADR 0107). License: Apache-2.0.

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

Releases are built on Forgejo: a `v*` tag runs `.forgejo/workflows/release.yml`, which signs the repo with the `EXT_REPO_KEY` secret and attaches `tyba-official-extensions-<version>.zip` (the signed repo) and one zip per extension.

## Extensions

Jellyfin (#3) is planned alongside; both need tyba's extension API to take a server URL and a secret (tyba ADR 0108).

### Plex (`extensions/plex`)

Your own Plex Media Server: the movie, show and music libraries, continue watching, search, and playback.

- **Needs API 1.32.0** (`"minApi"`): manifest settings of type `server` and `secret` (tyba ADR 0108), not in the host yet. The manifest declares `domains: ["plex.tv", "plex.direct"]` (every server's TLS hostname is a `plex.direct` subdomain) and `userDomains: true` for a direct server address.
- **Settings**: `token` (secret, your `X-Plex-Token`) and an optional `server` (for example `http://192.168.1.10:32400`). With a `server` the extension talks to it directly. Without one it asks plex.tv for your resources, takes the first server you own and its `*.plex.direct` HTTPS connection (local before remote, relay last), and uses the server's own access token.
- **What it serves**: feeds `Continue watching` and one per movie, show or music library; search over movies, shows, albums, episodes and tracks; a movie is a video item; a show is a series (seasons are sections, episodes are entries); an album is a music series with one `Tracks` section (an artist's albums are its `uploads`).
- **Ids** are `host/ratingKey`, the host being the server's authority (`192-168-1-10.<hash>.plex.direct:32400` or `192.168.1.10:32400`), as in the PeerTube extension. A `plex.direct` host of the same server works under the same token. Section ids are the season's ratingKey, or `tracks` for an album.
- **Playback**: direct play of the file (`Media.Part.key`) with the token, plus a transcoded HLS stream for video and an MP3 transcode for music. Subtitles are the sidecar files (`Stream` entries of `streamType` 3 that have a `key`). The token also goes out as `playerHeaders`, because the transcoder's playlists refer to each other relatively.
- **How the token is obtained today**: by hand. Sign in to Plex Web, open any item, "Get Info", "View XML", and copy `X-Plex-Token` from the URL (Plex's support article "Finding an authentication token / X-Plex-Token"). A plex.tv PIN sign-in (`POST https://plex.tv/api/v2/pins`, then the user approves at plex.tv/link) needs host UI to show the code and poll; that is a gap until tyba has one.
- **Sources used**: Plex's [Media Server API reference](https://developer.plex.tv/pms/) (token, `X-Plex-Client-Identifier` and `X-Plex-Product` headers, `X-Plex-Container-Start` and `X-Plex-Container-Size` paging, `MediaContainer.totalSize`, `/library/sections`, `/library/metadata/{id}/children`, hubs, the transcoder) and the plex.tv resources call (`https://clients.plex.tv/api/v2/resources?includeHttps=1`, documented in the same reference with `includeRelay` and `includeIPv6`; the fields `owned`, `provides`, `accessToken` and `connections[].uri|local|relay` follow that answer and python-plexapi, which also prefers local, then remote, then relay). Every server path and the answers' shapes in the tests were checked against a real Plex Media Server 1.43.5 (see `extensions/plex/tests/plex.test.mjs`). plex.tv itself was not called: its two fixtures are hand-written.
