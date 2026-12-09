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

Planned: Jellyfin (#3) and Plex (#4), once tyba's extension API takes a server URL and a secret (tyba ADR 0108).
