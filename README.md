# tyba-official-extensions

The official extensions for [tyba](https://github.com/marcosfariasdevops/tyba): media servers you run yourself, and public-domain or openly licensed libraries. Each extension is a sandboxed TypeScript bundle, signed with this repo's Ed25519 key and published in a signed `index.json`.

tyba ships with this repo already added (tyba ADR 0107), so its extensions show up in the app without adding a repo by hand.

- Repo URL: `https://marcosfariasdevops.github.io/tyba-official-extensions/index.json`
- Key fingerprint (the app checks it on first use): `af9c d552 a3f9 f6f7 da72 41db 3c09 b5fe`

## Extensions

| Extension | Media | What it serves | Min. API |
|---|---|---|---|
| [Project Gutenberg](docs/extensions/gutenberg.md) | Books | Search, Popular and Latest feeds, EPUBs from the PGLAF mirror | 2.0.0 |
| [Standard Ebooks](docs/extensions/standard-ebooks.md) | Books | New Releases feed; search and the full catalog with a Patrons Circle email | 2.0.0 |
| [Wikisource](docs/extensions/wikisource.md) | Books | Search in your reading languages, EPUBs from WS Export | 2.0.0 |
| [Internet Archive](docs/extensions/internet-archive.md) | Books, video, audiobooks, music | Open texts with an EPUB, Prelinger films, LibriVox audiobooks and licence-filtered Old Time Radio: search (books), Popular and Recently added feeds per collection, each feed with its own type | 2.0.0 |
| [LibriVox](docs/extensions/librivox.md) | Audiobooks | Public-domain audiobooks from LibriVox's catalog: search, Latest feed, chapters as parts, narrators; files on archive.org | 2.0.0 |
| [Audiobookshelf](docs/extensions/audiobookshelf.md) | Audiobooks, podcasts | Your own Audiobookshelf server: libraries, search, chapters, podcast episodes, progress sync | 2.0.0 |
| [Pepper&Carrot](docs/extensions/pepper-carrot.md) | Comics | The CC BY webcomic by David Revoy: episodes as pages, translations in your reading languages | 2.0.0 |
| [Open Library](docs/extensions/open-library.md) | Books | Public editions only: search, Popular feed, EPUBs from archive.org | 2.0.0 |
| [OPDS catalog](docs/extensions/opds.md) | Books, comics | Your own OPDS catalog (Calibre-Web, Calibre, Komga, Kavita, Stump): feeds, search, EPUBs, comics page by page | 2.0.0 |
| [NASA Image and Video Library](docs/extensions/nasa.md) | Video, podcasts | NASA videos and audio without third-party credits: search, Videos and Audio feeds, captions | 2.0.0 |
| [Wikimedia Commons](docs/extensions/wikimedia-commons.md) | Video, audio | Free files only (public domain, CC0, CC BY, CC BY-SA): search, New videos and New audio feeds, attribution | 2.0.0 |
| [PeerTube](docs/extensions/peertube.md) | Video, live | One PeerTube instance you enter: CC BY, CC BY-SA and public-domain videos only, search, feeds, channels, HLS | 2.0.0 |
| [Podcast feeds](docs/extensions/rss.md) | Podcasts | Feeds you add by address: episodes as audio or video, chapters and transcripts where the feed has them | 2.0.0 |
| [Owncast](docs/extensions/owncast.md) | Live | Your own Owncast server, or a streamer's that publishes openly: its live stream (HLS) and chat; nsfw servers are not served | 2.0.0 |
| [Jellyfin](docs/extensions/jellyfin.md) | Video, music, live TV | Your own Jellyfin server: libraries, continue watching, search, playback | 2.0.0 |
| [OpenSubsonic](docs/extensions/opensubsonic.md) | Music | Your own Navidrome, gonic, Ampache or LMS: newest, recent, random and starred albums, search, artists, playback | 2.0.0 |
| [Plex](docs/extensions/plex.md) | Video, music | Your own Plex Media Server: libraries, continue watching, search, playback | 2.0.0 |

Each extension's page says what it serves, how it filters and why it belongs here. [`STATE.md`](STATE.md) lists what works today and what is missing.

## Build your own

This repo is also the public example for extension authors. Everything in it works the same in a repo of your own:

- [`docs/writing-an-extension.md`](docs/writing-an-extension.md): the manifest, the sandbox, content types per item, feed and source, sources, WebView, tests, and what each API version added.
- [`docs/quick-extension-prompt.md`](docs/quick-extension-prompt.md): a prompt to paste into an AI assistant for a throwaway two-file extension (`manifest.json` + `bundle.js`) to install by pasting, for trying a site out.
- [`templates/`](templates): `starter` (a JSON API with two sources, a type per item and per feed, audiobook chapters as parts) and `webview` (a page that builds its media address in the browser). `sh scripts/new-extension.sh <id> [starter|webview]` copies one to `extensions/<id>`; the gate builds and tests both, so they follow the SDK.
- [`docs/own-repo.md`](docs/own-repo.md): which files to copy, the signing key, the signed `index.json`, releasing to GitHub Pages and what to tell users.
- [`sdk/tyba.d.ts`](sdk/tyba.d.ts): every type and call, mirrored from tyba's extension API 2.7.0, each marked with the version that added it.
- The extensions here are the reference for each feature: [Jellyfin](docs/extensions/jellyfin.md) and [Plex](docs/extensions/plex.md) for a server the user enters, [Owncast](docs/extensions/owncast.md) for live and chat, [Pepper&Carrot](docs/extensions/pepper-carrot.md) for comics, [Gutenberg](docs/extensions/gutenberg.md) for books, [Internet Archive](docs/extensions/internet-archive.md) for several types in one extension.

## What belongs here

The rule is for this repo. A repo of your own decides its own; the sandbox and signing are the same everywhere. Only three kinds of source here:

1. **Servers you run with your own content**: Jellyfin, Plex, Subsonic-family music servers, Audiobookshelf, OPDS catalogs (Calibre-Web, Komga, Kavita) and the like. The extension holds no content and points at no host of its own; you add your server.
2. **Public-domain or openly licensed media** from the publisher's own API or feed: Project Gutenberg, LibriVox, the public-domain collections of the Internet Archive and so on. When a source mixes licences, the extension filters to the open ones and its page says how.
3. **Public feeds the publisher offers for any podcast app, added by the user**: the RSS feed of a Castopod show or of any publisher. The extension holds no list of shows and no directory; it reads only the feed addresses the user adds, plus the chapters file an episode names on a host the user granted. There is no licence filter, because the user picks the feed and the publisher offers it to any podcast app; the publisher's terms apply. The extension's page gives the reasoning.

No extension scrapes a commercial site, works around a paywall, DRM or sign-in, or ignores a source's terms for automated clients. [`docs/research/sources.md`](docs/research/sources.md) surveys the candidates and their terms.

> [!NOTE]
> Public domain means public domain in the USA for most of these sources. Check the law where you are before you share what you download.

## Development

You need Node 22 and the tyba harness, built from a tyba checkout beside this one (or point `TYBA_HARNESS` at it):

```sh
npm ci
(cd ../tyba && ./gradlew :harness:installDist && ./gradlew --stop)
git config core.hooksPath scripts/hooks   # Conventional Commits header and a gitleaks scan
```

Then:

```sh
sh scripts/check.sh    # typecheck, node tests, bundle, replay every recording offline
sh scripts/build.sh    # bundle every extension into extensions/<name>/dist/index.js
```

An extension is `extensions/<name>/`: `manifest.json`, `src/index.ts` and `tests/` (recorded HTTP exchanges plus node tests); `sh scripts/new-extension.sh <id>` starts one from a template. `sdk/tyba.d.ts` declares what an extension sees. [`ARCHITECTURE.md`](ARCHITECTURE.md) has the layout and [`AGENTS.md`](AGENTS.md) the workflow and the rules for recording.

## Releases

Pushing a `v*` tag runs [`.github/workflows/release.yml`](.github/workflows/release.yml): it signs the repo with the `EXT_REPO_KEY` secret, attaches the signed repo and one zip per extension to the GitHub release, and publishes the signed repo to GitHub Pages, where the app reads it.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report a security problem privately, as [SECURITY.md](SECURITY.md) says. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

Licensed under Apache-2.0.
